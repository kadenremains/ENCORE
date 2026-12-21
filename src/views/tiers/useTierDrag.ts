import { useEffect, useRef, useState } from 'react';

/**
 * Dragging items between a tier list's rows: with a mouse it starts on moving, on a touch screen
 * after holding a moment (so swiping still scrolls the page). Drop zones are elements with
 * `data-drop` (a tier's id, 'pool' or 'trash'); items are elements with `data-tile` (their id).
 */

export interface DropSpot {
  to: string;
  /** where among the zone's other items */
  index: number;
}

export interface DragState {
  id: string;
  x: number;
  y: number;
  offX: number;
  offY: number;
  w: number;
  over: DropSpot | null;
}

const HOLD_MS = 260;
const SLOP = 6;

function hit(id: string, x: number, y: number): DropSpot | null {
  const zone = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]');
  if (!zone) return null;
  const to = zone.dataset.drop!;
  if (to === 'trash') return { to, index: 0 };
  const tiles = [...zone.querySelectorAll<HTMLElement>('[data-tile]')].filter((t) => t.dataset.tile !== id);
  let index = tiles.length;
  for (let i = 0; i < tiles.length; i++) {
    const r = tiles[i].getBoundingClientRect();
    // reading order: a row further down, or this row and left of the middle
    if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) {
      index = i;
      break;
    }
  }
  return { to, index };
}

export function useTierDrag(onDrop: (id: string, spot: DropSpot) => void) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  });
  /** set right after a drag, so the click that follows doesn't count as a tap */
  const dragged = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const onTileDown = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0 || cleanup.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const touch = e.pointerType !== 'mouse';
    const d = { id, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, w: r.width, started: false, over: null as DropSpot | null };
    let timer = 0;
    let raf = 0;

    const update = () => {
      d.over = hit(d.id, d.x, d.y);
      setDrag({ id: d.id, x: d.x, y: d.y, offX: d.offX, offY: d.offY, w: d.w, over: d.over });
    };
    // near the top or bottom of the screen: scroll while dragging
    const scrollLoop = () => {
      const edge = 70;
      const v = d.y < edge ? -(edge - d.y) / 3 : d.y > innerHeight - edge ? (d.y - (innerHeight - edge)) / 3 : 0;
      if (v) {
        window.scrollBy(0, v);
        update();
      }
      raf = requestAnimationFrame(scrollLoop);
    };
    const block = (ev: TouchEvent) => ev.preventDefault();
    const begin = () => {
      d.started = true;
      if (touch) {
        window.addEventListener('touchmove', block, { passive: false });
        navigator.vibrate?.(8);
      }
      document.body.classList.add('tier-dragging');
      update();
      raf = requestAnimationFrame(scrollLoop);
    };
    const move = (ev: PointerEvent) => {
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (!d.started) {
        if (Math.hypot(d.x - d.sx, d.y - d.sy) > SLOP) {
          if (touch) end(); // a swipe: let the page scroll
          else begin();
        }
        return;
      }
      update();
    };
    const up = () => {
      if (d.started) {
        dragged.current = true;
        setTimeout(() => (dragged.current = false), 0);
        if (d.over) dropRef.current(d.id, d.over);
      }
      end();
    };
    const end = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('touchmove', block);
      document.body.classList.remove('tier-dragging');
      cleanup.current = null;
      setDrag(null);
    };
    cleanup.current = end;
    if (touch) timer = window.setTimeout(begin, HOLD_MS);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
  };

  return { drag, onTileDown, dragged };
}
