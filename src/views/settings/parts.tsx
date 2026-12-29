import { type ReactNode, useState } from 'react';
import { useApp } from '../../store';

/* The building blocks every Settings tab is made of. */

/** Scrobbles on the device, including ones left out of stats. */
export const storedCount = (lib: ReturnType<typeof useApp.getState>['lib']) => (lib ? lib.n - lib.imported + (lib.leftOut ?? 0) + (lib.batches?.skipped ? lib.batches.total : 0) : 0);

export function Group({ title, desc, right, children }: { title: string; desc?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel-box settings-group">
      <div className="panel-box-head">
        <h3>{title}</h3>
        {right && <div className="panel-box-right">{right}</div>}
      </div>
      {desc && <p className="muted small settings-desc">{desc}</p>}
      {children}
    </section>
  );
}

export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {hint && <div className="setting-hint">{hint}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

/** A button that shows "working…" and then a short result while it runs an async job. */
export function ActionButton({ children, run, danger, confirmText }: { children: ReactNode; run: () => Promise<string | void>; danger?: boolean; confirmText?: string }) {
  const [state, setState] = useState<{ busy: boolean; msg?: string; err?: boolean }>({ busy: false });
  return (
    <span className="action-btn">
      <button
        className={`btn ${danger ? 'danger' : ''}`}
        disabled={state.busy}
        onClick={async () => {
          if (confirmText && !confirm(confirmText)) return;
          setState({ busy: true });
          try {
            const msg = await run();
            setState({ busy: false, msg: msg || 'Done' });
          } catch (e) {
            setState({ busy: false, msg: (e as Error).message, err: true });
          }
        }}
      >
        {state.busy ? 'Working…' : children}
      </button>
      {state.msg && <span className={`small ${state.err ? 'error' : 'muted'}`}>{state.msg}</span>}
    </span>
  );
}

export function ago(t: number | null | undefined) {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
