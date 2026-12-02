/// <reference lib="webworker" />
import { previewRule, tryRule, type NameIndex, type RuleShape } from './rules';

/**
 * Rule previews off the main thread. A regular expression can take practically forever on some
 * names (`(a+)+$`); here that can only stall this worker, which the page then stops and replaces,
 * instead of freezing Encore while you type.
 */
export type RuleCheckIn = { type: 'index'; index: NameIndex } | { type: 'check'; id: number; shape: RuleShape; test: string; examples: number };
export type RuleCheckOut = { id: number; preview: ReturnType<typeof previewRule> | null; tried: string | null };

let index: NameIndex | null = null;

self.onmessage = (e: MessageEvent<RuleCheckIn>) => {
  const m = e.data;
  if (m.type === 'index') {
    index = m.index;
    return;
  }
  const out: RuleCheckOut = { id: m.id, preview: index ? previewRule(index, m.shape, m.examples) : null, tried: m.test ? tryRule(m.shape, m.test) : null };
  self.postMessage(out);
};
