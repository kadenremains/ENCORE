import { useState } from 'react';
import { useApp } from '../../store';
import { fmtNum } from '../../render/primitives';
import { deleteAccountData, forceFullSync, signOut, startSignIn, syncNow, useCloud } from '../../lib/cloud';
import { bigAvatar } from '../../lib/images';
import { API_URL } from '../../config';
import { SignInWaiting } from '../../ui/SignInWaiting';
import { UserAvatar } from '../../ui/UserAvatar';
import { ActionButton, Group, Row, ago, storedCount } from './parts';

/* Settings → Account & sync. */

export function AccountTab() {
  const { user, username, demo, apiKey, lib, disconnect, setApiKey } = useApp();
  const cloud = useCloud();
  const [key, setKey] = useState('');
  const [keyMsg, setKeyMsg] = useState<{ text: string; err?: boolean } | null>(null);

  if (demo)
    return (
      <Group title="Last.fm account" desc="You're looking at demo data. Connect your Last.fm to see your own stats and make wrappeds from them.">
        <button className="btn primary" onClick={() => void disconnect()}>
          Connect my Last.fm
        </button>
      </Group>
    );

  return (
    <>
      <Group title="Last.fm account">
        <div className="profile-card">
          <UserAvatar src={user?.image ? bigAvatar(user.image) : undefined} name={user?.name ?? username ?? '?'} big />
          <div>
            <div className="profile-name">{user?.name ?? username}</div>
            {user?.realname && <div className="muted small">{user.realname}</div>}
            <div className="muted small">
              {user?.registered ? `Scrobbling since ${new Date(user.registered * 1000).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : ''}
              {user?.playcount ? ` · ${fmtNum(user.playcount)} scrobbles on Last.fm` : ''}
            </div>
            <div className="muted small">{fmtNum(storedCount(lib))} downloaded to this device</div>
          </div>
        </div>
        {user?.url && (
          <a className="btn" href={user.url} target="_blank" rel="noreferrer">
            Open Last.fm profile ↗
          </a>
        )}
      </Group>

      <Group
        title="Sync across devices"
        desc={
          <>
            Signing in with Last.fm backs up your wrappeds, custom pictures and settings, and keeps your phone and computer in step. Everything is encrypted on your device before it’s uploaded, so the database holds only your username and scrambled data; the key is a server secret kept apart from it, handed only to your signed-in devices. Your scrobbles always come straight from Last.fm.
          </>
        }
        right={cloud.token ? <span className="muted small">{cloud.status === 'syncing' ? 'syncing…' : `synced ${ago(cloud.lastSync)}`}</span> : undefined}
      >
        {cloud.token && cloud.privacy === 'setup' ? (
          <p className="sync-status">
            <span className="cloud-dot busy" /> Setting up sync…
          </p>
        ) : cloud.token ? (
          <>
            <p className="sync-status">
              <span className={`cloud-dot ${cloud.status === 'error' || cloud.error || cloud.privacy === 'locked' ? 'err' : cloud.dirty ? 'dirty' : 'ok'}`} /> {cloud.privacy === 'locked' ? 'Not syncing yet · signed in as' : 'Syncing as'} <b>{cloud.user}</b>
              {cloud.error && <span className="error small"> · {cloud.error}</span>}
            </p>
            <Row label="Sync now" hint="Sync also runs by itself every minute and when you leave the app.">
              <ActionButton run={async () => void (await syncNow())}>Sync now</ActionButton>
            </Row>
            <Row label="Upload everything again" hint="Re-sends every wrapped and picture on this device. Use it if something is missing on another device.">
              <ActionButton run={async () => void (await forceFullSync())}>Upload everything</ActionButton>
            </Row>
            <Row label="Sign out" hint="Nothing is deleted: your wrappeds stay here and on your account. You’ll go back to the start screen.">
              <button className="btn" onClick={() => void signOut('Signed out. Sign in again to sync this device.')}>
                Sign out
              </button>
            </Row>
          </>
        ) : cloud.waiting ? (
          <SignInWaiting />
        ) : cloud.available?.signIn ? (
          <>
            {cloud.error && <p className="error small">{cloud.error}</p>}
            <button className="btn primary" onClick={startSignIn}>
              Sign in with Last.fm
            </button>
          </>
        ) : (
          <p className="muted small">Sync isn't available right now.</p>
        )}
      </Group>

      <Group
        title="Last.fm connection"
        desc={
          apiKey
            ? `Using your own API key (…${apiKey.slice(-4)}). Requests go straight to Last.fm.`
            : API_URL
              ? "Requests go through Encore's server, which adds its key. No key needed. You can use your own key instead, e.g. if Last.fm is rate-limiting the shared one."
              : 'An API key is needed to talk to Last.fm.'
        }
      >
        <form
          className="row gap wrap"
          onSubmit={async (e) => {
            e.preventDefault();
            setKeyMsg(null);
            try {
              await setApiKey(key);
              setKey('');
              setKeyMsg({ text: 'Saved. Your key works.' });
            } catch (err) {
              setKeyMsg({ text: (err as Error).message, err: true });
            }
          }}
        >
          <input className="text-input mono key-input" placeholder="32-character API key" value={key} onChange={(e) => setKey(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <button className="btn" disabled={!key.trim()}>
            {apiKey ? 'Replace key' : 'Use my key'}
          </button>
          {apiKey && API_URL && (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await setApiKey('');
                setKeyMsg({ text: "Back to Encore's server." });
              }}
            >
              Remove my key
            </button>
          )}
        </form>
        {keyMsg && <p className={`small ${keyMsg.err ? 'error' : 'muted'}`}>{keyMsg.text}</p>}
        <p className="muted small">
          Get one free at{' '}
          <a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer">
            last.fm/api/account/create
          </a>{' '}
          (any app name, leave the callback blank).
        </p>
      </Group>

      {cloud.token && (
        <Group title="Delete my synced data" desc="Removes everything Encore’s server holds for your account: synced wrappeds, pictures and settings, your devices and your username. What’s on this device stays, and you can sign in again any time to start fresh.">
          <ActionButton
            danger
            confirmText="Delete everything Encore’s server stores for your account? Your other devices will be signed out. This can’t be undone."
            run={async () => {
              await deleteAccountData();
              return 'Deleted';
            }}
          >
            Delete my synced data
          </ActionButton>
        </Group>
      )}

      <Group title="Disconnect" desc="Deletes the downloaded listening history from this browser and goes back to the start screen. Your wrappeds, pictures and settings stay (and stay on your account if sync is on).">
        <button className="btn danger" onClick={() => confirm('Disconnect and delete the downloaded history from this browser?') && void disconnect()}>
          Disconnect {user?.name ?? username}
        </button>
      </Group>
    </>
  );
}
