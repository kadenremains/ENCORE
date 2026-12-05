import { useMemo } from 'react';
import { useApp } from '../store';
import { fmtNum } from '../render/primitives';
import { routePath } from '../router';
import { mismatchesFor, openMismatches } from '../lib/mismatches';
import type { EntityKind } from '../lib/types';

/* The small bits of Clean up the stats pages show (kept apart from Clean up itself, which only loads with Settings). */

const plural = (n: number, one: string, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;

/** Open mismatches (not marked as fine), or null while they're still being found. */
export function useOpenMismatches() {
  const all = useApp((s) => s.mismatches);
  const fine = useApp((s) => s.albumPrefs.fine);
  return useMemo(() => (all ? openMismatches(all, fine ?? []) : null), [all, fine]);
}

/** Bottom of the Artists / Albums / Songs pages: how many mismatches there are, and where to review them. */
export function MismatchLink({ kind }: { kind: EntityKind }) {
  const open = useOpenMismatches();
  if (!open?.length) return null;
  const relevant = open.filter((m) => (kind === 'artist' ? m.kind === 'artist-names' : kind === 'album' ? m.kind === 'album-names' || m.kind === 'song-albums' : m.kind === 'song-names' || m.kind === 'song-albums'));
  if (!relevant.length) return null;
  const text =
    kind === 'artist'
      ? `${plural(relevant.length, 'artist')} scrobbled under more than one name.`
      : kind === 'album'
        ? `${plural(relevant.length, 'album or song', 'albums and songs')} scrobbled under more than one album name.`
        : `${plural(relevant.length, 'song')} scrobbled under more than one name or album.`;
  return (
    <p className="singles-link muted small">
      {text} <a href={routePath({ name: 'settings', tab: 'cleanup' })}>Review in Clean up →</a>
    </p>
  );
}

/** On a song, album or artist page: this one is split across names. */
export function MismatchNote({ kind, name, artist }: { kind: EntityKind; name: string; artist: string }) {
  const open = useOpenMismatches();
  if (!open?.length) return null;
  const mine = mismatchesFor(open, kind, name, artist);
  if (!mine.length) return null;
  let text: string;
  const songAlbums = mine.find((m) => m.kind === 'song-albums');
  const names = mine.find((m) => (kind === 'artist' ? m.kind === 'artist-names' : m.kind !== 'song-albums'));
  if (kind === 'track' && songAlbums && !names) text = `Scrobbled under ${plural(songAlbums.variants.length, 'album')}: ${songAlbums.variants.map((v) => v.name || 'no album').join(', ')}.`;
  else if (kind === 'track' && names) text = `Also scrobbled as ${names.variants.filter((v) => v.key !== name.toLowerCase()).map((v) => `“${v.name}”`).join(', ')}${songAlbums ? `, and under ${plural(songAlbums.variants.length, 'album')}` : ''}.`;
  else if (kind === 'album' && names) text = `Also scrobbled as ${names.variants.filter((v) => v.key !== name.toLowerCase()).map((v) => `“${v.name}”`).join(', ')}.`;
  else if (kind === 'album') text = `${plural(mine.length, 'song')} from this album ${mine.length === 1 ? 'was' : 'were'} also scrobbled under another album or none.`;
  else if (names) text = `Also scrobbled as ${names.variants.filter((v) => v.key !== name.toLowerCase()).map((v) => `“${v.name}”`).join(', ')}.`;
  else text = `${plural(mine.length, 'song or album', 'songs and albums')} by ${artist} ${mine.length === 1 ? 'is' : 'are'} scrobbled under more than one name.`;
  return (
    <p className="single-note muted small">
      {text} <a href={routePath({ name: 'settings', tab: 'cleanup', q: kind === 'artist' ? artist : name })}>Review in Clean up →</a>
    </p>
  );
}
