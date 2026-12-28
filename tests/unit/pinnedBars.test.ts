import { describe, expect, it } from 'vitest';
import { stuckBy } from '../../src/lib/pinnedBars';

describe('bars pinned to the screen', () => {
  it('only counts an offset iOS left behind, not the keyboard or zooming', () => {
    expect(stuckBy({ offsetTop: 0, height: 852, scale: 1 }, 852)).toBe(0);
    // the keyboard is up: less is visible, and it fits
    expect(stuckBy({ offsetTop: 357, height: 495, scale: 1 }, 852)).toBe(0);
    // it's gone, and the offset stayed
    expect(stuckBy({ offsetTop: 357, height: 852, scale: 1 }, 852)).toBe(357);
    expect(stuckBy({ offsetTop: 24, height: 852, scale: 1 }, 852)).toBe(24);
    // zoomed in
    expect(stuckBy({ offsetTop: 300, height: 426, scale: 2 }, 852)).toBe(0);
    // pulled past the top, or Safari's own bars tucked away
    expect(stuckBy({ offsetTop: -40, height: 852, scale: 1 }, 852)).toBe(0);
    expect(stuckBy({ offsetTop: 0, height: 852, scale: 1 }, 770)).toBe(0);
  });
});
