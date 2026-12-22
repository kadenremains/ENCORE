import { useSyncExternalStore } from 'react';
import type { EntityKind } from './lib/types';

/**
 * Tiny hash router. Hash routing works on GitHub Pages with no server config,
 * and gives real back/forward (and iOS swipe-back) between pages.
 */
export type Route =
  | { name: 'overview' }
  | { name: 'top'; kind: EntityKind }
  | { name: 'entity'; kind: EntityKind; artist: string; title: string }
  | { name: 'artistSettings'; artist: string }
  | { name: 'songSettings'; artist: string; title: string }
  | { name: 'albumSettings'; artist: string; title: string }
  | { name: 'tiers'; id: string }
  | { name: 'history'; view: 'scrobbles' | 'patterns' }
  | { name: 'records' }
  | { name: 'compare'; friend: string }
  | { name: 'friends' }
  | { name: 'friend'; who: string }
  | { name: 'friendEntity'; who: string; kind: EntityKind; artist: string; title: string }
  | { name: 'create' }
  | { name: 'edit'; id: string }
  | { name: 'settings'; tab: SettingsTab; q?: string };

export const SETTINGS_TABS = ['account', 'stats', 'albums', 'cleanup', 'rules', 'images', 'appearance', 'data', 'about', 'whatsnew', 'owner'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const enc = encodeURIComponent;
const dec = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [a, b, c, d, e] = parts;
  switch (a) {
    case 'artists':
      return { name: 'top', kind: 'artist' };
    case 'albums':
      return { name: 'top', kind: 'album' };
    case 'songs':
      return { name: 'top', kind: 'track' };
    case 'artist':
      if (b && c === 'settings') return { name: 'artistSettings', artist: dec(b) };
      if (b) return { name: 'entity', kind: 'artist', artist: dec(b), title: dec(b) };
      break;
    case 'album':
    case 'song':
      if (b && c && d === 'settings') return { name: a === 'song' ? 'songSettings' : 'albumSettings', artist: dec(b), title: dec(c) };
      if (b && c) return { name: 'entity', kind: a === 'album' ? 'album' : 'track', artist: dec(b), title: dec(c) };
      break;
    case 'history':
      return { name: 'history', view: b === 'patterns' ? 'patterns' : 'scrobbles' };
    case 'listening': // old link: the charts are History → Patterns now
      return { name: 'history', view: 'patterns' };
    case 'records':
      return { name: 'records' };
    case 'compare':
      return b ? { name: 'compare', friend: dec(b) } : { name: 'friends' };
    case 'friends':
      return { name: 'friends' };
    case 'friend':
      // someone's own artist / album / song pages: #/friend/<who>/artist/<a>, …/album|song/<a>/<t>
      if (b && c === 'artist' && d) return { name: 'friendEntity', who: dec(b), kind: 'artist', artist: dec(d), title: dec(d) };
      if (b && (c === 'album' || c === 'song') && d && e) return { name: 'friendEntity', who: dec(b), kind: c === 'album' ? 'album' : 'track', artist: dec(d), title: dec(e) };
      if (b) return { name: 'friend', who: dec(b) };
      return { name: 'friends' };
    case 'create':
      return { name: 'create' };
    case 'edit':
      if (b) return { name: 'edit', id: b };
      break;
    case 'tiers':
      if (b) return { name: 'tiers', id: b };
      return { name: 'create' };
    case 'images': // old link to the Images page
      return { name: 'settings', tab: 'images' };
    case 'settings':
      return { name: 'settings', tab: (SETTINGS_TABS as readonly string[]).includes(b) ? (b as SettingsTab) : 'account', ...(c ? { q: dec(c) } : {}) };
  }
  return { name: 'overview' };
}

export function routePath(r: Route): string {
  switch (r.name) {
    case 'overview':
      return '#/';
    case 'top':
      return r.kind === 'artist' ? '#/artists' : r.kind === 'album' ? '#/albums' : '#/songs';
    case 'artistSettings':
      return `#/artist/${enc(r.artist)}/settings`;
    case 'songSettings':
      return `#/song/${enc(r.artist)}/${enc(r.title)}/settings`;
    case 'albumSettings':
      return `#/album/${enc(r.artist)}/${enc(r.title)}/settings`;
    case 'entity':
      return r.kind === 'artist' ? `#/artist/${enc(r.artist)}` : `#/${r.kind === 'album' ? 'album' : 'song'}/${enc(r.artist)}/${enc(r.title)}`;
    case 'history':
      return r.view === 'patterns' ? '#/history/patterns' : '#/history';
    case 'records':
      return '#/records';
    case 'compare':
      return `#/compare/${enc(r.friend)}`;
    case 'friends':
      return '#/friends';
    case 'friend':
      return `#/friend/${enc(r.who)}`;
    case 'friendEntity':
      return `#/friend/${enc(r.who)}${routePath({ name: 'entity', kind: r.kind, artist: r.artist, title: r.title }).slice(1)}`;
    case 'create':
      return '#/create';
    case 'edit':
      return `#/edit/${r.id}`;
    case 'tiers':
      return `#/tiers/${r.id}`;
    case 'settings':
      if (r.q) return `#/settings/${r.tab}/${enc(r.q)}`;
      return r.tab === 'account' ? '#/settings' : `#/settings/${r.tab}`;
  }
}

export const entityPath = (kind: EntityKind, name: string, artist: string) => routePath({ name: 'entity', kind, artist, title: name });

export function navigate(r: Route | string) {
  const path = typeof r === 'string' ? r : routePath(r);
  if (location.hash !== path) location.hash = path;
  window.scrollTo(0, 0);
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRoute(hash);
}

/**
 * Clicking an in-app link starts the new page at the top. Back/forward keeps the browser's
 * own scroll restoration, so returning to a list puts you where you were.
 */
let linkClicked = false;
export function installScrollToTopOnLinks() {
  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href^="#/"]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank') return;
      linkClicked = a.getAttribute('href') !== location.hash;
    },
    true,
  );
  window.addEventListener('hashchange', () => {
    if (!linkClicked) return;
    linkClicked = false;
    window.scrollTo(0, 0);
    // after the new page renders too (it can be taller/shorter than the old one)
    requestAnimationFrame(() => window.scrollTo(0, 0));
  });
}
