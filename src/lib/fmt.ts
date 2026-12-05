/**
 * Number and date formatters, made once and reused. Building one (what `toLocaleString()` and
 * `toLocaleDateString(…)` do on every call) is slow, and a wrapped's slide formats hundreds of
 * numbers and dates each time it draws: in the editor, on every drag step and keystroke. The
 * output is the same as those calls: the browser's own language and formats.
 */

const numberFormat = new Intl.NumberFormat();

/** A whole number with thousands separators ("12,345"). */
export const formatInt = (n: number) => numberFormat.format(Math.round(n));

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** `date.toLocaleDateString(undefined, opts)` (or `toLocaleTimeString` / `toLocaleString` with time options), with the formatter kept for next time. */
export function formatDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(opts);
  let f = dateFormats.get(key);
  if (!f) dateFormats.set(key, (f = new Intl.DateTimeFormat(undefined, opts)));
  return f.format(d);
}
