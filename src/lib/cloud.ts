/**
 * Sync: wrappeds, custom pictures and settings, end-to-end encrypted, between an account's
 * devices through Encore's server. The pieces live in ./sync/:
 *  - state: what's saved in this browser, the status the app shows, signing out
 *  - auth: "Sign in with Last.fm" (including the iPhone home-screen app's hand-off)
 *  - keys: the account's data key, and who the account is
 *  - sync: the sync loop (gather changes, upload, download, retry)
 *  - apply: putting downloaded changes in place (newer wins)
 *  - pictures: pictures travel once per account, separately from what uses them
 *  - api: requests to the server
 * This file starts it all up, and is what the rest of the app imports.
 */
import { API_URL } from '../config';
import { setChangeListener } from './changes';
import { K, LS, SYNC_VERSION, loadAuth, session, useCloud, type Hooks } from './sync/state';
import { afterInit, checkHealth, pollPending, startSyncing } from './sync/auth';
import { flushPendingSync, scheduleSync, syncNow } from './sync/sync';

export { useCloud, cloudEnabled, isRejected, signOut, setOnSignedIn, setOnSignedOut, type CloudState, type Privacy } from './sync/state';
export { checkHealth, isHomeScreenApp, installLastfmLinksInSafari, startSignIn, signInHereInstead, pollPending, cancelSignIn, consumeAuthRedirect, handoffNeedsConfirm, confirmHandoff, continueSignInHere, deleteAccountData } from './sync/auth';
export { formerNames, fetchAdminStats, mergeRenamedAccount, fetchOwnerNotes, type AdminStats } from './sync/keys';
export { scheduleSync, syncNow, lastPushedAt, forceFullSync } from './sync/sync';

/* ---------------- lifecycle ---------------- */

/** Storage says we're signed in with a different session than this page is using. */
function signedInElsewhere() {
  const saved = loadAuth().token;
  return !!saved && saved !== useCloud.getState().token;
}

/** That other window has finished unlocking private sync (its key is saved for this account). */
function keySavedElsewhere() {
  try {
    return JSON.parse(LS.get(K.key) || 'null')?.user?.toLowerCase() === loadAuth().user?.toLowerCase();
  } catch {
    return false;
  }
}

let started = false;

export function initCloud(h: Hooks) {
  session.hooks = h;
  if (started || !API_URL) return;
  started = true;
  if (useCloud.getState().token && LS.get(K.version) !== SYNC_VERSION) {
    LS.set(K.pushedAt, null);
    LS.set(K.cursor, null);
    LS.set(K.version, SYNC_VERSION);
  }
  setChangeListener(() => {
    session.changeSeq++;
    if (useCloud.getState().token) useCloud.setState({ dirty: true });
    // a change saved while the app is being hidden goes up right away (timers may not run later)
    scheduleSync(document.visibilityState === 'hidden' ? 0 : 1200);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(300);
    // leaving the app: upload pending edits right away instead of waiting for the timer
    else flushPendingSync();
  });
  window.addEventListener('pagehide', flushPendingSync);
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, 60_000);
  // finish a sign-in that was approved while we were away (e.g. in Safari)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (signedInElsewhere() && keySavedElsewhere()) return location.reload();
    if (LS.get(K.pending)) void pollPending();
  });
  // another window sharing this app's storage signed in (once it has finished setting up) or out
  window.addEventListener('storage', (e) => {
    if (e.key === K.key && e.newValue && signedInElsewhere()) location.reload();
    else if (e.key === K.auth && !e.newValue && useCloud.getState().token) location.reload();
  });
  if (LS.get(K.pending)) void pollPending();
  void checkHealth();
  const queued = afterInit.splice(0);
  if (queued.length) queued.forEach((f) => f());
  else {
    const { token, user } = useCloud.getState();
    if (token && user) void startSyncing(token, user);
  }
}
