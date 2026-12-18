// Creates the documents bucket (with browser CORS for the web app) in the local SeaweedFS
// container, or in whichever S3-compatible store the S3_* settings name. Run once after
// `pnpm storage:up` (and in CI). Staging and production buckets are made in Cloudflare instead.
import { loadConfig } from '../src/config.ts';
import { createStorage } from '../src/storage.ts';

const config = loadConfig();
if (!config.storage) {
  console.error('No S3_ENDPOINT in .env: nothing to set up (see .env.example).');
  process.exit(1);
}
const storage = createStorage(config.storage);
for (let attempt = 1; ; attempt++) {
  try {
    await storage.ensureBucket(config.webOrigin);
    break;
  } catch (err) {
    if (attempt >= 20) throw err;
    await new Promise((r) => setTimeout(r, 1500)); // the container may still be starting
  }
}
console.log(`Bucket ${storage.bucket} is ready at ${config.storage.endpoint}.`);
