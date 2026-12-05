import { useEffect, useState } from 'react';
import { APP_VERSION, CHANGELOG } from '../../lib/changelog';
import { fetchOwnerNotes } from '../../lib/cloud';
import { Group } from './parts';

/* What's new: the version notes. */

/** Version history: app changes for everyone; owners also see the behind-the-scenes notes (loaded from the server). */
export function Changelog({ owner = false }: { owner?: boolean }) {
  const [all, setAll] = useState(false);
  const [extra, setExtra] = useState<{ version: string; text: string }[]>([]);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    fetchOwnerNotes()
      .then((n) => live && setExtra(n))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [owner]);
  const releases = CHANGELOG.map((r) => ({
    ...r,
    notes: [...r.notes.map((n) => ({ text: n.text, owner: false })), ...extra.filter((e) => e.version === r.version).map((e) => ({ text: e.text, owner: true }))],
  }));
  const shown = all ? releases : releases.slice(0, 4);
  const date = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <Group title={owner ? 'Version history (everything)' : 'Version history'} right={<span className="muted small">You’re on {APP_VERSION}</span>}>
      <ol className="changelog">
        {shown.map((r) => (
          <li key={r.version}>
            <div className="changelog-head">
              <span className="changelog-version">{r.version}</span>
              <span>
                <b>{r.title}</b>
                <span className="muted small">{date(r.date)}</span>
              </span>
            </div>
            <ul>
              {r.notes.map((n, i) => (
                <li key={i} className={n.owner ? 'owner-note' : ''}>
                  {n.owner && <span className="changelog-tag">server</span>}
                  {n.text}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {releases.length > shown.length && (
        <button className="more" onClick={() => setAll(true)}>
          Show all {releases.length} versions
        </button>
      )}
    </Group>
  );
}
