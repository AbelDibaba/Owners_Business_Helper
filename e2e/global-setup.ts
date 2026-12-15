import { execSync } from 'node:child_process';

// Sample data: owner with three businesses; manager reset to the temporary password.
// Businesses left behind by an interrupted browser test ("E2E …") are archived first.
export default function globalSetup() {
  execSync('bash scripts/run-sql.sh scripts/e2e-cleanup.sql', { stdio: 'inherit' });
  execSync('pnpm --filter @obh/api seed:dev', { stdio: 'inherit' });
}
