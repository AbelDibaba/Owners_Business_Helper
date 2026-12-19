/** Settings read from the environment (see .env.example). Fails fast when one is missing. */
export interface Config {
  apiPort: number;
  apiDatabaseUrl: string;
  authDatabaseUrl: string;
  workerDatabaseUrl: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
  webOrigin: string;
  /** API_DOCS_ENABLED=true serves the OpenAPI reference at /api/docs (local and staging only). */
  apiDocsEnabled: boolean;
  /** File storage (Cloudflare R2; SeaweedFS locally and in CI). Null when not set: uploads then fail with a clear error. */
  storage: StorageConfig | null;
  /** The Telegram bot (Day 24). Null when TELEGRAM_BOT_TOKEN is not set: nothing is sent to Telegram. */
  telegram: TelegramConfig | null;
}

export interface TelegramConfig {
  botToken: string;
  /** The bot's username without @, for the t.me link. */
  botUsername: string;
  /** Set on staging and production: Telegram calls POST /api/v1/hooks/telegram with this secret. Unset: the API polls (local). */
  webhookSecret: string | null;
}

export interface StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment setting ${name} (see .env.example)`);
  return value;
}

export function loadConfig(): Config {
  return {
    // Render sets PORT; locally API_PORT (default 3000).
    apiPort: Number(process.env.API_PORT ?? process.env.PORT ?? 3000),
    apiDatabaseUrl: required('API_DATABASE_URL'),
    authDatabaseUrl: required('AUTH_DATABASE_URL'),
    workerDatabaseUrl: required('WORKER_DATABASE_URL'),
    betterAuthSecret: required('BETTER_AUTH_SECRET'),
    betterAuthUrl: required('BETTER_AUTH_URL'),
    webOrigin: required('WEB_ORIGIN'),
    apiDocsEnabled: process.env.API_DOCS_ENABLED === 'true',
    storage: process.env.S3_ENDPOINT
      ? {
          endpoint: process.env.S3_ENDPOINT,
          region: process.env.S3_REGION ?? 'auto',
          accessKeyId: required('S3_ACCESS_KEY_ID'),
          secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
          bucket: required('S3_BUCKET'),
        }
      : null,
    telegram: process.env.TELEGRAM_BOT_TOKEN
      ? {
          botToken: process.env.TELEGRAM_BOT_TOKEN.trim(),
          botUsername: required('TELEGRAM_BOT_USERNAME').trim().replace(/^@/, ''),
          webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || null,
        }
      : null,
  };
}
