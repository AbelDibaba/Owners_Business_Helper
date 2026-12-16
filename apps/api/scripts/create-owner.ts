// Creates the business owner's login and account on staging or production (Day 10). He then
// signs in with the temporary password, chooses his own, and adds his businesses in the app.
// Usage (from the repository root, after scripts/setup-staging-db.sh wrote .env.staging):
//   pnpm --filter @obh/api create-owner:staging --phone 0911234567 --name "Abebe Kebede" --account "Abebe Group"
import { parseArgs } from 'node:util';
import { normalizeEthiopianPhone } from '@obh/shared';
import { createAuth } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { createPool } from '../src/db.ts';
import { createUserWithProfile, generateTemporaryPassword } from '../src/users.ts';

// pnpm passes a separating "--" through to the script; ignore it.
const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: { phone: { type: 'string' }, name: { type: 'string' }, account: { type: 'string' } },
});
const phone = values.phone ? normalizeEthiopianPhone(values.phone) : null;
if (!phone || !values.name || !values.account) {
  console.error('Usage: create-owner --phone 0911234567 --name "Full Name" --account "Business group name"');
  process.exit(1);
}

const config = loadConfig();
const apiPool = createPool(config.apiDatabaseUrl);
const authPool = createPool(config.authDatabaseUrl);
const workerPool = createPool(config.workerDatabaseUrl);
const auth = createAuth({
  authPool, apiPool, secret: config.betterAuthSecret, baseURL: config.betterAuthUrl, webOrigin: config.webOrigin,
});

try {
  const existing = await workerPool.query(`select id from profile where phone = $1`, [phone]);
  if (existing.rowCount) {
    console.error(`A login with ${phone} already exists; nothing changed.`);
    process.exitCode = 1;
  } else {
    const password = generateTemporaryPassword();
    const ownerId = await createUserWithProfile(auth, workerPool, {
      fullName: values.name, phone, password, mustChangePassword: true,
    });
    await workerPool.query(
      `insert into account (name, owner_user_id, created_by) values ($1, $2, $2)`, [values.account, ownerId]);
    console.log(`Owner created: ${values.name}, ${phone}`);
    console.log(`Temporary password (shown once; he chooses his own at first sign-in): ${password}`);
  }
} finally {
  await Promise.all([apiPool.end(), authPool.end(), workerPool.end()]);
}
