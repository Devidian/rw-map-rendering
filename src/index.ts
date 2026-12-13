import { createServer } from 'node:http';
import { createApp } from './server.js';
import { startRendererRuntime } from './service/render-runtime.js';
import { AppConfig } from './utils/app-config.js';
import { defaultLogger } from './utils/logger.js';

let stopRuntime: (() => void) | undefined;
process.on('uncaughtException', (error) => {
  defaultLogger.error('Fatal renderer error', error);
  stopRuntime?.();
  process.exit(1);
});

const runtime = startRendererRuntime();
stopRuntime = () => runtime.stop();
const app = createApp(runtime);

const server = createServer(app).listen(AppConfig.port, AppConfig.host, () => {
  defaultLogger.info('RW map rendering health server listening');
});

function shutdown(): void {
  runtime.stop();
  server.close();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
