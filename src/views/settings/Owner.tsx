import { useEffect, useState } from 'react';
import { fmtNum } from '../../render/primitives';
import { type AdminStats, fetchAdminStats, mergeRenamedAccount } from '../../lib/cloud';
import { Group, ago } from './parts';
import { Changelog } from './Changelog';

/* Settings → Owner (owner accounts only): who uses Encore, renamed accounts, version notes. */

/**
 * Someone changed their Last.fm username. Encore recognises that by itself when they sign in under
 * the new name; this is for the times it couldn't (the rename came before Encore kept the details it
 * checks, or Last.fm was down then).
 */
export function MergeRenamed({ onDone }: { onDone: () => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = async () => {
    const a = from.trim();
    const b = to.trim();
    if (!confirm(`Join “${a}” onto “${b}”? Their synced data, signed-in devices and stats move to ${b}. Only do this if it's the same Last.fm account, renamed.`)) return;
    setBusy(true);
    setNote(null);
    try {
      await mergeRenamedAccount(a, b);
      setNote({ text: `Done: ${a} is now part of ${b}.` });
      setFrom('');
      setTo('');
      onDone();
    } catch (e) {
      setNote({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group
      title="Renamed accounts"
      desc="When someone changes their Last.fm username and signs in under the new name, Encore moves their account over by itself. If it didn't (they renamed before this existed), join the old name onto the new one here: their synced wrappeds, signed-in devices and these stats move over."
    >
      <div className="row gap wrap">
        <input className="text-input" placeholder="Old name" value={from} onChange={(e) => setFrom(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <span className="muted">→</span>
        <input className="text-input" placeholder="New name" value={to} onChange={(e) => setTo(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button className="btn" disabled={busy || !from.trim() || !to.trim()} onClick={() => void run()}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </div>
      {note && <p className={`small ${note.bad ? 'error' : 'muted'}`}>{note.text}</p>}
    </Group>
  );
}

export function OwnerTab() {
  const [data, setData] = useState<AdminStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fetchAdminStats()
      .then((d) => live && setData(d))
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [n]);
  const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} KB` : `${b} B`);
  const when = (t: number | null) => (t ? ago(t) : '—');
  const total = data?.accounts.reduce((s, a) => s + a.bytes, 0) ?? 0;
  return (
    <>
      <Group
        title="Signed-in accounts"
        desc="Everyone who signed in with Last.fm to sync. Size is what they store on the server (encrypted for private accounts). Only usernames and these numbers are visible here."
        right={
          <button className="btn" onClick={() => setN(n + 1)}>
            Refresh
          </button>
        }
      >
        {err && <p className="error small">{err}</p>}
        {!data && !err && <p className="muted small">Loading…</p>}
        {data && (
          <>
            <div className="data-stats">
              <div>
                <b>{fmtNum(data.accounts.length)}</b>
                <span>accounts</span>
              </div>
              <div>
                <b>{fmtNum(data.accounts.filter((a) => a.last_seen && data.now - a.last_seen < 7 * 86400_000).length)}</b>
                <span>active this week</span>
              </div>
              <div>
                <b>{size(total)}</b>
                <span>stored in total</span>
              </div>
              <div>
                <b>{fmtNum(data.visitors.length)}</b>
                <span>profiles looked up</span>
              </div>
            </div>
            <div className="owner-table-wrap">
              <table className="owner-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Last used</th>
                    <th>Stored</th>
                    <th>Wrappeds</th>
                    <th>Pictures</th>
                    <th>Devices</th>
                    <th>Private</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.map((a) => (
                    <tr key={a.account}>
                      <td>
                        <a href={`https://www.last.fm/user/${encodeURIComponent(a.account)}`} target="_blank" rel="noreferrer">
                          {a.account}
                        </a>
                        {!!a.was?.length && <div className="muted small">was {a.was.join(', ')}</div>}
                      </td>
                      <td>{when(a.last_seen)}</td>
                      <td>{size(a.bytes)}</td>
                      <td>{fmtNum(a.wrappeds)}</td>
                      <td>{fmtNum(a.pictures)}</td>
                      <td>{fmtNum(a.devices)}</td>
                      <td>{a.private ? 'yes' : 'not yet'}</td>
                      <td>{when(a.joined)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Group>
      {data && <MergeRenamed onDone={() => setN(n + 1)} />}
      {data && (
        <Group title="Looked up without signing in" desc="Last.fm usernames whose history was downloaded through Encore without signing in (someone may look up a friend). Name and when only.">
          {!data.visitors.length ? (
            <p className="muted small">Nobody yet.</p>
          ) : (
            <div className="owner-table-wrap">
              <table className="owner-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Last seen</th>
                    <th>First seen</th>
                    <th>Visits</th>
                  </tr>
                </thead>
                <tbody>
                  {data.visitors.map((v) => (
                    <tr key={v.name}>
                      <td>{v.name}</td>
                      <td>{when(v.last_seen)}</td>
                      <td>{when(v.first_seen)}</td>
                      <td>{fmtNum(v.visits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Group>
      )}
      <Changelog owner />
    </>
  );
}
