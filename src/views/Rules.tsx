import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store';
import { scrobbleStore } from '../lib/scrobbleStore';
import { tidyNames } from '../lib/tidy';
import { PRESETS, nameIndex, patternProblem, presetRules, previewRule, type NameIndex, type Rule, type RuleField, type RulePreview } from '../lib/rules';
import { fmtNum } from '../render/primitives';

const FIELD_LABEL: Record<RuleField, string> = { album: 'Album names', track: 'Song names', artist: 'Artist names' };
const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? '' : 's'}`;

/** Your history's names as they are before any rule, for the previews (re-read when the history changes). */
function useNameIndex(): NameIndex | null {
  const version = useApp((s) => s.lib?.version);
  const [index, setIndex] = useState<NameIndex | null>(null);
  useEffect(() => {
    let live = true;
    void scrobbleStore.all().then((rows) => live && setIndex(nameIndex(tidyNames(rows.sort((a, b) => a.ts - b.ts)))));
    return () => {
      live = false;
    };
  }, [version]);
  return index;
}

const sumPreviews = (list: RulePreview[]): RulePreview => ({
  names: list.reduce((n, p) => n + p.names, 0),
  plays: list.reduce((n, p) => n + p.plays, 0),
  examples: list.flatMap((p) => p.examples).sort((a, b) => b.plays - a.plays),
});

function Examples({ p, max = 3 }: { p: RulePreview; max?: number }) {
  if (!p.examples.length) return null;
  return (
    <ul className="rule-examples">
      {p.examples.slice(0, max).map((e, i) => (
        <li key={i}>
          <span className="muted">{e.from}</span> → {e.to}
          <span className="muted small"> · {plural(e.plays, 'play')}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Clean up → Rules: find-and-replace on names, for patterns that would otherwise be one mismatch at
 * a time ("Album - Single"). Presets switch on ready-made rules; your own are regular expressions,
 * previewed before they're added.
 */
export function RulesGroup() {
  const rules = useApp((s) => s.albumPrefs.rules) ?? [];
  const setRules = useApp((s) => s.setRules);
  const index = useNameIndex();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const save = async (next: Rule[]) => {
    setBusy(true);
    try {
      await setRules(next);
    } finally {
      setBusy(false);
    }
  };
  const custom = rules.filter((r) => !r.preset);
  const presetOn = (id: string) => rules.some((r) => r.preset === id && r.on);

  return (
    <section className="panel-box settings-group">
      <div className="panel-box-head">
        <h3>Rules</h3>
        {rules.some((r) => r.on) && <div className="panel-box-right muted small">{plural(rules.filter((r) => r.on && !r.preset).length + PRESETS.filter((p) => presetOn(p.id)).length, 'rule')} on</div>}
      </div>
      <p className="muted small settings-desc">
        Rename by pattern instead of one mismatch at a time: every play, old and new, gets the new name in Encore. Your Last.fm stays as it is (the fix list can take these rules to Last.fm). Rules sync to your other
        devices and run before your merges.
      </p>

      <div className="rule-list">
        {PRESETS.map((p) => {
          const on = presetOn(p.id);
          const pv = index ? sumPreviews(p.rules.map((r) => previewRule(index, r))) : null;
          return (
            <label key={p.id} className={`rule ${on ? 'on' : ''}`}>
              <input
                type="checkbox"
                checked={on}
                disabled={busy}
                onChange={(e) => void save([...rules.filter((r) => r.preset !== p.id), ...(e.target.checked ? presetRules(p) : [])])}
              />
              <span className="rule-body">
                <b>{p.label}</b>
                <span className="muted small">{p.desc}</span>
                {pv && <span className="small">{pv.names ? `${plural(pv.names, 'name')} · ${plural(pv.plays, 'play')} in your history` : 'Nothing in your history matches.'}</span>}
                {pv && <Examples p={pv} max={2} />}
              </span>
            </label>
          );
        })}
      </div>

      {custom.length > 0 && (
        <div className="rule-list">
          <span className="field-label">Your rules</span>
          {custom.map((r) => {
            const pv = index ? previewRule(index, r) : null;
            return (
              <div key={r.id} className={`rule ${r.on ? 'on' : ''}`}>
                <input type="checkbox" checked={r.on} disabled={busy} aria-label="On" onChange={(e) => void save(rules.map((x) => (x.id === r.id ? { ...x, on: e.target.checked } : x)))} />
                <span className="rule-body">
                  <b>
                    {FIELD_LABEL[r.field]}: <code>{r.find}</code> → <code>{r.replace || '(nothing)'}</code>
                  </b>
                  {r.artist && <span className="muted small">only for {r.artist}</span>}
                  {pv && <span className="small">{pv.names ? `${plural(pv.names, 'name')} · ${plural(pv.plays, 'play')}` : 'Nothing in your history matches.'}</span>}
                  {pv && <Examples p={pv} max={2} />}
                </span>
                <button className="mini-btn" disabled={busy} onClick={() => void save(rules.filter((x) => x.id !== r.id))}>
                  Delete
                </button>
              </div>
            );
          })}
        </div>
      )}

      <NewRule index={index} busy={busy} onAdd={(r) => save([...rules, r])} />

      {rules.some((r) => r.on) && (
        <div className="row gap wrap">
          <button
            className="mini-btn"
            onClick={async () => {
              const text = JSON.stringify(rules.filter((r) => r.on).map(({ field, find, replace, artist }) => ({ field, find, replace, ...(artist ? { artist } : {}) })));
              try {
                await navigator.clipboard.writeText(text);
                setCopied('Copied. Paste them into the Last.fm fix list.');
              } catch {
                setCopied(text);
              }
            }}
          >
            Copy rules for the Last.fm fix list
          </button>
          {copied && <span className="muted small rule-copied">{copied}</span>}
        </div>
      )}
    </section>
  );
}

/** Adding your own rule: what to find (a pattern), what it becomes, optionally for one artist; previewed live. */
function NewRule({ index, busy, onAdd }: { index: NameIndex | null; busy: boolean; onAdd: (r: Rule) => Promise<void> }) {
  const [field, setField] = useState<RuleField>('album');
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [artist, setArtist] = useState('');
  const problem = find ? patternProblem(find) : '';
  const scope = artist.trim().toLowerCase();
  const pv = useMemo(() => (index && find && !problem ? previewRule(index, { field, find, replace, artist: scope || undefined }, 6) : null), [index, field, find, replace, scope, problem]);
  return (
    <details className="rule-new">
      <summary>Add your own rule</summary>
      <form
        className="rule-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!find || problem || busy) return;
          await onAdd({ id: `rule:${Date.now().toString(36)}`, field, find, replace, ...(scope ? { artist: scope } : {}), on: true, at: Date.now() });
          setFind('');
          setReplace('');
          setArtist('');
        }}
      >
        <div className="rule-grid">
          <label className="field-label" htmlFor="rule-field">
            In
          </label>
          <select id="rule-field" className="select" value={field} onChange={(e) => setField(e.target.value as RuleField)}>
            <option value="album">Album names</option>
            <option value="track">Song names</option>
            <option value="artist">Artist names</option>
          </select>
          <label className="field-label" htmlFor="rule-find">
            Find
          </label>
          <input id="rule-find" className="text-input mono" value={find} onChange={(e) => setFind(e.target.value)} placeholder="\s*-\s*Single$" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <label className="field-label" htmlFor="rule-replace">
            Replace with
          </label>
          <input id="rule-replace" className="text-input mono" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="(nothing)" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <label className="field-label" htmlFor="rule-artist">
            Only for artist
          </label>
          <input id="rule-artist" className="text-input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Any artist" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </div>
        <p className="muted small">
          A regular expression, capitals ignored: <code>$</code> is the end of the name, <code>\s</code> a space, <code>(…)</code> a group you can put back with <code>$1</code>. A rule never empties a name.
        </p>
        {problem && <p className="error small">{problem}</p>}
        {pv && (
          <div className="rule-preview">
            <span className="small">{pv.names ? `Changes ${plural(pv.names, 'name')} · ${plural(pv.plays, 'play')}:` : 'Nothing in your history matches this yet.'}</span>
            <Examples p={pv} max={6} />
          </div>
        )}
        <button className="btn primary" type="submit" disabled={!find || !!problem || busy}>
          Add rule
        </button>
      </form>
    </details>
  );
}
