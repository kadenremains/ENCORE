/**
 * Just enough of a browser for code that saves and syncs: a database (fake-indexeddb), local
 * storage and window events. Import first, before any app code.
 */
import 'fake-indexeddb/auto';

class MemoryStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const g = globalThis as Record<string, unknown>;
g.localStorage ??= new MemoryStorage();
g.sessionStorage ??= new MemoryStorage();
if (!g.window) {
  const events = new EventTarget();
  g.window = Object.assign(globalThis, {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  });
}
