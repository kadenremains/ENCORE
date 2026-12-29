import { formatDate } from '../../lib/fmt';
import { useEffect, useState } from 'react';
import { useApp } from '../../store';
import { routePath } from '../../router';
import { Segmented, Slider, Toggle } from '../../ui/controls';
import { fmtNum } from '../../render/primitives';
import { dayToDate } from '../../lib/library';
import { type CompareMode, GAP_OPTIONS } from '../../lib/range';
import { useRangeStats } from '../stats/useRangeStats';
import { type Prefs, setPrefs, usePrefs } from '../../lib/prefs';
import { STEP_OPTIONS, loadMilestonePrefs, saveMilestonePrefs } from '../../lib/milestonePrefs';
import { importSummary } from '../../lib/imports';
import { Group, Row } from './parts';

/* Settings → Stats. */

export function StatsTab() {
  const { exploreRange, setExploreRange, compare, setCompare, demo, editCheck, checkEdits } = useApp();
  const { stats, label } = useRangeStats();
  const prefs = usePrefs();
  const [ms, setMs] = useState(loadMilestonePrefs);
  const gaps = stats.gaps();
  const gapDays = gaps.reduce((n, g) => n + g.end - g.start + 1, 0);
  const fmtGap = (d: number) => formatDate(dayToDate(d), { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <>
      <Group title="Breaks" desc="Long stretches with no scrobbles (a phone without scrobbling, a month away) drag down per-day averages and leave empty gaps in charts. Skipping them leaves them out of day counts, averages and timelines everywhere.">
        <Row label="Skip breaks" hint="Applies to every stats page.">
          <select
            className="select"
            value={exploreRange.gapDays ?? 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              const next = { ...exploreRange };
              if (n) next.gapDays = n;
              else delete next.gapDays;
              setExploreRange(next);
            }}
          >
            {GAP_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
        {exploreRange.gapDays ? (
          gaps.length ? (
            <ul className="gap-list">
              <li className="muted small">
                In {label}: skipping {gaps.length} break{gaps.length > 1 ? 's' : ''}, {fmtNum(gapDays)} days
              </li>
              {gaps.slice(0, 8).map((g) => (
                <li key={g.start} className="small">
                  {fmtGap(g.start)} – {fmtGap(g.end)} <span className="muted">· {g.end - g.start + 1} days</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No breaks that long in {label}.</p>
          )
        ) : null}
      </Group>

      <BatchesGroup />
      <ImportedGroup />

      <Group title="Numbers">
        <Row label="Compare with" hint="The ▲▼ changes next to numbers and chart movement.">
          <select className="select" value={compare} onChange={(e) => setCompare(e.target.value as CompareMode)}>
            <option value="previous">The previous period</option>
            <option value="lastYear">The same time last year</option>
            <option value="none">Nothing (hide changes)</option>
          </select>
        </Row>
        <Row label="Clock" hint="Hours in charts and highlights.">
          <Segmented
            value={prefs.hour12 ? '12' : '24'}
            onChange={(v) => setPrefs({ hour12: v === '12' })}
            options={[
              { value: '12', label: '3p' },
              { value: '24', label: '15:00' },
            ]}
          />
        </Row>
        <Row label="Minutes per scrobble" hint="For “minutes listened” estimates: scrobbles × this. New wrappeds start with it too.">
          <Slider value={prefs.minutesPerScrobble} min={1} max={10} step={0.1} onChange={(v) => setPrefs({ minutesPerScrobble: v })} suffix="min" />
        </Row>
      </Group>

      <Group title="Pages">
        <Row label="Open the app on">
          <select className="select" value={prefs.startPage} onChange={(e) => setPrefs({ startPage: e.target.value as Prefs['startPage'] })}>
            <option value="overview">Overview</option>
            <option value="artists">Artists</option>
            <option value="albums">Albums</option>
            <option value="songs">Songs</option>
            <option value="listening">History</option>
            <option value="records">Records</option>
            <option value="create">Create</option>
          </select>
        </Row>
        <Row label="Chart length" hint="Rows on Artists, Albums and Songs before “Show more”.">
          <select className="select" value={prefs.listLength} onChange={(e) => setPrefs({ listLength: Number(e.target.value) })}>
            {[50, 100, 200, 500, 1000].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
      </Group>

      <Group title="Milestones" right={<a className="small" href={routePath({ name: 'records' })}>See them in Records →</a>}>
        <Row label="Count a milestone every">
          <div className="row gap">
            <select
              className="select"
              value={ms.step}
              onChange={(e) => {
                const next = { ...ms, step: e.target.value };
                setMs(next);
                saveMilestonePrefs(next);
              }}
            >
              {STEP_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {ms.step === 'custom' && (
              <input
                className="text-input num-input"
                type="number"
                min={1}
                value={ms.custom}
                onChange={(e) => {
                  const next = { ...ms, custom: Math.max(1, Number(e.target.value) || 1) };
                  setMs(next);
                  saveMilestonePrefs(next);
                }}
              />
            )}
          </div>
        </Row>
      </Group>

      {!demo && (
        <Group title="Last.fm edits" desc="Scrobbles you fix or delete on Last.fm (Pro) are picked up here too.">
          <Row label="Check automatically" hint="The last two weeks on every sync, plus a couple of older months each time, so your whole history is covered every few days.">
            <Toggle value={prefs.autoEditCheck} onChange={(v) => setPrefs({ autoEditCheck: v })} label="" />
          </Row>
          <Row
            label="Check my whole history now"
            hint={editCheck?.manual ? (editCheck.running ? `Checking… ${editCheck.done}/${editCheck.total} months` : editCheck.changed ? `Edits applied in ${editCheck.changed} month${editCheck.changed > 1 ? 's' : ''}` : 'No edits found, all up to date') : 'A month at a time, newest first. Takes a minute or two.'}
          >
            <button className="btn" disabled={!!editCheck?.running} onClick={() => void checkEdits(true)}>
              {editCheck?.running ? 'Checking…' : 'Check now'}
            </button>
          </Row>
        </Group>
      )}
    </>
  );
}

/** Settings → Stats: runs of scrobbles seconds apart (skipped songs, imports), left out or not. */
export function BatchesGroup() {
  const lib = useApp((s) => s.lib);
  const reloadLibrary = useApp((s) => s.reloadLibrary);
  const skip = usePrefs((p) => p.skipBatches);
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(8);
  const b = lib?.batches;
  const fmtWhen = (t: number) => formatDate(new Date(t * 1000), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: usePrefs.getState().hour12 });
  return (
    <Group
      title="Batch-scrobbled plays"
      desc="Scrobbles that land seconds apart aren't listens: songs skipped through that still got scrobbled, or a whole playlist sent at once by an import or scrobbling tool. They leave plays of songs, and versions of albums, you never actually heard. Last.fm keeps counting them either way."
    >
      <Row label="Leave them out of stats" hint={b?.total ? `${fmtNum(b.total)} plays in ${fmtNum(b.runs.length)} ${b.runs.length === 1 ? 'batch' : 'batches'} (4 or more in a row, each within 35 seconds of the last).` : 'None found in your history.'}>
        <Toggle
          value={skip}
          onChange={(v) => {
            setPrefs({ skipBatches: v });
            void reloadLibrary();
          }}
          label=""
        />
      </Row>
      {!!b?.runs.length && (
        <ul className="batch-list">
          {[...b.runs]
            .reverse()
            .slice(0, limit)
            .map((r, i) => (
              <li key={r.from}>
                <button className="batch-head" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                  <span>{fmtWhen(r.from)}</span>
                  <span className="muted small">
                    {fmtNum(r.plays.length)} plays · {r.gap <= 1 ? 'at once' : `${r.gap} s apart`} {open === i ? '▴' : '▾'}
                  </span>
                </button>
                {open === i && (
                  <ol className="batch-plays small">
                    {r.plays.map((p, k) => (
                      <li key={k}>
                        {p.tr} <span className="muted">· {p.ar}{p.al ? ` · ${p.al}` : ''}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
        </ul>
      )}
      {(b?.runs.length ?? 0) > limit && (
        <button className="more" onClick={() => setLimit(limit + 20)}>
          Show more · {fmtNum(b!.runs.length - limit)} left
        </button>
      )}
    </Group>
  );
}

/** Settings → Stats: plays imported from YouTube Music history, counted or left out. Only shown when there are some. */
export function ImportedGroup() {
  const libVersion = useApp((s) => s.lib?.version);
  const reloadLibrary = useApp((s) => s.reloadLibrary);
  const on = usePrefs((p) => p.importedPlays);
  const [list, setList] = useState<{ name: string; label: string; plays: number }[]>([]);
  useEffect(() => {
    void importSummary().then((all) => setList(all.filter((i) => i.name === 'ytm'))); // (Spotify has its own place, in Data)
  }, [libVersion]);
  if (!list.length) return null;
  const total = list.reduce((s, i) => s + i.plays, 0);
  return (
    <Group
      title="Imported plays"
      desc="Plays from your YouTube Music history, from before you scrobbled or while scrobbling was off. Last.fm never sees them; Encore counts them like scrobbles (marked YouTube Music in History). They sync to your devices with your account."
    >
      <Row label="Count them in stats" hint={`${list.map((i) => `${fmtNum(i.plays)} plays from ${i.label}`).join(', ')}.${on ? '' : ' Left out right now: your numbers are Last.fm only.'}`}>
        <Toggle
          value={on}
          onChange={(v) => {
            setPrefs({ importedPlays: v });
            void reloadLibrary();
          }}
          label=""
        />
      </Row>
      <p className="muted small">{fmtNum(total)} imported plays on this device.</p>
    </Group>
  );
}
