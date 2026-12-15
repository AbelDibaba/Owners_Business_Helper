import { execSync } from 'node:child_process';

// Sample data: owner with three businesses; manager reset to the temporary password.
export default function globalSetup() {
  execSync('pnpm --filter @obh/api seed:dev', { stdio: 'inherit' });
}
