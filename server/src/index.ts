import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { logStructured } from './utils/logger.js';

const config = loadConfig();
const { app, store } = createApp(config);

const server = app.listen(config.port, () => {
  logStructured({
    level: 'info',
    event: 'server_started',
    port: config.port,
    storageMode: config.storageMode,
    enginePath: config.enginePath,
  });
});

function shutdown() {
  server.close(() => {
    store.close?.();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
