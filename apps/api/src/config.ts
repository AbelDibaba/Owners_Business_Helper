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
  };
}
