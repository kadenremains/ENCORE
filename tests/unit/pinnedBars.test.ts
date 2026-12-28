import { describe, expect, it } from 'vitest';
import { stuckBy } from '../../src/lib/pinnedBars';

describe('bars pinned to the screen', () => {
  it('only counts an offset iOS left behind, not the keyboard or zooming', () => {
    expect(stuckBy({ offsetTop: 0, scale: 1 }, false)).toBe(0);
    expect(stuckBy({ offsetTop: 357, scale: 1 }, true)).toBe(0); // the keyboard is up
    expect(stuckBy({ offsetTop: 357, scale: 1 }, false)).toBe(357); // it's gone, and the offset stayed
    expect(stuckBy({ offsetTop: 228.7, scale: 1 }, false)).toBe(229); // anywhere up to that, as you scroll
    expect(stuckBy({ offsetTop: 300, scale: 2 }, false)).toBe(0); // zoomed in
    expect(stuckBy({ offsetTop: -40, scale: 1 }, false)).toBe(0); // pulled past the top
  });
});
