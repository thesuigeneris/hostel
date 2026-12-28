/**
 * Applies new migrations, then starts the API: one command for hosts that can't run a separate step before each
 * deploy (Render's free web services have no pre-deploy command, docs/DEPLOY-FREE.md). Migrations only move forward
 * and skip what is already applied, so running them on every start is safe. If they fail, the process exits before
 * it listens, and the host keeps the previous version serving.
 *   bun run src/start.ts
 */
import { assertProductionConfig } from './lib/config-check';
import { runMigrations } from './db/migrate';

// Refuse unsafe settings before touching the database, as the API itself does.
assertProductionConfig();
await runMigrations();
console.log('migrations complete');

const { default: server } = await import('./index');
// Bun serves the default export of the entry file; this file is the entry, so it hands on the API's.
export default server;
