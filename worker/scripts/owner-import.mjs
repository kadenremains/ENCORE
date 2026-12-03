#!/usr/bin/env node
/**
 * Put plays imported from elsewhere (YouTube Music history) on an owner account, so its devices
 * download them with their sync (GET /imports). The plays are encrypted here with the account's
 * data key (owner accounts' devices keep a copy of it on the server: see owner-data.mjs), so the
 * database only ever holds them unreadable. Re-running replaces the earlier import; devices pick up
 * the new one on their next sync. Only works for accounts in OWNERS.
 *
 * Needs your Cloudflare login (wrangler), so nobody else can run it against your database.
 *
 *   node scripts/owner-import.mjs <plays.json> [lastfm-username] [--local] [--dry-run]
 *
 * plays.json: [{ "ts": unix seconds, "ar": artist, "tr": song, "al": album ('' = none), "aa"?: album artist (give it for every
 * play with an album, so Encore doesn't guess it) }, ...]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { webcrypto as crypto } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const local = args.includes('--local');
const dry = args.includes('--dry-run');
const [file, userArg] = args.filter((a) => !a.startsWith('--'));
const owners = /OWNERS\s*=\s*"([^"]*)"/.exec(readFileSync(join(root, 'wrangler.toml'), 'utf8'))?.[1].split(',').map((s) => s.trim().toLowerCase()) ?? [];
const user = (userArg ?? owners[0] ?? '').toLowerCase();
if (!file || !/^[\w.-]{2,32}$/.test(user)) throw new Error('usage: node scripts/owner-import.mjs <plays.json> [lastfm-username] [--local] [--dry-run]');
if (!owners.includes(user)) throw new Error(`${user} isn't an owner account (OWNERS in wrangler.toml): only owners' imports can be encrypted here.`);

const NAME = 'ytm';
const LABEL = 'YouTube Music';
const PIECE = 90_000; // D1 takes SQL statements up to 100 KB: the encrypted import goes in pieces

function d1(sqlOrFile, isFile = false) {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'encore', local ? '--local' : '--remote', '--json', '-y', isFile ? '--file' : '--command', sqlOrFile], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 30 });
  // a --file run against the remote database reports progress rather than rows: the check below reads them
  if (isFile) return [];
  return JSON.parse(out)[0]?.results ?? [];
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ---- the plays, compact: each name once, five numbers a play (time, artist, song, album, album artist or -1) ----
const rows = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(rows) || !rows.length) throw new Error('no plays in ' + file);
rows.sort((a, b) => a.ts - b.ts);
const names = [];
const index = new Map();
const id = (s) => {
  let i = index.get(s);
  if (i === undefined) {
    i = names.length;
    index.set(s, i);
    names.push(s);
  }
  return i;
};
const plays = [];
for (const r of rows) {
  if (!Number.isInteger(r.ts) || r.ts <= 0 || typeof r.ar !== 'string' || !r.ar || typeof r.tr !== 'string' || !r.tr || typeof r.al !== 'string') throw new Error('bad play: ' + JSON.stringify(r));
  // the album artist is always written when given, even when it's the song's artist: then Encore never
  // guesses it from Last.fm's grouping (which only knows albums you scrobbled)
  plays.push(r.ts, id(r.ar), id(r.tr), id(r.al), r.al && r.aa ? id(r.aa) : -1);
}
const text = JSON.stringify({ v: 1, label: LABEL, names, plays });

// ---- encrypt with the account's data key, exactly as the app does (seal(): "e1:z" + base64(iv | AES-GCM(gzip))) ----
const vault = d1(`SELECT kid, escrow FROM vault WHERE user = ${q(user)}`)[0];
if (!vault?.escrow) throw new Error(`${user} has no key copy on the server yet (open Encore signed in once, then try again).`);
const raw = Buffer.from(vault.escrow, 'base64');
const kid = Buffer.from(await crypto.subtle.digest('SHA-256', raw)).toString('hex').slice(0, 32);
if (kid !== vault.kid) throw new Error("the key copy doesn't match the account's key");
const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const body = gzipSync(Buffer.from(text, 'utf8'));
const ct = Buffer.from(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body));
const sealed = `e1:z${Buffer.concat([Buffer.from(iv), ct]).toString('base64')}`;
// check it opens again before anything is written
const back = Buffer.from(sealed.slice(4), 'base64');
const opened = Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: back.subarray(0, 12) }, key, back.subarray(12)));
if (!opened.equals(body)) throw new Error('encrypted import did not open again');

// ---- replace the account's earlier import with this one, in one go ----
const rev = Date.now();
const keyName = `${NAME}@${rev}`;
const pieces = [];
for (let i = 0; i < sealed.length; i += PIECE) pieces.push(sealed.slice(i, i + PIECE));
const sql = [
  `DELETE FROM chunks WHERE user = ${q(user)} AND kind = 'import' AND key LIKE '${NAME}@%';`,
  ...pieces.map((p, seq) => `INSERT INTO chunks (user, kind, key, seq, data) VALUES (${q(user)}, 'import', ${q(keyName)}, ${seq}, ${q(p)});`),
].join('\n');
console.log(`${user}: ${(plays.length / 5).toLocaleString()} plays, ${names.length.toLocaleString()} names; ${Math.round(text.length / 1024)} KB -> ${Math.round(sealed.length / 1024)} KB encrypted in ${pieces.length} pieces, as ${keyName} (${local ? 'local' : 'REMOTE'} database)`);
if (dry) process.exit(0);
const dir = mkdtempSync(join(tmpdir(), 'encore-import-'));
try {
  writeFileSync(join(dir, 'import.sql'), sql);
  d1(join(dir, 'import.sql'), true);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const check = d1(`SELECT key, count(*) AS n, sum(length(data)) AS bytes FROM chunks WHERE user = ${q(user)} AND kind = 'import' GROUP BY key`);
console.log('now stored:', JSON.stringify(check));
