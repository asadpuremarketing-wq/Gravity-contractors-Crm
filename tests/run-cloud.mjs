// npm run test:cloud   — full test suite against the Cloudflare version (worker.js + D1, local simulator)
// npm run test:vercel  — full test suite against the Vercel version (api/index.js + Turso, local stand-in)
import { spawnSync } from 'node:child_process';
const target = process.argv[2] === 'vercel' ? 'vercel' : 'worker';
const r = spawnSync(process.execPath, ['--no-warnings', '--test', '--test-concurrency=1', '--test-reporter=spec',
  'tests/api.test.mjs', 'tests/security.test.mjs', 'tests/email.test.mjs', 'tests/ui.test.mjs'], { stdio: 'inherit', env: { ...process.env, TEST_TARGET: target } });
process.exit(r.status ?? 1);
