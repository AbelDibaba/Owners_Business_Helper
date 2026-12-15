import { buildApp } from './app.ts';
import { createAuth } from './auth.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db.ts';

const config = loadConfig();
const apiPool = createPool(config.apiDatabaseUrl);
const authPool = createPool(config.authDatabaseUrl);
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
  auth,
  logger: true,
  docsServerUrl: config.apiDocsEnabled ? config.betterAuthUrl : undefined,
});

app.addHook('onClose', async () => {
  await Promise.all([apiPool.end(), authPool.end()]);
});
await app.listen({ port: config.apiPort, host: '0.0.0.0' });
