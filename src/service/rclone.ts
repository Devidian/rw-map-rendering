import { spawn } from 'node:child_process';
import type { CommandRunner } from './rsync-publisher.js';
import { defaultLogger } from '../utils/logger.js';

// Drain stderr without forwarding remote paths, credentials or arbitrary server text.
export function rcloneRunner(serverId: string, signal: AbortSignal): CommandRunner {
  return (command, args) => new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const operation = args[2];
    defaultLogger.debug(`SFTP ${serverId} operation=${operation}`);
    const child = spawn(command, [
      '--contimeout', '15s', '--timeout', '60s', '--retries', '1', '--low-level-retries', '1',
      ...args,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    const abort = () => { child.kill('SIGKILL'); };
    signal.addEventListener('abort', abort, { once: true });
    let reason = 'command failed';
    child.stderr.on('data', (data: Buffer) => {
      const match = /connection refused|connection reset|timed? out|timeout|broken pipe|unexpected EOF|rename failed|connection lost|authentication failed/i.exec(data.toString());
      if (match) reason = match[0].toLowerCase();
    });
    child.once('error', () => { reason = 'process error'; });
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(new Error(`${operation} ${signal.reason}`));
      else if (code === 0) resolve();
      else reject(new Error(`${operation} ${reason} exit=${code}`));
    });
  });
}
