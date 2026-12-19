import { buildApp } from './app.ts';
import { createAuth } from './auth.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db.ts';
import { createStorage } from './storage.ts';
import { startJobs, type Jobs } from './jobs/index.ts';
import { handleBotUpdate } from './routes/telegram.ts';
import { createTelegramBot, pollTelegram } from './telegram.ts';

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
// Telegram (Day 24): when a bot is set up, the job queue delivers notifications to it. On staging the
// jobs run here, in the API, until the separate worker service is added (Architecture.md §10).
const bot = config.telegram ? createTelegramBot(config.telegram.botToken) : null;
let jobs: Jobs | null = null;
if (bot) {
  // A queue that cannot start must not take the API down: the app works, only Telegram waits.
  jobs = await startJobs({ connectionString: config.workerDatabaseUrl, pool: workerPool, sender: bot, webOrigin: config.webOrigin, log: { warn: (o, m) => console.warn(m, o) } })
    .catch((err) => { console.error('job queue did not start; nothing goes to Telegram', err); return null; });
}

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
  telegram: bot && config.telegram
    ? { sender: bot, botUsername: config.telegram.botUsername, webhookSecret: config.telegram.webhookSecret }
    : null,
  onNotification: jobs ? (id) => void jobs.enqueue(id) : undefined,
});

// Bot messages: a webhook on staging and production (Telegram calls us), polling locally.
let stopPolling: (() => void) | undefined;
if (bot && config.telegram) {
  if (config.telegram.webhookSecret) {
    await bot.setWebhook(`${config.betterAuthUrl.replace(/\/$/, '')}/api/v1/hooks/telegram`, config.telegram.webhookSecret)
      .catch((err) => app.log.warn({ err }, 'could not register the Telegram webhook'));
  } else {
    stopPolling = pollTelegram(bot, (u) => handleBotUpdate(workerPool, bot, u), app.log);
  }
}

app.addHook('onClose', async () => {
  stopPolling?.();
  await jobs?.stop();
  await Promise.all([apiPool.end(), authPool.end(), workerPool.end()]);
});
await app.listen({ port: config.apiPort, host: '0.0.0.0' });
