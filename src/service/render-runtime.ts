import path from 'node:path';
import type { RenderServerConfig } from '../interfaces/render-server-config.js';
import { AppConfig, resolveMapRoot } from '../utils/app-config.js';
import { defaultLogger } from '../utils/logger.js';
import { MapSourceNotFoundError, NativeMapSource } from './native-map-source.js';
import { MapRenderPoller } from './map-render-poller.js';
import { MapSourceCacheStore, mapSourceCacheRoot } from './map-source-cache-store.js';
import { MapTileRenderer } from './map-tile-renderer.js';
import { RenderStateStore, renderStatePath } from './render-state-store.js';
import { RsyncPublisher } from './rsync-publisher.js';
import { NativeSatelliteSource } from './native-satellite-source.js';
import { SatelliteTileRenderer } from './satellite-tile-renderer.js';
import { SatelliteRenderPoller } from './satellite-render-poller.js';
import { SftpQueue } from './sftp-queue.js';
import { ArchiveTileStore } from './archive-tile-store.js';
import { ArchivePublisher } from './archive-publisher.js';
import type { TilePublisher } from '../interfaces/tile-publisher.js';
import { serverIdFor } from '../utils/server-id.js';

export interface RendererRuntimeStatus {
  servers: number;
  running: boolean;
}

export class RendererRuntime {
  private readonly timers = new Set<NodeJS.Timeout>();
  private summary?: NodeJS.Timeout;
  private started = false;
  private stopped = false;

  constructor(
    private readonly servers: RenderServerConfig[],
    private readonly poller: Pick<MapRenderPoller, 'pollServer'>,
    private readonly intervalMs: number = AppConfig.pollIntervalMs,
    private readonly satellitePoller?: Pick<SatelliteRenderPoller, 'pollServer'>,
    private readonly publisher?: { start(serverIds: string[]): void; stop(): void; status?(): string },
  ) {}

  start(): void {
    if (this.stopped || this.started) return;
    this.publisher?.start(this.servers.map((server) => serverIdFor(server.ip, server.port)));
    this.started = true;
    const groups = new Map<string, RenderServerConfig[]>();
    for (const server of this.servers) {
      const serverId = serverIdFor(server.ip, server.port);
      const group = groups.get(serverId) ?? [];
      group.push(server);
      groups.set(serverId, group);
    }
    const active = new Set<string>();
    const failed = new Set<string>();
    defaultLogger.info(`Renderer started sources=${groups.size} intervalMs=${this.intervalMs}`);
    this.summary = setInterval(() => {
      defaultLogger.info(`Renderer status sources=${groups.size} active=${[...active].join(',') || 'none'} failed=${[...failed].join(',') || 'none'} ${this.publisher?.status?.() ?? ''}`);
    }, 60000).unref();
    for (const [id, group] of groups) {
      const schedule = (delay: number) => {
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          void run();
        }, delay);
        this.timers.add(timer);
      };
      const run = async () => {
        for (const server of group) {
          if (this.stopped) break;
          active.add(id);
          const started = Date.now();
          try {
            const result = await this.poller.pollServer(server);
            failed.delete(id + '/terrain');
            if (result.rendered) defaultLogger.info(`Terrain ${id} chunks=${result.rendered} durationMs=${Date.now() - started}`);
          } catch (error) {
            failed.add(id + '/terrain');
            defaultLogger.error(`Terrain ${id} failed durationMs=${Date.now() - started}`, mapRenderPollErrorMessage(error) ?? error);
          }
          if (!this.stopped && this.satellitePoller) {
            try {
              await this.satellitePoller.pollServer(server);
              failed.delete(id + '/satellite');
            } catch (error) {
              failed.add(id + '/satellite');
              defaultLogger.error(`Satellite ${id} failed`, error);
            }
          }
        }
        active.delete(id);
        if (!this.stopped) schedule(this.intervalMs);
      };
      schedule(0);
    }
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.summary);
    this.publisher?.stop();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  status(): RendererRuntimeStatus {
    return { servers: this.servers.length, running: !this.stopped };
  }
}

export function mapRenderPollErrorMessage(error: unknown): string | undefined {
  return error instanceof MapSourceNotFoundError
    ? `Map source not found (404)`
    : undefined;
}

export function startRendererRuntime(): RendererRuntime {
  const mapRoot = resolveMapRoot();
  const state = new RenderStateStore(renderStatePath(mapRoot));
  const mode = AppConfig.publishMode;
  const publicationRoot = mode === 'archive' ? path.resolve(AppConfig.archiveRootDir) : mapRoot;
  const rsyncPublisher = new RsyncPublisher(publicationRoot, {
    target: AppConfig.rsyncTarget,
    sshKeyFile: AppConfig.rsyncSshKeyFile,
  }, undefined, mode === 'raw');
  const sftpPublisher = AppConfig.sftpTarget ? new SftpQueue(publicationRoot, {
    target: AppConfig.sftpTarget,
    configFile: AppConfig.sftpConfigFile,
    idleSyncMs: AppConfig.sftpIdleSyncMs,
    fullSyncMs: AppConfig.sftpFullSyncMs,
  }, mode === 'archive') : undefined;
  const rawPublisher: TilePublisher = {
    publishServer: async (serverId: string, changedFiles?: string[]): Promise<void> => {
      await rsyncPublisher.publishServer(serverId);
      await sftpPublisher?.publishServer(serverId, changedFiles);
    },
  };
  const archivePublisher = mode === 'archive' && (AppConfig.rsyncTarget || AppConfig.sftpTarget)
    ? new ArchivePublisher(new ArchiveTileStore(mapRoot, publicationRoot), rsyncPublisher, sftpPublisher)
    : undefined;
  const publisher = archivePublisher ?? rawPublisher;
  const runtime = new RendererRuntime(
    AppConfig.renderServers,
    new MapRenderPoller(
      new NativeMapSource(),
      new MapTileRenderer(mapRoot),
      state,
      new MapSourceCacheStore(mapSourceCacheRoot(mapRoot)),
      publisher,
    ),
    AppConfig.pollIntervalMs,
    new SatelliteRenderPoller(new NativeSatelliteSource(), new SatelliteTileRenderer(mapRoot), state, publisher),
    archivePublisher ?? sftpPublisher,
  );
  runtime.start();
  return runtime;
}
