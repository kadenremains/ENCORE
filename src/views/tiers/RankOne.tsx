import { useEffect } from 'react';
import { fmtNum } from '../../render/primitives';
import { moveItem, shownName, shownSub, type TierList } from '../../lib/tiers';
import { ItemPicture, shapeFor } from './tiles';

/** Ranking what's unranked one item at a time: big picture, a button per tier (or keys 1–9). */
export function RankOne({ list, plays, commit, undo, canUndo, onClose }: { list: TierList; plays: Map<string, number>; commit: (next: TierList) => void; undo: () => void; canUndo: boolean; onClose: () => void }) {
  const id = list.pool[0];
  const it = id ? list.items[id] : undefined;
  const ranked = list.tiers.reduce((n, t) => n + t.items.length, 0);
  const total = ranked + list.pool.length;

  const skip = () => id && list.pool.length > 1 && commit(moveItem(list, id, 'pool'));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return undo();
      }
      if (!id) return;
      if (/^[1-9]$/.test(e.key) && list.tiers[Number(e.key) - 1]) commit(moveItem(list, id, list.tiers[Number(e.key) - 1].id));
      else if (e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal tier-rank-one" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Rank one at a time">
        <div className="modal-head">
          <h3>Rank one at a time</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="tier-rank-progress" aria-label={`${ranked} of ${total} ranked`}>
          <span style={{ width: `${total ? (ranked / total) * 100 : 0}%` }} />
        </div>
        {it ? (
          <>
            <div className="tier-rank-item">
              <ItemPicture it={it} size={220} shape={shapeFor(list, it)} />
              <div className="tier-rank-name">{shownName(it)}</div>
              <div className="muted">
                {shownSub(it)}
                {list.plays && it.kind !== 'custom' && plays.has(it.id) && (
                  <>
                    {shownSub(it) ? ' · ' : ''}
                    {fmtNum(plays.get(it.id) ?? 0)} plays
                  </>
                )}
              </div>
              <div className="muted small">{list.pool.length} left</div>
            </div>
            <div className="tier-rank-choices">
              {list.tiers.map((t, i) => (
                <button key={t.id} className="tier-rank-choice" style={{ background: t.color }} onClick={() => commit(moveItem(list, it.id, t.id))} title={`Key ${i + 1}`}>
                  {t.label || i + 1}
                </button>
              ))}
            </div>
            <div className="row gap wrap tier-rank-foot">
              <button className="btn small" onClick={undo} disabled={!canUndo}>
                ↶ Undo
              </button>
              <button className="btn small" onClick={skip} disabled={list.pool.length < 2}>
                Skip for now
              </button>
              <button className="btn small" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <div className="tier-rank-item">
            <p>Everything’s ranked.</p>
            <button className="btn primary" onClick={onClose}>
              See the list
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
