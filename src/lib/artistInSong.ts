import type { Library } from './library';
import type { Fix } from './mismatches';

/** A song whose name starts with an artist ("Drake - God's Plan (Official Video)"), as YouTube scrobbles often do. */
export interface ArtistInSong {
  /** as Encore shows it */
  artist: string;
  song: string;
  plays: number;
  /** the latest play, and its names on Last.fm (for the link) */
  last: number;
  lastfm: { artist: string; song: string };
  /** what it probably should be */
  guess: { artist: string; song: string; tag: string };
}

// "Drake ft. Future", "Drake x Future", "Drake & Future", "Drake, Future": the first is the artist
const WITH = /\s+(?:feat\.?|ft\.?|featuring|x|&)(?=\s)|,(?=\s)/gi;
// a video site's tag at the end: "(Official Video)", "[Official Music Video]", "(Lyrics)", "(Visualizer)"
const TAG = /\s*[([]\s*((?:official\s+)?(?:music\s+|lyric\s+)?(?:video|audio)|lyrics?|visuali[sz]er|hd|hq)\s*[)\]]\s*$/i;

/**
 * Songs named "<artist> - <song>": the part before the dash is the scrobbled artist (or that artist
 * with a feature), or another artist you've played. Anything else with a dash ("Song - Remix",
 * "Song - Live") is left alone.
 */
export function findArtistInSong(lib: Library): ArtistInSong[] {
  const artistPlays = new Int32Array(lib.artists.length);
  const trackPlays = new Int32Array(lib.tracks.length);
  const lastAt = new Int32Array(lib.tracks.length).fill(-1);
  for (let i = 0; i < lib.n; i++) {
    artistPlays[lib.artist[i]]++;
    trackPlays[lib.track[i]]++;
    lastAt[lib.track[i]] = i; // (plays are in time order)
  }
  const known = new Map<string, string>();
  lib.artists.forEach((a, i) => artistPlays[i] && known.set(a.name.toLowerCase(), a.name));

  const out: ArtistInSong[] = [];
  lib.tracks.forEach((t, ti) => {
    if (!trackPlays[ti]) return;
    const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(t.name);
    if (!m) return;
    const before = m[1].trim();
    const artist = lib.artists[t.artist].name;
    // the whole part, or the longest start of it that's an artist ("Lil X x Drake" → Lil X)
    const cuts = [before.length, ...[...before.matchAll(WITH)].map((w) => w.index).reverse()];
    const own = artist.toLowerCase();
    const base = cuts.map((c) => before.slice(0, c).trim().toLowerCase()).find((b) => b === own || (b.length >= 2 && known.has(b)));
    if (!base) return;
    const tagged = TAG.exec(m[2]);
    const song = (tagged ? m[2].slice(0, tagged.index) : m[2]).trim().replace(/^["“](.+)["”]$/, '$1');
    if (!song) return;
    const i = lastAt[ti];
    const o = lib.orig?.get(i);
    out.push({
      artist,
      song: t.name,
      plays: trackPlays[ti],
      last: lib.ts[i],
      lastfm: { artist: o?.ar ?? artist, song: o?.tr ?? t.name },
      // the whole part before the dash when it names features too ("Drake ft. Future")
      guess: { artist: before.toLowerCase() === base ? (base === own ? artist : known.get(base)!) : before, song, tag: tagged ? tagged[1] : '' },
    });
  });
  return out.sort((a, b) => b.plays - a.plays || b.last - a.last);
}

/** Group id for a song's move (undo works per song). */
export const songMoveId = (artist: string, song: string) => `artist-in-song:${artist.toLowerCase()}\u0000${song.toLowerCase()}`;

/** Counting one song (by its artist) as another artist and song, as a Clean up-style fix that can be undone. */
export const songMoveFix = (artist: string, song: string, toArtist: string, toSong: string): Fix => ({
  k: 'song',
  a: artist.toLowerCase(),
  from: song.toLowerCase(),
  ta: toArtist.trim(),
  to: toSong.trim(),
  g: songMoveId(artist, song),
  at: Date.now(),
  n: `was “${song}” by ${artist}`,
  fn: song,
});

/** Your songs with their plays, for "is this one already in Encore?" and suggestions. */
export function songsWithPlays(lib: Library): { artist: string; song: string; plays: number }[] {
  const plays = new Int32Array(lib.tracks.length);
  for (let i = 0; i < lib.n; i++) plays[lib.track[i]]++;
  const out: { artist: string; song: string; plays: number }[] = [];
  lib.tracks.forEach((t, i) => plays[i] && out.push({ artist: lib.artists[t.artist].name, song: t.name, plays: plays[i] }));
  return out.sort((a, b) => b.plays - a.plays);
}
