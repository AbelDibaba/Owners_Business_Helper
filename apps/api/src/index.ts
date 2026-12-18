import { buildApp } from './app.ts';
import { createAuth } from './auth.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db.ts';
import { createStorage } from './storage.ts';

const config = loadConfig();
const apiPool = createPool(config.apiDatabaseUrl);
const authPool = createPool(config.authDatabaseUrl);
const workerPool = createPool(config.workerDatabaseUrl);
const auth = createAuth({
  authPool,
  apiPool,
  secret: config.betterAuthSecret,
  baseURL: config.betterAuthUrl,
  webOrigin: config.webOrigin,
});
const app = buildApp({
  healthPool: apiPool,
  apiPool,
  workerPool,
  auth,
  logger: true,
  corsOrigin: config.webOrigin,
  storage: config.storage ? createStorage(config.storage) : null,
  secret: config.betterAuthSecret,
  docsServerUrl: config.apiDocsEnabled ? config.betterAuthUrl : undefined,
});

app.addHook('onClose', async () => {
  await Promise.all([apiPool.end(), authPool.end(), workerPool.end()]);
});
await app.listen({ port: config.apiPort, host: '0.0.0.0' });
