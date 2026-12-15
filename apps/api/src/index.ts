import { buildApp } from './app.ts';
import { createPool } from './db.ts';

const pool = createPool();
const app = buildApp({ pool, logger: true });
const port = Number(process.env.API_PORT ?? 3000);

app.addHook('onClose', async () => pool.end());
await app.listen({ port, host: '0.0.0.0' });
