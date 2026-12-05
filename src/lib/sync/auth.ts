import { API_URL } from '../../config';
import { fetchWithin } from '../net';
import { api } from './api';
import { checkOwner, loadLocalKey, setupKey } from './keys';
import { syncNow } from './sync';
import { K, LS, SYNC_VERSION, callbacks, loadAuth, session, signOut, useCloud } from './state';

/* ---------------- health / sign-in ---------------- */

export async function checkHealth() {
  if (!API_URL) return null;
  try {
    const r = await fetchWithin(`${API_URL}/health`, {}, 15_000);
    const d = (await r.json()) as { lastfm?: boolean; signIn?: boolean };
    const available = { lastfm: !!d.lastfm, signIn: !!d.signIn };
    useCloud.setState({ available });
    return available;
  } catch {
    useCloud.setState({ available: { lastfm: false, signIn: false } });
    return null;
  }
}

const PENDING = K.pending;

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Running as an app added to the home screen. */
export function isHomeScreenApp() {
  return isStandalone();
}

export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

/**
 * In the iPhone home-screen app, links open in the app's own little browser, where you aren't
 * logged in to Last.fm and Last.fm's login fails. Send Last.fm links to Safari instead (where
 * you're usually logged in, so editing scrobbles works). If Safari doesn't take it (older iOS),
 * the link opens the usual way.
 */
export function installLastfmLinksInSafari() {
  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || !isIOS() || !isStandalone()) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      let url: URL;
      try {
        url = new URL(a.href);
      } catch {
        return;
      }
      if (url.protocol !== 'https:' || !/^(www\.)?last\.fm$/.test(url.hostname)) return;
      e.preventDefault();
      let left = false;
      const onHide = () => {
        if (document.visibilityState === 'hidden') left = true;
      };
      document.addEventListener('visibilitychange', onHide);
      location.href = `x-safari-${url.href}`;
      setTimeout(() => {
        document.removeEventListener('visibilitychange', onHide);
        if (!left && document.visibilityState === 'visible') window.open(url.href, '_blank', 'noreferrer');
      }, 1200);
    },
    true,
  );
}

/**
 * Start "Sign in with Last.fm". The app also registers a random pickup id and polls for the
 * session, so it gets signed in even if Last.fm's approval happens in a different browser view
 * (iOS opens links from home-screen apps in a separate view).
 */
export function startSignIn() {
  if (!API_URL) return;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const back = location.origin + location.pathname;
  const url = `${API_URL}/auth/start?redirect=${encodeURIComponent(back)}&pending=${id}`;
  LS.set(PENDING, JSON.stringify({ id, at: Date.now(), url }));
  // remembers which tab started it: only that tab may clear the "waiting" marker on its way back
  try {
    sessionStorage.setItem('sw.signinHere', id);
  } catch {
    /* ignore */
  }
  useCloud.setState({ waiting: true });
  // Register the pickup id (and so this connection) first: the server only hands the sign-in back
  // by itself when the approval comes from the same connection. Plain text = no pre-flight, and
  // keepalive lets it finish even as this page leaves for Last.fm.
  void fetch(`${API_URL}/auth/begin`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ id }) }).catch(() => {});
  if (isStandalone()) {
    // iPhone home-screen apps open links in a little browser of their own, where Last.fm's login
    // form fails. Open the page in Safari itself instead (where you're usually logged in to
    // Last.fm); approving there signs this app in when you come back. Elsewhere: a normal pop-up.
    if (isIOS()) location.href = `x-safari-${url}`;
    else window.open(url, '_blank');
    void pollPending();
  } else location.href = url;
}

/** The sign-in link that's waiting to be approved, if any. */
function pendingUrl(): string | null {
  try {
    return (JSON.parse(LS.get(PENDING) || 'null') as { url?: string } | null)?.url ?? null;
  } catch {
    return null;
  }
}

/** Fallback when Safari didn't open (older iPhones): continue in the app's own little browser. */
export function signInHereInstead() {
  const url = pendingUrl();
  if (url) window.open(url, '_blank');
}

let pollTimer: ReturnType<typeof setTimeout> | undefined;

/** Check whether a sign-in we started has been approved (anywhere). */
export async function pollPending(): Promise<boolean> {
  clearTimeout(pollTimer);
  let p: { id: string; at: number } | null = null;
  try {
    p = JSON.parse(LS.get(PENDING) || 'null');
  } catch {
    p = null;
  }
  if (!p || Date.now() - p.at > 15 * 60_000 || !API_URL) {
    LS.set(PENDING, null);
    useCloud.setState({ waiting: false });
    return false;
  }
  try {
    const r = await fetchWithin(`${API_URL}/auth/poll?id=${p.id}`, {}, 15_000);
    const d = (await r.json()) as { token?: string; user?: string };
    if (d.token && d.user) {
      LS.set(PENDING, null);
      adoptSession(d.token, d.user);
      callbacks.onSignedIn?.(d.user);
      return true;
    }
  } catch {
    /* offline: try again shortly */
  }
  useCloud.setState({ waiting: true });
  pollTimer = setTimeout(() => void pollPending(), 2500);
  return false;
}

