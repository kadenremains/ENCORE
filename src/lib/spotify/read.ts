import { listZip } from './zip';

/** One stream from Spotify's extended history: only what counting it needs. */
export interface Stream {
  start: number; // unix seconds
  end: number;
  ms: number; // how long it played
  uri: string;
  tr: string;
  ar: string; // Spotify only names the album's artist
  al: string;
  /** played to its end */
  done: boolean;
  /** in a private session: never added to anything */
  priv: boolean;
}

export const NOT_EXTENDED =
  'That’s Spotify’s short export (the last year, without the details Encore needs). Ask Spotify for “Extended streaming history” instead.';
const NOTHING = 'No Spotify streaming history in there. It should be the “Extended streaming history” zip, or the Streaming_History_….json files from it.';

const base = (path: string) => path.split('/').pop() ?? '';
const EXTENDED = /^(streaming_history_(audio|video)_.*|endsong_\d+)\.json$/i;
const SHORT = /^streaminghistory.*\.json$/i;

/**
 * Read one file of the export. The rest of each row (IP address, device, country) is dropped right
 * here: nothing past this function ever sees it.
 */
export function parseStreams(text: string): Stream[] {
  const rows = JSON.parse(text) as Record<string, unknown>[];
  if (!Array.isArray(rows)) throw new Error(NOTHING);
  if (rows.length && rows[0] && 'endTime' in rows[0]) throw new Error(NOT_EXTENDED);
  const out: Stream[] = [];
  for (const r of rows) {
    const tr = r?.master_metadata_track_name;
    const ar = r?.master_metadata_album_artist_name;
    const ms = r?.ms_played;
    if (typeof tr !== 'string' || typeof ar !== 'string' || typeof ms !== 'number' || typeof r.ts !== 'string') continue; // podcasts and the like
    if (!tr.trim() || !ar.trim()) continue;
    const end = Math.floor(Date.parse(r.ts) / 1000);
    if (!(end > 0)) continue;
    // Spotify's own start time is right even when a song was paused half way; without it, count back
    // from the end (older exports have it in milliseconds)
    let start = Math.round(end - ms / 1000);
    let told = typeof r.offline_timestamp === 'number' ? r.offline_timestamp : 0;
    if (told > 1e11) told = Math.floor(told / 1000);
    if (told >= start - 2 * 86400 && told <= start + 30) start = told;
    const al = r.master_metadata_album_album_name;
    out.push({
      start,
      end,
      ms,
      uri: typeof r.spotify_track_uri === 'string' ? r.spotify_track_uri : `${ar}\u0000${tr}`,
      tr: tr.trim(),
      ar: ar.trim(),
      al: typeof al === 'string' ? al.trim() : '',
      done: r.reason_end === 'trackdone',
      priv: r.incognito_mode === true,
    });
  }
  return out;
}

/** Every stream in the picked file(s): the zip itself, or .json files from it. Oldest first, repeats removed. */
export async function readSpotify(files: File[], progress: (done: number, total: number) => void = () => {}): Promise<Stream[]> {
  const found: { name: string; text(): Promise<string> }[] = [];
  for (const f of files) {
    if (/\.json$/i.test(f.name)) found.push({ name: f.name, text: () => f.text() });
    else found.push(...(await listZip(f)));
  }
  const parts = found.filter((f) => EXTENDED.test(base(f.name)));
  if (!parts.length) throw new Error(found.some((f) => SHORT.test(base(f.name))) ? NOT_EXTENDED : NOTHING);
  const seen = new Set<string>();
  const out: Stream[] = [];
  for (let i = 0; i < parts.length; i++) {
    progress(i, parts.length);
    await new Promise((r) => setTimeout(r)); // let the page breathe between files
    let rows: Stream[];
    try {
      rows = parseStreams(await parts[i].text());
    } catch (e) {
      throw e instanceof SyntaxError ? new Error(`${base(parts[i].name)} is damaged or cut off. Try downloading the export again.`) : e;
    }
    for (const s of rows) {
      const k = `${s.end}|${s.ms}|${s.uri}`; // exports repeat some rows exactly
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
  }
  progress(parts.length, parts.length);
  if (!out.length) throw new Error(NOTHING);
  return out.sort((a, b) => a.start - b.start);
}
