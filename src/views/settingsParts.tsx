import { useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { routePath } from '../router';
import { ALBUM_SETTINGS, ANY_ALBUM, KIND_LABEL, type Fix, type MismatchKind } from '../lib/mismatches';
import type { MergeUse, RuleUse, Tidied } from '../lib/songSettings';
import type { Rule, RuleField } from '../lib/rules';
import { fmtNum } from '../render/primitives';
import { formatDate } from '../lib/fmt';

/** What a song's and an album's settings pages share: the boxes, and the list of clean-ups. */

export const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? '' : 's'}`;
export const day = (ts: number) => formatDate(new Date(ts * 1000), { day: 'numeric', month: 'short', year: 'numeric' });
const FIELD: Record<RuleField, string> = { artist: 'artist', track: 'title', album: 'album' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Group({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel-box settings-group">
      <div className="panel-box-head">
        <h3>{title}</h3>
      </div>
      {desc && <p className="muted small settings-desc">{desc}</p>}
      {children}
    </section>
  );
}

export const Name = ({ s }: { s: string }) => (s ? <>“{s}”</> : <i>no album</i>);

function fixText(f: Fix): ReactNode {
  switch (f.k) {
    case 'artist':
      return (
        <>
          Artist <Name s={f.fn ?? f.from} /> → <b>{f.to}</b>
        </>
      );
    case 'track':
      return (
        <>
          Title <Name s={f.fn ?? f.from} /> → <b>{f.to}</b>
        </>
      );
    case 'album':
      return (
        <>
          Album <Name s={f.fn ?? f.from} /> → {f.to ? <b>{f.to}</b> : <i>no album</i>}
        </>
      );
    case 'song':
      return (
        <>
          <Name s={f.fn ?? f.from} /> → <b>{f.to}</b> by <b>{f.ta}</b>
        </>
      );
    case 'album-artist':
      return (
        <>
          Album credited to <b>{f.to}</b>
        </>
      );
    default:
      return f.from === ANY_ALBUM ? (
        <>Album → {f.to ? <b>{f.to}</b> : <i>no album</i>}</>
      ) : (
        <>
          Album <Name s={f.fn ?? f.from} /> → {f.to ? <b>{f.to}</b> : <i>no album</i>}
        </>
      );
  }
}

function mergeLabel(m: MergeUse, of: 'song' | 'album'): string {
  const f = m.fixes[0];
  if (m.g.startsWith('song-settings:')) return of === 'song' ? 'Set on this page' : `Song settings${f.n ? ` · ${f.n}` : ''}`;
  if (m.g.startsWith(ALBUM_SETTINGS)) return of === 'album' ? 'Set on this page' : 'Album settings: every song on it';
  if (f.k === 'song') return m.g.startsWith('artist-in-song:') ? 'Artist and title' : 'Moved';
  if (f.k === 'artist') return m.g.includes(':manual:') ? 'Artist merge (artist settings): every song by them' : 'Artist merge: every song by them';
  const kind = m.g.slice(0, m.g.indexOf(':')) as MismatchKind;
  const base = KIND_LABEL[kind] ?? 'Merge';
  if (of === 'album') return f.k === 'song-album' && f.n ? `${base} · ${f.n}` : `${base} (Clean up)`;
  return f.k === 'album' ? `${base}: every song on it` : `${base} (Clean up)`;
}

/** The lines worth showing for a merge: an album renamed for several artists, or credited to the one it had, says it once. */
function fixLines(m: MergeUse): Fix[] {
  if (!m.g.startsWith(ALBUM_SETTINGS)) return m.fixes;
  const seen = new Set<string>();
  const lines = m.fixes.filter((f) => {
    if (f.k === 'album-artist' && f.to.toLowerCase() === f.a) return false;
    const k = f.k === 'album-artist' ? `credit:${f.to}` : `${f.from}\u0000${f.to}`;
    return !seen.has(k) && !!seen.add(k);
  });
  return lines.length ? lines : m.fixes.slice(0, 1);
}

const MERGES_SHOWN = 10;

/** Everything that changes a song or an album, in the order it happens, each with its undo or skip. */
export function Cleanups({ of, name, tidy, uses, merges, rules, skipKeys, albumSettings }: { of: 'song' | 'album'; name: string; tidy: Tidied[]; uses: RuleUse[]; merges: MergeUse[]; rules: Rule[]; skipKeys: string[]; albumSettings?: string }) {
  const undoMerges = useApp((s) => s.undoMerges);
  const skipRuleFor = useApp((s) => s.skipRuleFor);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const tidyList = [...new Map(tidy.map((t) => [`${t.field}\u0000${t.from}\u0000${t.to}`, t])).values()];
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const nothing = !merges.length && !uses.length && !tidyList.length;
  const shown = all || merges.length <= MERGES_SHOWN + 2 ? merges : merges.slice(0, MERGES_SHOWN);
  return (
    <Group title={`Clean-ups on this ${of}`} desc={`Everything that changes how Encore shows this ${of}, in the order it happens. Your Last.fm history stays as it is.`}>
      {nothing && <p className="muted small">Nothing changes this {of}: Encore shows it exactly as Last.fm has it.</p>}

      {!!tidyList.length && (
        <div className="song-cleanup-part">
          <h4 className="song-cleanup-head">Tidied automatically</h4>
          <ol className="mm-merged">
            {tidyList.map((t, i) => (
              <li key={i}>
                <span className="mm-merged-text">
                  <span className="small">
                    {cap(FIELD[t.field])} <Name s={t.from} /> → <b>{t.to}</b>
                  </span>
                  <span className="muted small">
                    {t.kind === 'capitals' ? 'Spellings that only differ in capitals or spaces are joined (the newest one is used)' : 'Codes left in the name are decoded'}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {!!uses.length && (
        <div className="song-cleanup-part">
          <h4 className="song-cleanup-head">
            Your rules <a className="small" href={routePath({ name: 'settings', tab: 'rules' })}>Edit rules</a>
          </h4>
          <ol className="mm-merged">
            {uses.map((u) => (
              <RuleRow key={u.id} of={of} use={u} rule={ruleById.get(u.id)} name={name} busy={busy} albumSettings={albumSettings} onSkip={(skip) => run(() => skipRuleFor(u.id, skipKeys, skip))} />
            ))}
          </ol>
        </div>
      )}

      {!!merges.length && (
        <div className="song-cleanup-part">
          <h4 className="song-cleanup-head">Merges</h4>
          <ol className="mm-merged">
            {shown.map((m) => {
              const k = m.fixes[0].k;
              const wide = k === 'artist' || (of === 'song' && (k === 'album' || m.fixes.length > 1 || m.g.startsWith(ALBUM_SETTINGS)));
              const lines = fixLines(m);
              return (
                <li key={m.g}>
                  <span className="mm-merged-text">
                    <span className="small">
                      {lines.slice(0, 4).map((f, i) => (
                        <span key={i} className="song-fix-line">
                          {fixText(f)}
                        </span>
                      ))}
                      {lines.length > 4 && <span className="muted"> +{lines.length - 4} more</span>}
                    </span>
                    <span className="muted small">
                      {mergeLabel(m, of)} · {plural(m.plays, 'play')} of this {of}
                    </span>
                  </span>
                  <button
                    className="mini-btn"
                    disabled={busy}
                    onClick={() => {
                      if (wide && !confirm(`This merge covers more than this ${of}. Undo it everywhere?`)) return;
                      void run(() => undoMerges([m.g]));
                    }}
                  >
                    Undo
                  </button>
                </li>
              );
            })}
          </ol>
          {shown.length < merges.length && (
            <button className="more" onClick={() => setAll(true)}>
              Show all {merges.length} merges
            </button>
          )}
        </div>
      )}
    </Group>
  );
}

function RuleRow({ of, use, rule, name, busy, albumSettings, onSkip }: { of: 'song' | 'album'; use: RuleUse; rule: Rule | undefined; name: string; busy: boolean; albumSettings?: string; onSkip: (skip: boolean) => void }) {
  const label = rule?.name || (rule ? `${rule.find} → ${rule.replace || '(nothing)'}` : 'A rule');
  // an album's settings only leave its name alone (a rule on the artist is about every song by them)
  const canSkip = of === 'song' ? use.skipped || use.changes.some((c) => !c.off) : use.changes.some((c) => c.field === 'album');
  const off = use.changes.some((c) => c.off);
  return (
    <li className={use.skipped ? 'off' : ''}>
      <span className="mm-merged-text">
        <span className="small">
          <b>{label}</b>
        </span>
        {use.changes.map((c, i) => (
          <span key={i} className={`small ${(use.skipped && (of === 'song' || c.field === 'album')) || c.off ? 'muted song-skipped' : ''}`}>
            {cap(FIELD[c.field])} <Name s={c.from} /> → <Name s={c.to} />
          </span>
        ))}
        <span className="muted small">
          {use.skipped ? `Left out for “${name}”` : plural(use.plays, 'play')}
          {off &&
            (of === 'album' ? (
              ' · some of its songs are left out, in their own settings'
            ) : (
              <>
                {' '}
                · the album’s name is left alone, in {albumSettings ? <a href={albumSettings}>its settings</a> : 'its settings'}
              </>
            ))}
        </span>
      </span>
      {canSkip && (
        <button className="mini-btn" disabled={busy} onClick={() => onSkip(!use.skipped)}>
          {use.skipped ? `Use on this ${of}` : `Skip this ${of}`}
        </button>
      )}
    </li>
  );
}
