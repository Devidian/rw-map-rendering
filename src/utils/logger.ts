import { AppConfig } from './app-config.js';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const order: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

class Logger {
  debug(...args: unknown[]): void {
    this.write('debug', args);
  }

  info(...args: unknown[]): void {
    this.write('info', args);
  }

  warn(...args: unknown[]): void {
    this.write('warn', args);
  }

  error(...args: unknown[]): void {
    this.write('error', args);
  }

  private write(level: LogLevel, args: unknown[]): void {
    if (AppConfig.logLevel === 'off') return;
    if (order[level] < order[AppConfig.logLevel]) return;
    const time = new Date().toISOString();
    const message = args.map(value => value instanceof Error ? safeError(value, AppConfig.logLevel === 'debug')
      : typeof value === 'string' ? value : JSON.stringify(value)).join(' ');
    for (const line of message.split(/\r?\n/)) console[level](`${time} ${level} ${line}`);
  }
}

export const defaultLogger = new Logger();

// Remote responses, malformed JSON and URLs can all appear in arbitrary error messages.
function safeError(error: Error, debug: boolean): string {
  const known = /^(copy|sync|move) (timeout|shutdown|[a-z ]+ exit=(null|\d+))$/.test(error.message)
    || /^(Map (source|acknowledgement) returned HTTP \d{3}|Invalid SFTP journal|rsync exited with code (null|\d+))$/.test(error.message);
  const reason = known ? error.message : (error as NodeJS.ErrnoException).code ?? error.constructor.name;
  if (!debug) return reason;
  const frames = error.stack?.split('\n').filter(line => /^ +at /.test(line)
    && !line.includes('://') || /^ +at [\w.<> ]+ \(file:\/\/\/[^?#]+:\d+:\d+\)$/.test(line)).slice(0, 8) ?? [];
  return [reason, ...frames].join('\n');
}
