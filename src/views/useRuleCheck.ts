import { useEffect, useRef, useState } from 'react';
import type { NameIndex, RulePreview, RuleShape } from '../lib/rules';
import type { RuleCheckIn, RuleCheckOut } from '../lib/ruleWorker';

/** How long a rule may take on your names before it counts as too slow (it would stall Encore). */
const TOO_SLOW = 1500;

const newWorker = () => new Worker(new URL('../lib/ruleWorker.ts', import.meta.url), { type: 'module' });

export interface RuleCheck {
  /** idle: nothing to check; checking: running; ok: done in time; slow: took too long, stopped */
  state: 'idle' | 'checking' | 'ok' | 'slow';
  preview: RulePreview | null;
  tried: string | null;
  /** what the check that finished was for, so a save can be sure it's current */
  checked: string;
}

/**
 * The pop-up's preview and "Try it", run in a worker: a little after you stop typing, and stopped
 * (worker replaced) if it runs past TOO_SLOW, which marks the pattern as too slow to use.
 */
export function useRuleCheck(index: NameIndex | null, shape: RuleShape | null, test: string): RuleCheck {
  const [check, setCheck] = useState<RuleCheck>({ state: 'idle', preview: null, tried: null, checked: '' });
  const worker = useRef<Worker | null>(null);
  const sentIndex = useRef<NameIndex | null>(null);
  const seq = useRef(0);
  const busy = useRef(false);
  const key = shape ? JSON.stringify([shape, test]) : '';
  // (the effect below reads these, and reruns when `key` says they changed)
  const latest = useRef({ shape, test });
  // (declared first, so it runs before the check below)
  useEffect(() => {
    latest.current = { shape, test };
  });

  useEffect(() => () => worker.current?.terminate(), []);

  useEffect(() => {
    const { shape, test } = latest.current;
    if (!shape || !index) {
      setCheck({ state: 'idle', preview: null, tried: null, checked: '' });
      return;
    }
    const id = ++seq.current;
    setCheck((c) => ({ ...c, state: 'checking' }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(() => {
      // still on an earlier pattern: don't queue behind it
      if (busy.current && worker.current) {
        worker.current.terminate();
        worker.current = null;
      }
      if (!worker.current) {
        worker.current = newWorker();
        sentIndex.current = null;
      }
      const w = worker.current;
      if (sentIndex.current !== index) {
        w.postMessage({ type: 'index', index } satisfies RuleCheckIn);
        sentIndex.current = index;
      }
      w.onmessage = (e: MessageEvent<RuleCheckOut>) => {
        busy.current = false;
        if (e.data.id !== seq.current) return; // an older check
        clearTimeout(timer);
        setCheck({ state: 'ok', preview: e.data.preview, tried: e.data.tried, checked: key });
      };
      timer = setTimeout(() => {
        if (id !== seq.current) return;
        // stuck on this pattern: stop it, and start a fresh worker next time
        w.terminate();
        worker.current = null;
        busy.current = false;
        setCheck({ state: 'slow', preview: null, tried: null, checked: key });
      }, TOO_SLOW);
      busy.current = true;
      w.postMessage({ type: 'check', id, shape, test, examples: 8 } satisfies RuleCheckIn);
    }, 150);
    return () => {
      clearTimeout(debounce);
      clearTimeout(timer);
    };
  }, [key, index]);

  return check;
}

/**
 * Times each rule on your names in a worker (for imports): true if it finished in time, false if it
 * was too slow (that run is stopped and a fresh worker takes the next one).
 */
export async function rulesInTime(index: NameIndex, shapes: RuleShape[]): Promise<boolean[]> {
  const out: boolean[] = [];
  let w: Worker | null = null;
  for (let i = 0; i < shapes.length; i++) {
    if (!w) {
      w = newWorker();
      w.postMessage({ type: 'index', index } satisfies RuleCheckIn);
    }
    const cur: Worker = w;
    const ok = await new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), TOO_SLOW);
      cur.onmessage = (e: MessageEvent<RuleCheckOut>) => {
        if (e.data.id !== i) return;
        clearTimeout(timer);
        done(true);
      };
      cur.postMessage({ type: 'check', id: i, shape: shapes[i], test: '', examples: 0 } satisfies RuleCheckIn);
    });
    if (!ok) {
      cur.terminate();
      w = null;
    }
    out.push(ok);
  }
  w?.terminate();
  return out;
}
