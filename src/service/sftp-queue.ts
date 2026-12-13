import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SftpConfig } from '../interfaces/sftp-config.js';
import { defaultLogger as log } from '../utils/logger.js';
import { AppConfig } from '../utils/app-config.js';
import { isSafeRelativePath, SftpPublisher } from './sftp-publisher.js';
import { rcloneRunner } from './rclone.js';

class Source {
  files = new Map<string, number>();
  generation = 0;
  loaded = false;
  writes = Promise.resolve();
  full = false;
  lastUpload = false;
  recent = false;
  failures = 0;
  active?: AbortController;
  retry?: NodeJS.Timeout;
  idle?: NodeJS.Timeout;
}

export class SftpQueue {
  private readonly sources = new Map<string, Source>();
  private readonly ready = new Set<string>();
  private readonly jobs = new Set<Promise<void>>();
  private hourly?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly root: string,
    private readonly config: SftpConfig,
    private readonly archive: boolean,
    private readonly runner = rcloneRunner,
    private readonly attemptMs = AppConfig.sftpAttemptMs,
  ) {
    // Validate the target before polling starts.
    SftpPublisher.validate(config);
  }

  start(ids: string[]): void {
    if (this.stopped || this.sources.size) return;
    for (const id of new Set(ids)) {
      const source = this.source(id);
      this.schedule(id, source);
    }
    if (this.config.fullSyncMs) {
      this.hourly = setInterval(() => {
        for (const id of this.sources.keys()) this.syncServer(id);
      }, this.config.fullSyncMs).unref();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.hourly);
    this.ready.clear();
    for (const source of this.sources.values()) {
      clearTimeout(source.retry);
      clearTimeout(source.idle);
      source.active?.abort('shutdown');
    }
    await Promise.all(this.jobs);
  }

  status(): string {
    const degraded = [...this.sources].filter(([, s]) => s.failures).map(([id]) => id);
    return `sftpActive=${this.jobs.size} queued=${this.ready.size} degraded=${degraded.join(',') || 'none'}`;
  }

  syncServer(id: string): void {
    const source = this.source(id);
    source.full = true;
    this.schedule(id, source);
  }

  async publishServer(id: string, files?: string[]): Promise<void> {
    if (!files) {
      if (this.archive) return this.syncServer(id);
      const source = this.source(id);
      source.recent = true;
      this.schedule(id, source);
      return;
    }
    if (!files.length) return;
    if (!files.every(isSafeRelativePath)) throw new Error('Invalid relative tile path');
    const source = this.source(id);
    await this.update(id, source, (next) => {
      const generation = ++source.generation;
      for (const file of files) {
        next.delete(file);
        next.set(file, generation);
      }
    });
    if (this.stopped) return;
    if (this.config.idleSyncMs) {
      clearTimeout(source.idle);
      source.idle = setTimeout(() => this.syncServer(id), this.config.idleSyncMs).unref();
    }
    this.schedule(id, source);
  }

  private source(id: string): Source {
    if (!/^server-[a-f0-9]{24}$/.test(id)) throw new Error('Invalid map server ID');
    if (!this.sources.has(id)) this.sources.set(id, new Source());
    return this.sources.get(id)!;
  }

  // Serialize only local journal edits. Never hold this lock across remote I/O.
  private update(id: string, source: Source, edit?: (files: Map<string, number>) => void): Promise<void> {
    const file = path.join(this.root, '.state', this.archive ? 'sftp-archive' : 'sftp-raw', id + '.json');
    const task = source.writes.then(async () => {
      if (!source.loaded) {
        const data = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return '[]';
          throw error;
        });
        const paths: unknown = JSON.parse(data);
        if (!Array.isArray(paths) || !paths.every(p => typeof p === 'string' && isSafeRelativePath(p))) {
          throw new Error('Invalid SFTP journal');
        }
        source.files = new Map(paths.map(p => [p, 0]));
        source.loaded = true;
      }
      if (!edit) return;
      const next = new Map(source.files);
      edit(next);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify([...next.keys()]), { mode: 0o600 });
      await rename(file + '.tmp', file);
      source.files = next;
    });
    source.writes = task.catch(() => undefined);
    return task;
  }

  private schedule(id: string, source: Source): void {
    if (this.stopped) return;
    const pending = !source.loaded || source.files.size || source.full || source.recent;
    if (pending && !source.active && !source.retry) this.ready.add(id);
    while (this.jobs.size < 4 && this.ready.size) {
      const next = this.ready.values().next().value!;
      this.ready.delete(next);
      const current = this.source(next);
      const job = this.run(next, current);
      this.jobs.add(job);
      void job.finally(() => {
        this.jobs.delete(job);
        current.active = undefined;
        this.schedule(next, current);
      });
    }
  }

  private async run(id: string, source: Source): Promise<void> {
    const control = new AbortController();
    source.active = control;
    const started = Date.now();
    const timer = setTimeout(() => control.abort('timeout'), this.attemptMs);
    let operation = 'journal';
    let paths = '';
    try {
      await this.update(id, source);
      if (this.stopped || (!source.files.size && !source.full && !source.recent)) return;
      const publisher = new SftpPublisher(this.root, this.config, this.runner(id, control.signal), this.archive);
      // Immutable snapshot. A path rewritten during upload has a newer generation.
      const batch = new Map<string, number>();
      if (!source.full || !source.lastUpload) {
        for (const [file, version] of source.files) {
          batch.set(file, version);
          if (batch.size === 1000) break;
        }
      }
      operation = batch.size ? 'upload' : source.full ? 'full' : 'recent';
      source.lastUpload = operation === 'upload';
      paths = batch.size ? ` paths=${batch.size}` : '';
      log.info(`SFTP ${id} start operation=${operation}${paths}`);
      if (batch.size) {
        await publisher.publishServer(id, [...batch.keys()]);
        await this.update(id, source, next => {
          for (const [file, version] of batch) if (next.get(file) === version) next.delete(file);
        });
      } else if (operation === 'recent') {
        source.recent = false;
        await publisher.publishServer(id);
      } else {
        source.full = false;
        await publisher.syncServer(id);
      }
      log.info(`SFTP ${id} ${source.failures ? 'recovered' : 'completed'} operation=${operation}${paths} durationMs=${Date.now() - started}`);
      source.failures = 0;
    } catch (error) {
      if (operation === 'full') source.full = true;
      if (operation === 'recent') source.recent = true;
      if (this.stopped) return;
      const delay = Math.min(300000, 5000 * 2 ** Math.min(source.failures++, 6));
      log.warn(`SFTP ${id} failed operation=${operation}${paths} durationMs=${Date.now() - started} retryMs=${delay}`, error);
      source.retry = setTimeout(() => {
        source.retry = undefined;
        this.schedule(id, source);
      }, delay).unref();
    } finally {
      clearTimeout(timer);
    }
  }
}
