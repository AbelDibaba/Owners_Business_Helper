/** Settings read from the environment (see .env.example). Fails fast when one is missing. */
export interface Config {
  apiPort: number;
  apiDatabaseUrl: string;
  authDatabaseUrl: string;
  workerDatabaseUrl: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
  webOrigin: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment setting ${name} (see .env.example)`);
  return value;
}

export function loadConfig(): Config {
  return {
    apiPort: Number(process.env.API_PORT ?? 3000),
    apiDatabaseUrl: required('API_DATABASE_URL'),
    authDatabaseUrl: required('AUTH_DATABASE_URL'),
    workerDatabaseUrl: required('WORKER_DATABASE_URL'),
    betterAuthSecret: required('BETTER_AUTH_SECRET'),
    betterAuthUrl: required('BETTER_AUTH_URL'),
    webOrigin: required('WEB_ORIGIN'),
  };
}
