import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { scrobbleStore } from '../lib/scrobbleStore';
import { tidyNames } from '../lib/tidy';
import { nameDiff } from '../lib/nameDiff';
import { deliverFiles } from '../lib/share';
import { PRESETS, exportRules, importRules, nameIndex, patternProblem, presetRules, previewRule, sameRule, type NameIndex, type Rule, type RuleField, type RulePreview, type RuleShape } from '../lib/rules';
import { fmtNum } from '../render/primitives';
import { rulesInTime, useRuleCheck } from './useRuleCheck';

const FIELD_LABEL: Record<RuleField, string> = { track: 'Song', album: 'Album', artist: 'Artist' };
const FIELD_ORDER: RuleField[] = ['track', 'album', 'artist'];
const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? '' : 's'}`;
const SPLIT_EXAMPLE = '^(?<artist>.+?) - (?<track>.+?)( \\(Official (Music )?(Video|Audio)\\))?$';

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

const sumPreviews = (list: RulePreview[]): RulePreview => ({
  names: list.reduce((n, p) => n + p.names, 0),
  plays: list.reduce((n, p) => n + p.plays, 0),
  examples: list.flatMap((p) => p.examples),
});

const countText = (pv: RulePreview | null) => (pv ? (pv.plays ? plural(pv.plays, 'play') : 'no matches') : '…');

/**
 * Settings → Rules: find-and-replace (or split) on names with regular expressions or plain text, run
 * top to bottom over every play, old and new (only in Encore). A plain list like a scrobbler's regex
 * edits; new rules and edits open in a pop-up.
 */
export function RulesTab() {
  const rules = useApp((s) => s.albumPrefs.rules) ?? [];
  const setRules = useApp((s) => s.setRules);
  const index = useNameIndex();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ rule: Rule | null; copyOf?: Rule } | null>(null);
  const [q, setQ] = useState('');
  const [undo, setUndo] = useState<{ rule: Rule; at: number } | null>(null);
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
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);

  const needle = q.trim().toLowerCase();
  const shown = needle ? custom.filter((r) => `${r.name ?? ''} ${r.find} ${r.replace} ${r.artist ?? ''}`.toLowerCase().includes(needle)) : custom;

  return (
    <>
      <section className="panel-box settings-group">
        <div className="panel-box-head">
          <h3>Your rules</h3>
          <div className="panel-box-right">
            <button className="btn small primary" onClick={() => setEditing({ rule: null })}>
              + New rule
            </button>
          </div>
        </div>
        <p className="muted small settings-desc">
          Find and replace in names, run top to bottom on every play, old and new. Only in Encore (your Last.fm is unchanged), and synced to your other devices.
        </p>
        {custom.length > 6 && <input className="text-input rule-search" type="search" placeholder="Search your rules" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your rules" />}
        {custom.length ? (
          <ol className="rule-rows">
            {shown.map((r) => {
              const i = custom.indexOf(r);
              return (
                <RuleRow
                  key={r.id}
                  rule={r}
                  index={index}
                  busy={busy}
                  first={i === 0 || !!needle}
                  last={i === custom.length - 1 || !!needle}
                  onToggle={(on) => void save(custom.map((x) => (x.id === r.id ? { ...x, on } : x)))}
                  onMove={(by) => move(i, by)}
                  onEdit={() => setEditing({ rule: r })}
                />
              );
            })}
            {needle && !shown.length && <li className="muted small rule-empty">No rules match “{q}”.</li>}
          </ol>
        ) : (
          <p className="muted small rule-empty">No rules yet. Tap New rule to add one, or switch on a preset below.</p>
        )}
        {undo && (
          <div className="rule-undo" role="status">
            <span className="small">Deleted {undo.rule.name ? `“${undo.rule.name}”` : 'a rule'}.</span>
            <button
              className="mini-btn"
              disabled={busy}
              onClick={() => {
                const next = custom.slice();
                next.splice(Math.min(undo.at, next.length), 0, undo.rule);
                setUndo(null);
                void save(next);
              }}
            >
              Undo
            </button>
          </div>
        )}
      </section>

      <section className="panel-box settings-group">
        <div className="panel-box-head">
          <h3>Presets</h3>
        </div>
        <p className="muted small settings-desc">Ready-made rules for common naming. They run before yours.</p>
        <ol className="rule-rows">
          {PRESETS.map((p) => (
            <PresetRow key={p.id} preset={p} on={presets.some((r) => r.preset === p.id && r.on)} index={index} busy={busy} onToggle={(on) => void save(custom, [...presets.filter((r) => r.preset !== p.id), ...(on ? presetRules(p) : [])])} />
          ))}
        </ol>
      </section>

      <ImportExport rules={custom} index={index} busy={busy} onImport={(added) => save([...custom, ...added])} />

      {editing && (
        <RuleEditor
          key={editing.rule ? `edit:${editing.rule.id}` : editing.copyOf ? `copy:${editing.copyOf.id}` : 'new'}
          rule={editing.rule}
          copyOf={editing.copyOf}
          index={index}
          onClose={() => setEditing(null)}
          onSave={async (r) => {
            await save(editing.rule ? custom.map((x) => (x.id === r.id ? r : x)) : [...custom, r]);
            setEditing(null);
          }}
          onDuplicate={editing.rule ? () => setEditing({ rule: null, copyOf: editing.rule! }) : undefined}
          onDelete={
            editing.rule
              ? async () => {
                  const r = editing.rule!;
                  const at = custom.findIndex((x) => x.id === r.id);
                  await save(custom.filter((x) => x.id !== r.id));
                  setUndo({ rule: r, at });
                  setEditing(null);
                }
              : undefined
          }
        />
      )}
    </>
  );
}

function PresetRow({ preset, on, index, busy, onToggle }: { preset: (typeof PRESETS)[number]; on: boolean; index: NameIndex | null; busy: boolean; onToggle: (on: boolean) => void }) {
  const pv = useMemo(() => (index ? sumPreviews(preset.rules.map((r) => previewRule(index, r, 0))) : null), [index, preset]);
  return (
    <li className={`rule-row ${on ? '' : 'off'}`}>
      <input type="checkbox" checked={on} disabled={busy} aria-label={preset.label} onChange={(e) => onToggle(e.target.checked)} />
      <span className="rule-main">
        <span className="rule-title">{preset.label}</span>
        <span className="muted small">{preset.desc}</span>
      </span>
      <span className="rule-count muted small">{countText(pv)}</span>
    </li>
  );
}

/** What a rule's options are, in short. */
function Chips({ rule }: { rule: Pick<Rule, 'fields' | 'artist' | 'matchCase' | 'replaceAll' | 'plain' | 'mode' | 'stop'> }) {
  const split = rule.mode === 'split';
  return (
    <span className="rule-chips">
      {split && <span className="rule-chip">split {FIELD_LABEL[rule.fields[0]].toLowerCase()}</span>}
      {!split &&
        FIELD_ORDER.filter((f) => rule.fields.includes(f)).map((f) => (
          <span key={f} className="rule-chip">
            {FIELD_LABEL[f]}
          </span>
        ))}
      {rule.artist && <span className="rule-chip">only {rule.artist}</span>}
      {rule.plain && !split && <span className="rule-chip">plain text</span>}
      {rule.matchCase && <span className="rule-chip">Aa</span>}
      {rule.replaceAll === false && !split && <span className="rule-chip">first only</span>}
      {rule.stop && <span className="rule-chip">stop</span>}
    </span>
  );
}

function Pattern({ rule }: { rule: Pick<Rule, 'find' | 'replace' | 'mode'> }) {
  return (
    <code className="rule-pattern">
      {rule.find}
      {rule.mode !== 'split' && (
        <>
          {' '}
          <span className="muted">→</span> {rule.replace === '' ? <i className="muted">(nothing)</i> : rule.replace}
        </>
      )}
    </code>
  );
}

function RuleRow({ rule, index, busy, first, last, onToggle, onMove, onEdit }: { rule: Rule; index: NameIndex | null; busy: boolean; first: boolean; last: boolean; onToggle: (on: boolean) => void; onMove: (by: -1 | 1) => void; onEdit: () => void }) {
  const pv = useMemo(() => (index ? previewRule(index, rule, 0) : null), [index, rule]);
  const broken = patternProblem(rule.find, rule.plain, rule.mode);
  return (
    <li className={`rule-row ${rule.on ? '' : 'off'}`}>
      <input type="checkbox" checked={rule.on} disabled={busy} aria-label="On" onChange={(e) => onToggle(e.target.checked)} />
      <button className="rule-main" onClick={onEdit} title="Edit">
        {rule.name && <span className="rule-title">{rule.name}</span>}
        <Pattern rule={rule} />
        <Chips rule={rule} />
        {broken && <span className="error small">{broken}</span>}
      </button>
      <span className="rule-count muted small">{countText(pv)}</span>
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

/** The new name with the characters the rule changed highlighted (when it's a small change). */
function Change({ from, to }: { from: string; to: string }) {
  const d = nameDiff(from, to, 12);
  if (!d) return <>{to}</>;
  return <>{d.parts.map((p, i): ReactNode => ('missing' in p ? <mark key={i} className="mm-diff gap" title={`removed ${p.missing}`} /> : p.differs ? <mark key={i} className="mm-diff">{p.text}</mark> : p.text))}</>;
}

/** The pop-up for a new rule (or a copy) or an existing one: the pattern, its options, a test box, and what it changes. */
function RuleEditor({ rule, copyOf, index, onClose, onSave, onDuplicate, onDelete }: { rule: Rule | null; copyOf?: Rule; index: NameIndex | null; onClose: () => void; onSave: (r: Rule) => Promise<void>; onDuplicate?: () => void; onDelete?: () => Promise<void> }) {
  const from = rule ?? copyOf ?? null;
  const [name, setName] = useState(copyOf ? `${copyOf.name ?? copyOf.find} (copy)`.slice(0, 100) : (rule?.name ?? ''));
  const [mode, setMode] = useState<'replace' | 'split'>(from?.mode === 'split' ? 'split' : 'replace');
  const [find, setFind] = useState(from?.find ?? '');
  const [replace, setReplace] = useState(from?.replace ?? '');
  const [fields, setFields] = useState<RuleField[]>(from?.fields ?? ['album']);
  const [artist, setArtist] = useState(from?.artist ?? '');
  const [matchCase, setMatchCase] = useState(!!from?.matchCase);
  const [replaceAll, setReplaceAll] = useState(from?.replaceAll !== false);
  const [regex, setRegex] = useState(!from?.plain);
  const [stop, setStop] = useState(!!from?.stop);
  const [test, setTest] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const split = mode === 'split';
  const useFields = split ? fields.slice(0, 1) : fields;
  const scope = artist.trim().toLowerCase();
  const plain = !regex && !split;
  const problem = find ? patternProblem(find, plain, mode) : '';
  const shape: RuleShape | null = find && !problem && useFields.length ? { fields: useFields, find, replace: split ? '' : replace, artist: scope || undefined, matchCase, replaceAll: split ? false : replaceAll, plain, mode, stop } : null;
  const check = useRuleCheck(index, shape, test);
  const current = shape ? JSON.stringify([shape, test]) : '';
  const fresh = check.checked === current;
  const ok = !!shape && check.state === 'ok' && fresh;
  const canSave = ok && !busy;
  const pv = ok ? check.preview : null;

  const submit = async () => {
    if (!canSave || !shape) return;
    setBusy(true);
    try {
      await onSave({
        id: rule?.id ?? `rule:${Date.now().toString(36)}`,
        ...(name.trim() ? { name: name.trim() } : {}),
        fields: useFields,
        find,
        replace: split ? '' : replace,
        ...(scope ? { artist: scope } : {}),
        ...(matchCase ? { matchCase: true } : {}),
        ...(plain ? { plain: true } : {}),
        ...(split ? { mode: 'split' as const } : {}),
        ...(stop ? { stop: true } : {}),
        replaceAll: split ? false : replaceAll,
        on: rule?.on ?? true,
        at: rule?.at ?? Date.now(),
      });
    } finally {
      setBusy(false);
    }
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
          <h3>{rule ? 'Edit rule' : copyOf ? 'Copy of a rule' : 'New rule'}</h3>
          <button type="button" className="mini-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="seg rule-mode" role="group" aria-label="Kind of rule">
          <button type="button" aria-pressed={!split} onClick={() => setMode('replace')}>
            Replace
          </button>
          <button
            type="button"
            aria-pressed={split}
            onClick={() => {
              setMode('split');
              // a new one: song names, where YouTube-style "Artist - Song" turns up
              setFields([find ? (fields[0] ?? 'track') : 'track']);
              if (!find) setFind(SPLIT_EXAMPLE);
            }}
          >
            Split into fields
          </button>
        </div>

        <div className="rule-form">
          <label className="field-label" htmlFor="re-name">
            Name <span className="muted">(optional)</span>
          </label>
          <input id="re-name" className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={split ? 'Artist - Song from YouTube' : 'Drop “ - Single”'} maxLength={100} />

          <label className="field-label" htmlFor="re-find">
            Find
          </label>
          <input
            id="re-find"
            className="text-input mono"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder={split ? SPLIT_EXAMPLE : regex ? '\\s*-\\s*Single$' : ' - Single'}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={!rule}
          />

          {!split && (
            <>
              <label className="field-label" htmlFor="re-replace">
                Replace with
              </label>
              <input id="re-replace" className="text-input mono" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="(nothing)" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </>
          )}

          <span className="field-label">{split ? 'Look in' : 'Apply to'}</span>
          <span className="rule-checks">
            {FIELD_ORDER.map((f) =>
              split ? (
                <label key={f}>
                  <input type="radio" name="re-source" checked={fields[0] === f} onChange={() => setFields([f])} />
                  {FIELD_LABEL[f]} names
                </label>
              ) : (
                <label key={f}>
                  <input type="checkbox" checked={fields.includes(f)} onChange={(e) => setFields(e.target.checked ? FIELD_ORDER.filter((x) => x === f || fields.includes(x)) : fields.filter((x) => x !== f))} />
                  {FIELD_LABEL[f]} names
                </label>
              ),
            )}
          </span>

          <label className="field-label" htmlFor="re-artist">
            Only for artist
          </label>
          <input id="re-artist" className="text-input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Any artist" autoCapitalize="off" autoCorrect="off" spellCheck={false} />

          <span className="field-label">Options</span>
          <span className="rule-checks">
            {!split && (
              <label>
                <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />
                Regular expression
              </label>
            )}
            <label>
              <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
              Match capitals
            </label>
            {!split && (
              <label>
                <input type="checkbox" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
                Replace all matches
              </label>
            )}
            <label>
              <input type="checkbox" checked={stop} onChange={(e) => setStop(e.target.checked)} />
              Stop here when it changes a name
            </label>
          </span>
        </div>

        {problem && <p className="error small">{problem}</p>}
        {!useFields.length && <p className="error small">Pick at least one kind of name.</p>}
        {check.state === 'slow' && fresh && (
          <p className="error small rule-slow">This pattern is too slow on your names (it would freeze Encore), so it can’t be saved. Make it more specific: nested repeats like (a+)+ or several .* in a row are the usual cause.</p>
        )}

        <div className="rule-test">
          <label className="field-label" htmlFor="re-test">
            Try it
          </label>
          <input id="re-test" className="text-input" value={test} onChange={(e) => setTest(e.target.value)} placeholder="Type a name, or tap one below" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          {test && ok && check.tried !== null && (
            <p className="small rule-tried">{check.tried === test ? <span className="muted">No match: stays the same.</span> : <>→ {split ? check.tried : <Change from={test} to={check.tried} />}</>}</p>
          )}
        </div>

        {shape && check.state !== 'slow' && (
          <div className="rule-preview">
            {!pv && <span className="small muted">{index ? 'Checking your history…' : 'Reading your history…'}</span>}
            {pv && <span className="small">{pv.names ? `In your history: ${plural(pv.names, 'name')} · ${plural(pv.plays, 'play')}` : 'Nothing in your history matches.'}</span>}
            {pv?.examples.map((e, i) => (
              <button type="button" key={i} className="rule-example" onClick={() => setTest(e.from)} title="Try this one">
                <span className="muted">{e.from}</span> → {split ? e.to : <Change from={e.from} to={e.to} />}
                <span className="muted small">
                  {' '}
                  · {FIELD_LABEL[e.field].toLowerCase()} · {plural(e.plays, 'play')}
                </span>
              </button>
            ))}
          </div>
        )}

        <p className="muted small">
          {split ? (
            <>
              A regular expression with named groups: <code>(?&lt;artist&gt;…)</code>, <code>(?&lt;track&gt;…)</code> for the song, <code>(?&lt;album&gt;…)</code>. When it matches, each group sets that name; the
              rest stay as they are.
            </>
          ) : regex ? (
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
              <span className="row gap">
                <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
                  Delete
                </button>
                {onDuplicate && (
                  <button type="button" className="btn" onClick={onDuplicate}>
                    Duplicate
                  </button>
                )}
              </span>
            ))}
          <span className="rule-actions-end">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!canSave}>
              {busy ? 'Saving…' : shape && !fresh ? 'Checking…' : rule ? 'Save' : 'Add rule'}
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}

/** Your rules as JSON to keep or move, and rules to bring in (Encore's export, or other scrobblers' regex exports). */
function ImportExport({ rules, index, busy, onImport }: { rules: Rule[]; index: NameIndex | null; busy: boolean; onImport: (r: Rule[]) => Promise<void> }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [found, setFound] = useState<{ fresh: Rule[]; dupes: number; slow: number; skipped: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const read = async (raw: string) => {
    setNote('');
    setFound(null);
    const { rules: got, skipped } = importRules(raw);
    if (!got.length) {
      setNote(skipped ? 'None of those rules could be used.' : 'That doesn’t look like a list of rules (JSON).');
      return;
    }
    // drop ones you already have (and repeats within the import)
    const notDupe: Rule[] = [];
    for (const r of got) if (!rules.some((x) => sameRule(x, r)) && !notDupe.some((x) => sameRule(x, r))) notDupe.push(r);
    // each timed on your names first: one that would freeze Encore is left out
    setChecking(true);
    const inTime = index ? await rulesInTime(index, notDupe) : notDupe.map(() => true);
    setChecking(false);
    const fresh = notDupe.filter((_, i) => inTime[i]);
    setFound({ fresh, dupes: got.length - notDupe.length, slow: notDupe.length - fresh.length, skipped });
  };

  return (
    <section className="panel-box settings-group">
      <div className="panel-box-head">
        <h3>Import / export</h3>
      </div>
      <p className="muted small settings-desc">Keep your rules as a file, move them somewhere else, or bring rules in: Encore’s own export, or a regex export from another scrobbler (JSON).</p>
      <div className="row gap wrap">
        <button
          className="mini-btn"
          disabled={!rules.length}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(exportRules(rules));
              setNote(`Copied ${plural(rules.length, 'rule')}.`);
            } catch {
              setText(exportRules(rules));
              setNote('Couldn’t copy here: your rules are in the box below.');
            }
          }}
        >
          Copy my rules
        </button>
        <button className="mini-btn" disabled={!rules.length} onClick={() => void deliverFiles([new File([exportRules(rules)], 'encore-rules.json', { type: 'application/json' })])}>
          Save as a file
        </button>
        <button className="mini-btn" onClick={() => fileRef.current?.click()}>
          Import a file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json,text/plain"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) await read(await f.text());
          }}
        />
      </div>
      <textarea className="text-input mono rule-import" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="…or paste rules here" spellCheck={false} aria-label="Rules to import" />
      <div className="row gap wrap">
        <button className="btn small" disabled={!text.trim() || checking} onClick={() => void read(text)}>
          {checking ? 'Checking…' : 'Read pasted rules'}
        </button>
        {note && <span className="muted small rule-note">{note}</span>}
      </div>
      {found && (
        <div className="rule-found">
          <p className="small">
            {found.fresh.length ? `${plural(found.fresh.length, 'new rule')} to add` : 'Nothing new to add'}
            {found.dupes ? ` · ${fmtNum(found.dupes)} already here` : ''}
            {found.slow ? ` · ${fmtNum(found.slow)} too slow (left out)` : ''}
            {found.skipped ? ` · ${fmtNum(found.skipped)} couldn’t be used` : ''}
          </p>
          {!!found.fresh.length && (
            <>
              <ol className="rule-rows">
                {found.fresh.map((r) => (
                  <li key={r.id} className="rule-row">
                    <span />
                    <span className="rule-main">
                      {r.name && <span className="rule-title">{r.name}</span>}
                      <Pattern rule={r} />
                      <Chips rule={r} />
                    </span>
                    <span className="rule-count muted small">{countText(index ? previewRule(index, r, 0) : null)}</span>
                  </li>
                ))}
              </ol>
              <div className="row gap">
                <button
                  className="btn small primary"
                  disabled={busy}
                  onClick={async () => {
                    await onImport(found.fresh);
                    setNote(`Added ${plural(found.fresh.length, 'rule')}.`);
                    setFound(null);
                    setText('');
                  }}
                >
                  Add {plural(found.fresh.length, 'rule')}
                </button>
                <button className="btn small" onClick={() => setFound(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
