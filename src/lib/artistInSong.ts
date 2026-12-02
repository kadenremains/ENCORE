import type { Library } from './library';
import type { Fix } from './mismatches';

/** A song whose name has the artist in it ("Drake - God's Plan (Official Video)", or "Song - Artist"), as YouTube scrobbles often do. */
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
// any bracketed bit at the end ("(Shortened)", "[remastered]")
const BRACKET = /\s*[([][^()[\]]*[)\]]\s*$/;
// words after a dash that describe the song, not who it's by ("Song - Live", even if you play an artist called Live)
const VERSION = /^(live|remix|mix|edit|acoustic|demo|instrumental|interlude|intro|outro|skit|remaster(ed)?|version|extended|radio edit|clean|explicit|sped up|slowed|slowed \+ reverb|reverb|bonus|single|ep|original)$/i;

/** Fancy letters (𝘂𝗻𝘁𝗶𝗹𝗷𝗮𝗽𝗮𝗻, ｆｕｌｌ ｗｉｄｔｈ) as plain ones, so they match. */
const plainLetters = (s: string) => s.normalize('NFKC');
/** An artist name for matching: plain letters, any capitals, no periods or apostrophes ("D Savage" = "D. Savage"). */
const artistKey = (s: string) =>
  plainLetters(s)
    .toLowerCase()
    .replace(/[.'’‘`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const unquote = (s: string) => s.trim().replace(/^["“](.+)["”]$/, '$1');

/**
 * Songs named "<artist> - <song>", or the other way round "<song> - <artist>": the artist part is
 * the scrobbled artist (or that artist with a feature), or another artist you've played. Fancy letters
 * count as plain ones. Anything else with a dash ("Song - Remix", "Song - Live") is left alone.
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
  // (the most-played spelling when two only differ by a period)
  lib.artists.forEach((a, i) => {
    if (!artistPlays[i]) return;
    const k = artistKey(a.name);
    const had = known.get(k);
    if (!had || artistPlays[lib.artists.findIndex((x) => x.name === had)] < artistPlays[i]) known.set(k, a.name);
  });

  const out: ArtistInSong[] = [];
  lib.tracks.forEach((t, ti) => {
    if (!trackPlays[ti]) return;
    const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(plainLetters(t.name));
    if (!m) return;
    const artist = lib.artists[t.artist].name;
    const own = artistKey(artist);
    /**
     * The artist a part names (the whole part, or the longest start of it: "Lil X x Drake" → Lil X), in
     * your library's spelling, with any features after it as written ("D Savage & PlaqueBoyMax" → "D. Savage & PlaqueBoyMax").
     */
    const artistIn = (part: string): string | null => {
      const p = part.trim();
      const cuts = [p.length, ...[...p.matchAll(WITH)].map((w) => w.index).reverse()];
      for (const c of cuts) {
        const k = artistKey(p.slice(0, c));
        if (k !== own && (k.length < 2 || !known.has(k))) continue;
        return (k === own ? artist : known.get(k)!) + p.slice(c);
      }
      return null;
    };

    let guess: ArtistInSong['guess'] | null = null;
    const first = m[1].trim();
    const firstArtist = artistIn(first);
    if (firstArtist) {
      // "Artist - Song (Official Video)"
      const tagged = TAG.exec(m[2]);
      guess = { artist: firstArtist, song: unquote(tagged ? m[2].slice(0, tagged.index) : m[2]), tag: tagged ? tagged[1] : '' };
    } else {
      // "Song - Artist (Shortened)": the artist without what's bracketed after it; a version note stays with the song
      const tagged = TAG.exec(m[2]);
      const rest = tagged ? m[2].slice(0, tagged.index) : m[2];
      const bracket = BRACKET.exec(rest);
      const who = (bracket ? rest.slice(0, bracket.index) : rest).trim();
      const secondArtist = who && !VERSION.test(who) ? artistIn(who) : null;
      if (secondArtist) guess = { artist: secondArtist, song: unquote(first) + (bracket ? ` ${bracket[0].trim()}` : ''), tag: tagged ? tagged[1] : '' };
    }
    if (!guess?.song) return;
    const i = lastAt[ti];
    const o = lib.orig?.get(i);
    out.push({ artist, song: t.name, plays: trackPlays[ti], last: lib.ts[i], lastfm: { artist: o?.ar ?? artist, song: o?.tr ?? t.name }, guess });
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
