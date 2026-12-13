import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { jest } from '@jest/globals';
import { SftpQueue } from '../src/service/sftp-queue.js';
import { defaultLogger } from '../src/utils/logger.js';

const config = { target: 'test:', configFile: '/private', idleSyncMs: 0, fullSyncMs: 0 };
const id = 'server-' + 'a'.repeat(24);
const other = 'server-' + 'b'.repeat(24);
let root: string;
let queue: SftpQueue;

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await sleep(3);
  }
  throw new Error('Queue did not reach expected state: ' + queue.status());
}

beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'sftp-queue-')); });
afterEach(async () => {
  await queue?.stop();
  jest.useRealTimers();
  jest.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

it('keeps accepting local changes and other sources while a transfer stalls', async () => {
  const calls: string[] = [];
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  queue = new SftpQueue(root, config, false, server => async () => {
    calls.push(server);
    if (calls.length === 1) await stalled;
  });
  await queue.publishServer(id, ['one.png']);
  await until(() => calls.length === 1);
  for (let i = 0; i < 10; i++) await queue.publishServer(id, ['one.png']);
  await queue.publishServer(other, ['two.png']);
  await until(() => calls.includes(other));
  expect(calls).toEqual([id, other]);
  release();
  await until(() => queue.status().includes('sftpActive=0'));
  expect(calls).toEqual([id, other, id]);
});

it('backs off after interrupted staging and retries before promoting', async () => {
  jest.useFakeTimers();
  const calls: string[] = [];
  queue = new SftpQueue(root, config, true, () => async (_, args) => {
    calls.push(args[2]);
    if (calls.length < 3) throw new Error('connection lost');
  });
  await queue.publishServer(id, ['8/1.zip']);
  await until(() => queue.status().includes('degraded=' + id));
  await queue.publishServer(id, ['8/1.zip']);
  await jest.advanceTimersByTimeAsync(4999);
  expect(calls).toEqual(['copy']);
  await jest.advanceTimersByTimeAsync(1);
  await until(() => calls.length === 2 && queue.status().includes('sftpActive=0'));
  await jest.advanceTimersByTimeAsync(9999);
  expect(calls).toEqual(['copy', 'copy']);
  await jest.advanceTimersByTimeAsync(1);
  await until(() => queue.status().includes('degraded=none'));
  expect(calls).toEqual(['copy', 'copy', 'copy', 'move']);
  await queue.stop();
  expect(jest.getTimerCount()).toBe(0);
});

it('aborts on shutdown and replays the journal after restart with both timers disabled', async () => {
  let started = false;
  queue = new SftpQueue(root, config, false, (_, signal) => async () => {
    started = true;
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('stop'))));
  });
  await queue.publishServer(id, ['one.png']);
  await until(() => started);
  await queue.stop();
  await until(() => queue.status().includes('sftpActive=0'));
  let manifest = '';
  queue = new SftpQueue(root, config, false, () => async (_, args) => {
    manifest = await readFile(args[args.indexOf('--files-from') + 1], 'utf8');
  });
  queue.start([id]);
  await until(() => queue.status().includes('sftpActive=0'));
  expect(manifest).toBe('one.png\n');
});

it('timestamps every line without logging arbitrary remote errors', () => {
  jest.replaceProperty(process, 'env', { ...process.env, LOG_LEVEL: 'debug' });
  const output = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  defaultLogger.error('publication failed', new Error('sftp://user:secret@remote'));
  expect(output.mock.calls.length).toBeGreaterThan(0);
  for (const [line] of output.mock.calls) {
    expect(line).toMatch(/^\d{4}-\d\d-\d\dT.*Z error /);
    expect(line).not.toContain('secret');
  }
});

it('limits active sources and releases a stalled slot at the attempt deadline', async () => {
  const ids = 'abcdef'.split('').map(char => 'server-' + char.repeat(24));
  const started: string[] = [];
  let active = 0;
  let peak = 0;
  queue = new SftpQueue(root, config, false, (server, signal) => async () => {
    started.push(server);
    peak = Math.max(peak, ++active);
    try {
      if (started.length <= 4) {
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('copy timeout'))));
      }
    } finally { active--; }
  }, 250);
  await Promise.all(ids.map(server => queue.publishServer(server, ['one.png'])));
  await until(() => started.length === 6 && queue.status().includes('sftpActive=0'));
  expect(peak).toBe(4);
  expect(active).toBe(0);
  expect(new Set(started)).toEqual(new Set(ids));
});
