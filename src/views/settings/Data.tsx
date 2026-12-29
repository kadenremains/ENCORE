import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../store';
import { Toggle } from '../../ui/controls';
import { fmtNum } from '../../render/primitives';
import { clearLookupCache } from '../../lib/images';
import { db } from '../../lib/db';
import { makeBackup, restoreBackup } from '../../lib/backup';
import { deliverFiles } from '../../lib/share';
import { type StorageUse, measureStorage } from '../../lib/storageUsage';
import { ActionButton, Group, Row, storedCount } from './parts';
import { SpotifyGroup } from './Spotify';

/* Settings → Data: what this device stores, backups, starting over. */

export function DataTab() {
  const { lib, demo, user, username, checkEdits, redownloadHistory, editCheck } = useApp();
  const [counts, setCounts] = useState<{ projects: number; images: number; lookups: number; usage?: number; quota?: number } | null>(null);
  const [restoreSettings, setRestoreSettings] = useState(true);
  const [restoreMsg, setRestoreMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);
  useEffect(() => {
    let live = true;
    Promise.all([db.projects.count(), db.overrides.count(), db.imgcache.count(), navigator.storage?.estimate?.().catch(() => undefined)]).then(([projects, images, lookups, est]) => {
      if (live) setCounts({ projects, images, lookups, usage: est?.usage, quota: est?.quota });
    });
    return () => {
      live = false;
    };
  }, [lib, version]);
  const mb = (n?: number) => (n === undefined ? '—' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);

  return (
    <>
      <Group title="On this device">
        <div className="data-stats">
          <div>
            <b>{fmtNum(storedCount(lib))}</b>
            <span>scrobbles</span>
          </div>
          <div>
            <b>{fmtNum(counts?.projects ?? 0)}</b>
            <span>wrappeds</span>
          </div>
          <div>
            <b>{fmtNum(counts?.images ?? 0)}</b>
            <span>custom pictures</span>
          </div>
          <div>
            <b>{mb(counts?.usage)}</b>
            <span>storage used</span>
          </div>
        </div>
        <p className="muted small">Everything lives in this browser's storage. Your listening history is downloaded from Last.fm; wrappeds, pictures and settings are also kept on your account when sync is on.</p>
      </Group>

      <StorageBreakdown version={version} />

      <Group title="Backup" desc="A file with all your wrappeds, custom pictures and settings. Handy without sync, or before trying something risky. Your scrobbles aren't included; they can always be downloaded again.">
        <Row label="Download a backup">
          <ActionButton
            run={async () => {
              const f = await makeBackup(user?.name ?? username);
              const r = await deliverFiles([f]);
              return r === 'cancelled' ? 'Cancelled' : `Saved (${mb(f.size)})`;
            }}
          >
            Download backup
          </ActionButton>
        </Row>
        <Row label="Restore from a backup" hint="Adds anything missing or newer from the file. Nothing on this device is deleted.">
          <div className="row gap wrap">
            <button className="btn" onClick={() => fileRef.current?.click()}>
              Choose file…
            </button>
            <Toggle value={restoreSettings} onChange={setRestoreSettings} label="Settings too" />
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const r = await restoreBackup(f, { settings: restoreSettings });
                setRestoreMsg({ text: `Restored ${r.projects} wrapped${r.projects === 1 ? '' : 's'} and ${r.images} picture${r.images === 1 ? '' : 's'}${restoreSettings ? ', plus settings' : ''}.` });
                load();
              } catch (err) {
                setRestoreMsg({ text: (err as Error).message, err: true });
              }
            }}
          />
        </Row>
        {restoreMsg && <p className={`small ${restoreMsg.err ? 'error' : 'muted'}`}>{restoreMsg.text}</p>}
      </Group>

      {!demo && (
        <Group title="Listening history">
          <Row label="Check for Last.fm edits" hint={editCheck?.running ? `Checking… ${editCheck.done}/${editCheck.total} months` : 'Re-reads your whole history and applies any changes made on Last.fm.'}>
            <button className="btn" disabled={!!editCheck?.running} onClick={() => void checkEdits(true)}>
              {editCheck?.running ? 'Checking…' : 'Check now'}
            </button>
          </Row>
          <Row label="Download my history again" hint="Deletes the downloaded scrobbles and fetches them all from Last.fm again. Wrappeds and pictures aren't touched.">
            <ActionButton danger confirmText="Delete the downloaded history and download it all again? This can take a few minutes." run={async () => void (await redownloadHistory())}>
              Re-download
            </ActionButton>
          </Row>
        </Group>
      )}

      {!demo && <SpotifyGroup />}

      <Group title="Caches">
        <Row label="Looked-up pictures" hint={`${fmtNum(counts?.lookups ?? 0)} remembered. Clearing makes Encore look them up again.`}>
          <ActionButton
            run={async () => {
              await clearLookupCache();
              load();
            }}
          >
            Clear
          </ActionButton>
        </Row>
      </Group>
    </>
  );
}

/** Settings → Data & storage: where the space goes, measured from the data itself. */
export function StorageBreakdown({ version }: { version: number }) {
  const lib = useApp((s) => s.lib);
  const [u, setU] = useState<StorageUse | null>(null);
  useEffect(() => {
    let live = true;
    void measureStorage().then((r) => live && setU(r));
    return () => {
      live = false;
    };
  }, [lib, version]);
  if (!u) return null;
  const mb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
  const rows: { label: string; bytes: number; note?: string }[] = [
    { label: 'Pictures', bytes: u.pictures + u.inlinePictures, note: u.inlinePictures ? `${fmtNum(u.pictureCount)} stored once each, plus ${mb(u.inlinePictures)} still inside wrappeds (moved out shortly)` : `${fmtNum(u.pictureCount)}, each stored once however many wrappeds use it` },
    { label: 'Scrobbles', bytes: u.scrobbles, note: `${fmtNum(storedCount(lib))} plays, packed` },
    { label: 'Wrappeds & picture settings', bytes: u.wrappeds },
    { label: 'Artwork lookups', bytes: u.lookups, note: 'which picture belongs to which artist, album and song' },
    ...(u.friends ? [{ label: 'Friends (Compare)', bytes: u.friends, note: 'their top lists and any full histories you downloaded; remove them on their Compare page' }] : []),
    { label: 'Settings and Last.fm details', bytes: u.other },
  ];
  const counted = rows.reduce((n, r) => n + r.bytes, 0);
  const extra = u.browserTotal !== undefined ? Math.max(0, u.browserTotal - counted) : undefined;
  const max = Math.max(1, ...rows.map((r) => r.bytes), extra ?? 0);
  return (
    <Group
      title="Where the space goes"
      right={u.browserTotal !== undefined ? <span className="muted small">{mb(u.browserTotal)} in total</span> : undefined}
      desc="Measured from what Encore keeps. The browser's total also includes its own bookkeeping, and space from deleted data that it hasn't handed back yet; that shrinks over time on its own."
    >
      <ul className="space-list">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="space-row">
              <span>{r.label}</span>
              <b>{mb(r.bytes)}</b>
            </div>
            <span className="space-bar" style={{ width: `${(r.bytes / max) * 100}%` }} />
            {r.note && <span className="muted small">{r.note}</span>}
          </li>
        ))}
        {extra !== undefined && (
          <li>
            <div className="space-row">
              <span className="muted">Browser bookkeeping & space not yet handed back</span>
              <b className="muted">{mb(extra)}</b>
            </div>
            <span className="space-bar faint" style={{ width: `${(extra / max) * 100}%` }} />
          </li>
        )}
      </ul>
    </Group>
  );
}
