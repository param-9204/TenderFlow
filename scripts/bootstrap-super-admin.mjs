// Usage: node scripts/bootstrap-super-admin.mjs local|remote
// Reads BOOTSTRAP_SECRET from supabase/functions/.env and the function URL from .env.
import { readFileSync } from 'node:fs';

function readEnv(path) {
  try {
    return Object.fromEntries(
      readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l && !l.startsWith('#') && l.includes('='))
        .map((l) => {
          const i = l.indexOf('=');
          return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        }),
    );
  } catch {
    return {};
  }
}

const target = process.argv[2] ?? 'local';
const fnEnv = readEnv('supabase/functions/.env');
const appEnv = readEnv('.env');

const baseUrl = target === 'local' ? 'http://127.0.0.1:54321' : appEnv.VITE_SUPABASE_URL;
const secret = process.env.BOOTSTRAP_SECRET ?? fnEnv.BOOTSTRAP_SECRET;
// New publishable key goes in `apikey` (not a JWT, so never in Authorization).
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? appEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!baseUrl || !secret) {
  console.error('Missing Supabase URL or BOOTSTRAP_SECRET');
  process.exitCode = 1;
} else {
  await run();
}

async function run() {

const res = await fetch(`${baseUrl}/functions/v1/bootstrap-super-admin`, {
  method: 'POST',
  headers: {
    'x-bootstrap-secret': secret,
    ...(publishableKey ? { apikey: publishableKey } : {}),
  },
});
const body = await res.text();
console.log(res.status, body);
// 409: an active admin already exists, so bootstrap is closed. Nothing to do; not a failure.
if (res.status === 409) console.log('Already bootstrapped. Manage admins from the app.');
// Set the exit code instead of calling process.exit(): avoids a libuv assertion on Windows while sockets close.
process.exitCode = res.ok || res.status === 409 ? 0 : 1;
}
