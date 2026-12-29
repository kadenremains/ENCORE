#!/usr/bin/env node
/**
 * Leave a Spotify import for someone who gave you their export, so they don't have to add it
 * themselves. Nobody but the account's own devices can read its data key, so this can't write the
 * import directly: it's left locked with a fresh key that only the Worker has (the DELIVERY_KEY
 * secret), and on the account's next sync the Worker locks it again with the account's own key.
 * Nothing the account has is read or changed; they can remove the import in Settings -> Data.
 *
 * Needs your Cloudflare login (wrangler). One delivery at a time (the key is replaced each run).
 *
 *   node scripts/owner-deliver.mjs <import.json> <lastfm-username> [--local] [--dry-run]
 *
 * import.json: what the app stores for a Spotify import (src/lib/imports.ts, ImportFile).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { webcrypto as crypto } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const local = args.includes('--local');
const persist = args.find((a) => a.startsWith('--persist-to='))?.split('=')[1]; // (tests: another local database)
const [file, userArg] = args.filter((a) => !a.startsWith('--'));
const user = (userArg ?? '').toLowerCase();
if (!file || !/^[\w.-]{2,32}$/.test(user)) throw new Error('usage: node scripts/owner-deliver.mjs <import.json> <lastfm-username> [--local] [--dry-run]');
const PIECE = 90_000; // D1 takes SQL statements up to 100 KB

const wrangler = (a, input) => execFileSync('npx', ['wrangler', ...a], { cwd: root, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'], maxBuffer: 1 << 28 });
const d1 = (...a) => wrangler(['d1', 'execute', 'encore', ...(local ? ['--local', ...(persist ? ['--persist-to', persist] : [])] : ['--remote']), '--json', '-y', ...a]);
const query = (sql) => JSON.parse(d1('--command', sql))[0]?.results ?? [];

const imp = JSON.parse(readFileSync(file, 'utf8'));
if (imp.v !== 1 || !Array.isArray(imp.names) || !Array.isArray(imp.plays) || !imp.plays.length || imp.plays.length % 5) throw new Error('not an import: ' + file);

const state = query(`SELECT (SELECT count(*) FROM vault WHERE user = '${user}' AND skey IS NOT NULL) AS k, (SELECT count(*) FROM chunks WHERE user = '${user}' AND kind = 'import' AND key LIKE 'spotify@%') AS has, (SELECT count(*) FROM chunks WHERE kind = 'delivery') AS waiting`)[0];
if (!state.k) throw new Error(`${user} has no Encore account that syncs yet (they need to sign in once).`);
if (state.has) throw new Error(`${user} already has a Spotify import: it stays theirs.`);
if (state.waiting) throw new Error('another delivery is still waiting to be picked up');

const raw = crypto.getRandomValues(new Uint8Array(32));
const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = Buffer.from(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzipSync(JSON.stringify(imp))));
const sealed = `e1:z${Buffer.concat([Buffer.from(iv), ct]).toString('base64')}`;
const sql = [];
for (let i = 0, seq = 0; i < sealed.length; i += PIECE, seq++) sql.push(`INSERT INTO chunks (user, kind, key, seq, data) VALUES ('${user}', 'delivery', 'spotify', ${seq}, '${sealed.slice(i, i + PIECE)}');`);
console.log(`${user}: ${(imp.plays.length / 5).toLocaleString()} plays, ${Math.round(sealed.length / 1024)} KB encrypted in ${sql.length} pieces (${local ? 'local' : 'REMOTE'} database)`);
if (args.includes('--dry-run')) process.exit(0);

const secret = Buffer.from(raw).toString('base64');
if (local) writeFileSync(join(persist ?? tmpdir(), 'delivery.key'), secret, { mode: 0o600 }); // for wrangler dev --var DELIVERY_KEY:…
else wrangler(['secret', 'put', 'DELIVERY_KEY'], secret);
const dir = mkdtempSync(join(tmpdir(), 'encore-deliver-'));
try {
  writeFileSync(join(dir, 'delivery.sql'), sql.join('\n'));
  d1('--file', join(dir, 'delivery.sql'));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('waiting for their next sync:', JSON.stringify(query("SELECT count(*) AS pieces, sum(length(data)) AS bytes FROM chunks WHERE kind = 'delivery'")));
