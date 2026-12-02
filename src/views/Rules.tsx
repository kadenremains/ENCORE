import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store';
import { scrobbleStore } from '../lib/scrobbleStore';
import { tidyNames } from '../lib/tidy';
import { PRESETS, nameIndex, patternProblem, presetRules, previewRule, tryRule, type NameIndex, type Rule, type RuleField, type RulePreview } from '../lib/rules';
import { fmtNum } from '../render/primitives';

const FIELD_LABEL: Record<RuleField, string> = { track: 'Song', album: 'Album', artist: 'Artist' };
const FIELD_ORDER: RuleField[] = ['track', 'album', 'artist'];
const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? '' : 's'}`;

/** Your history's names as they are before any rule, for counts and previews (re-read when the history changes). */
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

/**
 * Settings → Rules: find-and-replace on names with regular expressions, run top to bottom over
 * every play, old and new (only in Encore). A plain list like a scrobbler's regex edits: each rule's
 * pattern, what it applies to and how much it changes; new rules and edits open in a pop-up.
 */
export function RulesTab() {
  const rules = useApp((s) => s.albumPrefs.rules) ?? [];
  const setRules = useApp((s) => s.setRules);
  const index = useNameIndex();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const presets = rules.filter((r) => r.preset);
  const custom = rules.filter((r) => !r.preset);
  // presets run first, then your rules in the order listed
  const save = async (nextCustom: Rule[], nextPresets = presets) => {
    setBusy(true);
    try {
      await setRules([...nextPresets, ...nextCustom]);
    } finally {
      setBusy(false);
    }
  };
  const move = (i: number, by: -1 | 1) => {
    const next = custom.slice();
    [next[i], next[i + by]] = [next[i + by], next[i]];
    void save(next);
  };

  return (
    <>
      <section className="panel-box settings-group">
        <div className="panel-box-head">
          <h3>Your rules</h3>
          <div className="panel-box-right">
            <button className="btn small primary" onClick={() => setEditing('new')}>
              + New rule
            </button>
          </div>
        </div>
        <p className="muted small settings-desc">
          Find and replace in names with regular expressions, run top to bottom on every play, old and new. Only in Encore (your Last.fm is unchanged), and synced to your other devices.
        </p>
        {custom.length ? (
          <ol className="rule-rows">
            {custom.map((r, i) => (
              <RuleRow key={r.id} rule={r} index={index} busy={busy} first={i === 0} last={i === custom.length - 1} onToggle={(on) => void save(custom.map((x) => (x.id === r.id ? { ...x, on } : x)))} onMove={(by) => move(i, by)} onEdit={() => setEditing(r)} />
            ))}
          </ol>
        ) : (
          <p className="muted small rule-empty">No rules yet. Tap New rule to add one, or switch on a preset below.</p>
        )}
      </section>

      <section className="panel-box settings-group">
        <div className="panel-box-head">
          <h3>Presets</h3>
        </div>
        <p className="muted small settings-desc">Ready-made rules for common naming. They run before yours.</p>
        <ol className="rule-rows">
          {PRESETS.map((p) => {
            const on = presets.some((r) => r.preset === p.id && r.on);
            const pv = index ? sumPreviews(p.rules.map((r) => previewRule(index, r, 1))) : null;
            return (
              <li key={p.id} className={`rule-row ${on ? '' : 'off'}`}>
                <input type="checkbox" checked={on} disabled={busy} aria-label={p.label} onChange={(e) => void save(custom, [...presets.filter((r) => r.preset !== p.id), ...(e.target.checked ? presetRules(p) : [])])} />
                <span className="rule-main">
                  <span className="rule-title">{p.label}</span>
                  <span className="muted small">{p.desc}</span>
                </span>
                <span className="rule-count muted small">{pv ? (pv.plays ? plural(pv.plays, 'play') : 'no matches') : '…'}</span>
              </li>
            );
          })}
        </ol>
      </section>

      {editing && (
        <RuleEditor
          rule={editing === 'new' ? null : editing}
          index={index}
          onClose={() => setEditing(null)}
          onSave={async (r) => {
            await save(editing === 'new' ? [...custom, r] : custom.map((x) => (x.id === r.id ? r : x)));
            setEditing(null);
          }}
          onDelete={
            editing === 'new'
              ? undefined
              : async () => {
                  await save(custom.filter((x) => x.id !== editing.id));
                  setEditing(null);
                }
          }
        />
      )}
    </>
  );
}

const sumPreviews = (list: RulePreview[]): RulePreview => ({
  names: list.reduce((n, p) => n + p.names, 0),
  plays: list.reduce((n, p) => n + p.plays, 0),
  examples: list.flatMap((p) => p.examples),
});

/** What a rule's options are, in short. */
function Chips({ rule }: { rule: Pick<Rule, 'fields' | 'artist' | 'matchCase' | 'replaceAll' | 'plain'> }) {
  return (
    <span className="rule-chips">
      {FIELD_ORDER.filter((f) => rule.fields.includes(f)).map((f) => (
        <span key={f} className="rule-chip">
          {FIELD_LABEL[f]}
        </span>
      ))}
      {rule.artist && <span className="rule-chip">only {rule.artist}</span>}
      {rule.plain && <span className="rule-chip">plain text</span>}
      {rule.matchCase && <span className="rule-chip">Aa</span>}
      {rule.replaceAll === false && <span className="rule-chip">first only</span>}
    </span>
  );
}

function RuleRow({ rule, index, busy, first, last, onToggle, onMove, onEdit }: { rule: Rule; index: NameIndex | null; busy: boolean; first: boolean; last: boolean; onToggle: (on: boolean) => void; onMove: (by: -1 | 1) => void; onEdit: () => void }) {
  const pv = useMemo(() => (index ? previewRule(index, rule, 0) : null), [index, rule]);
  const broken = patternProblem(rule.find, rule.plain);
  return (
    <li className={`rule-row ${rule.on ? '' : 'off'}`}>
      <input type="checkbox" checked={rule.on} disabled={busy} aria-label="On" onChange={(e) => onToggle(e.target.checked)} />
      <button className="rule-main" onClick={onEdit} title="Edit">
        {rule.name && <span className="rule-title">{rule.name}</span>}
        <code className="rule-pattern">
          {rule.find} <span className="muted">→</span> {rule.replace === '' ? <i className="muted">(nothing)</i> : rule.replace}
        </code>
        <Chips rule={rule} />
        {broken && <span className="error small">{broken}</span>}
      </button>
      <span className="rule-count muted small">{pv ? (pv.plays ? plural(pv.plays, 'play') : 'no matches') : '…'}</span>
      <span className="rule-move">
        <button className="mini-btn" disabled={busy || first} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button className="mini-btn" disabled={busy || last} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
      </span>
    </li>
  );
}

/** The pop-up for a new rule or an existing one: the pattern, its options, a test box, and what it changes. */
function RuleEditor({ rule, index, onClose, onSave, onDelete }: { rule: Rule | null; index: NameIndex | null; onClose: () => void; onSave: (r: Rule) => Promise<void>; onDelete?: () => Promise<void> }) {
  const [name, setName] = useState(rule?.name ?? '');
  const [find, setFind] = useState(rule?.find ?? '');
  const [replace, setReplace] = useState(rule?.replace ?? '');
  const [fields, setFields] = useState<RuleField[]>(rule?.fields ?? ['album']);
  const [artist, setArtist] = useState(rule?.artist ?? '');
  const [matchCase, setMatchCase] = useState(!!rule?.matchCase);
  const [replaceAll, setReplaceAll] = useState(rule?.replaceAll !== false);
  const [regex, setRegex] = useState(!rule?.plain);
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const scope = artist.trim().toLowerCase();
  const shape = { fields, find, replace, artist: scope || undefined, matchCase, replaceAll, plain: !regex };
  const problem = find ? patternProblem(find, !regex) : '';
  const pv = useMemo(
    () => (index && find && !problem && fields.length ? previewRule(index, { fields, find, replace, artist: scope || undefined, matchCase, replaceAll, plain: !regex }, 8) : null),
    [index, find, replace, scope, matchCase, replaceAll, regex, fields, problem],
  );
  const tried = test && find && !problem ? tryRule(shape, test) : null;
  const canSave = !!find && !problem && fields.length > 0 && !busy;

  const submit = async () => {
    if (!canSave) return;
    setBusy(true);
    await onSave({
      id: rule?.id ?? `rule:${Date.now().toString(36)}`,
      ...(name.trim() ? { name: name.trim() } : {}),
      fields,
      find,
      replace,
      ...(scope ? { artist: scope } : {}),
      ...(matchCase ? { matchCase: true } : {}),
      ...(regex ? {} : { plain: true }),
      replaceAll,
      on: rule?.on ?? true,
      at: rule?.at ?? Date.now(),
    });
  };

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <form
        className="modal rule-editor"
        onPointerDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        aria-label={rule ? 'Edit rule' : 'New rule'}
      >
        <div className="modal-head">
          <h3>{rule ? 'Edit rule' : 'New rule'}</h3>
          <button type="button" className="mini-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="rule-form">
          <label className="field-label" htmlFor="re-name">
            Name <span className="muted">(optional)</span>
          </label>
          <input id="re-name" className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Drop “ - Single”" maxLength={100} />

          <label className="field-label" htmlFor="re-find">
            Find
          </label>
          <input id="re-find" className="text-input mono" value={find} onChange={(e) => setFind(e.target.value)} placeholder={regex ? '\\s*-\\s*Single$' : ' - Single'} autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus={!rule} />

          <label className="field-label" htmlFor="re-replace">
            Replace with
          </label>
          <input id="re-replace" className="text-input mono" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="(nothing)" autoCapitalize="off" autoCorrect="off" spellCheck={false} />

          <span className="field-label">Apply to</span>
          <span className="rule-checks">
            {FIELD_ORDER.map((f) => (
              <label key={f}>
                <input type="checkbox" checked={fields.includes(f)} onChange={(e) => setFields(e.target.checked ? FIELD_ORDER.filter((x) => x === f || fields.includes(x)) : fields.filter((x) => x !== f))} />
                {FIELD_LABEL[f]} names
              </label>
            ))}
          </span>

          <label className="field-label" htmlFor="re-artist">
            Only for artist
          </label>
          <input id="re-artist" className="text-input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Any artist" autoCapitalize="off" autoCorrect="off" spellCheck={false} />

          <span className="field-label">Options</span>
          <span className="rule-checks">
            <label>
              <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />
              Regular expression
            </label>
            <label>
              <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
              Match capitals
            </label>
            <label>
              <input type="checkbox" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
              Replace all matches
            </label>
          </span>
        </div>

        {problem && <p className="error small">{problem}</p>}
        {!fields.length && <p className="error small">Pick at least one kind of name.</p>}

        <div className="rule-test">
          <label className="field-label" htmlFor="re-test">
            Try it
          </label>
          <input id="re-test" className="text-input" value={test} onChange={(e) => setTest(e.target.value)} placeholder="Type a name, or tap one below" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          {tried !== null && <p className={`small ${tried === test ? 'muted' : ''}`}>{tried === test ? 'No match: stays the same.' : <>→ {tried || <i className="muted">(empty: the rule leaves it alone)</i>}</>}</p>}
        </div>

        {pv && (
          <div className="rule-preview">
            <span className="small">{pv.names ? `In your history: ${plural(pv.names, 'name')} · ${plural(pv.plays, 'play')}` : 'Nothing in your history matches.'}</span>
            {pv.examples.map((e, i) => (
              <button type="button" key={i} className="rule-example" onClick={() => setTest(e.from)} title="Try this one">
                <span className="muted">{e.from}</span> → {e.to}
                <span className="muted small">
                  {' '}
                  · {FIELD_LABEL[e.field].toLowerCase()} · {plural(e.plays, 'play')}
                </span>
              </button>
            ))}
          </div>
        )}

        <p className="muted small">
          {regex ? (
            <>
              A regular expression: <code>$</code> is the end of the name, <code>\s</code> a space, <code>(…)</code> a group you can put back with <code>$1</code>.
            </>
          ) : (
            <>Plain text: finds exactly what you type and puts in exactly what you type (no special characters).</>
          )}{' '}
          A rule never empties a name.
        </p>

        <div className="rule-actions">
          {onDelete &&
            (confirmDelete ? (
              <span className="row gap">
                <button type="button" className="btn danger" disabled={busy} onClick={() => void onDelete()}>
                  Delete it
                </button>
                <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            ))}
          <span className="rule-actions-end">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!canSave}>
              {busy ? 'Saving…' : rule ? 'Save' : 'Add rule'}
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}