export function cancelSignIn() {
  clearTimeout(pollTimer);
  LS.set(PENDING, null);
  useCloud.setState({ waiting: false });
}

/** Work that has to wait until the app has wired up its sync hooks (run by initCloud). */
export const afterInit: (() => void)[] = [];

function adoptSession(token: string, user: string) {
  const prev = loadAuth();
  LS.set(K.auth, JSON.stringify({ token, user, at: Date.now() }));
  LS.set(K.version, SYNC_VERSION);
  if (!prev.user || prev.user.toLowerCase() !== user.toLowerCase()) {
    // a different account: start from scratch
    session.dataKey = null;
    LS.set(K.cursor, null);
    LS.set(K.pushedAt, null);
  }
  useCloud.setState({ token, user, error: null, waiting: false });
  const run = () => startSyncing(token, user);
  if (session.hooks) void run();
  else afterInit.push(() => void run());
}

/** Signed in: use this device's key right away if it has one, and check it with the server. */
export async function startSyncing(token: string, user: string) {
  const local = session.dataKey ?? (await loadLocalKey(user));
  if (local) {
    session.dataKey = local;
    useCloud.setState({ privacy: 'ready' });
    void syncNow();
  }
  await setupKey(token, user);
  void checkOwner();
  if (session.dataKey) void syncNow();
}

/** If we just came back from "Sign in with Last.fm", store the session. */
export function consumeAuthRedirect(): { user?: string; error?: string; handoff?: boolean } | null {
  const h = location.hash;
  if (!h.startsWith('#auth=') && !h.startsWith('#auth_error=')) return null;
  const params = new URLSearchParams(h.slice(1));
  // the address (with the sign-in token in it) is replaced before anything else happens
  history.replaceState(null, '', location.pathname + location.search + '#/');
  const err = params.get('auth_error');
  if (err) return { error: err };
  const token = params.get('auth');
  const user = params.get('user');
  if (!token || !/^[0-9a-f]{64}$/.test(token) || !user) return { error: 'bad_response' };
  // Same tab that started it: done waiting. A different window (e.g. the sign-in view an iPhone
  // home-screen app opens, which can share its storage): leave the marker so the app collects
  // its own sign-in when you switch back.
  let startedHere = false;
  try {
    startedHere = !!sessionStorage.getItem('sw.signinHere');
    sessionStorage.removeItem('sw.signinHere');
  } catch {
    /* ignore */
  }
  // Sign-in started somewhere else (the iPhone home-screen app, which collects it by itself) and
  // finished here: say "go back" instead of opening a second Encore. If the server held the pickup
  // (the approval came from a different connection), this page asks before releasing it.
  const confirm = params.get('confirm');
  const needsConfirm = !!confirm && /^[0-9a-f]{32}$/.test(confirm);
  if (!startedHere && (needsConfirm || (isIOS() && !isStandalone()))) {
    handoff = { token, user, confirm: needsConfirm ? confirm : null };
    return { user, handoff: true };
  }
  if (startedHere) LS.set(PENDING, null);
  adoptSession(token, user);
  return { user };
}

let handoff: { token: string; user: string; confirm: string | null } | null = null;

/** The "go back to the app" page has to ask before the app gets signed in. */
export const handoffNeedsConfirm = () => !!handoff?.confirm;

/** "Yes, that was me": release the sign-in to the app that's waiting for it. */
export async function confirmHandoff(): Promise<void> {
  if (!handoff?.confirm || !API_URL) return;
  const r = await fetchWithin(`${API_URL}/auth/confirm`, { method: 'POST', headers: { Authorization: `Bearer ${handoff.token}`, 'Content-Type': 'text/plain' }, body: JSON.stringify({ id: handoff.confirm }) });
  if (!r.ok) throw new Error(r.status === 410 ? 'This sign-in expired. Start it again from the app.' : 'Couldn’t reach Encore. Try again.');
  handoff.confirm = null;
}

/** On the "go back to the app" page: use Encore here in this browser instead. */
export function continueSignInHere() {
  if (!handoff) return;
  try {
    sessionStorage.setItem('sw.signinHere', '1');
  } catch {
    /* ignore */
  }
  location.replace(`${location.pathname}${location.search}#auth=${handoff.token}&user=${encodeURIComponent(handoff.user)}`);
  location.reload();
}

/** Delete everything the server holds for this account, then sign out here. Local data stays. */
export async function deleteAccountData() {
  const { token } = useCloud.getState();
  if (!token) return;
  await api(token, '/account/delete', {});
  await signOut('Your synced data was deleted from Encore’s server. Sign in again any time to start syncing fresh.');
}
