import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { shareUnchanged, useEditor } from '../../src/editor/editorStore';
import { newProject } from '../../src/editor/model';

describe('shareUnchanged', () => {
  it('keeps every untouched part as the same object', () => {
    const prev = { a: { x: 1 }, list: [{ id: 'p', v: 1 }, { id: 'q', v: 2 }], s: 'same' };
    const next = { a: { x: 1 }, list: [{ id: 'p', v: 1 }, { id: 'q', v: 3 }], s: 'same' };
    const out = shareUnchanged(prev, next);
    expect(out).toEqual(next);
    expect(out.a).toBe(prev.a);
    expect(out.list[0]).toBe(prev.list[0]);
    expect(out.list[1]).not.toBe(prev.list[1]);
  });

  it('matches lists of things with ids by id, so reordering keeps them', () => {
    const prev = [{ id: 'p', v: 1 }, { id: 'q', v: 2 }];
    const out = shareUnchanged(prev, [{ id: 'q', v: 2 }, { id: 'p', v: 1 }]);
    expect(out[0]).toBe(prev[1]);
    expect(out[1]).toBe(prev[0]);
  });

  it('returns the previous version when nothing changed', () => {
    const prev = { a: [1, 2], b: { c: 'd' } };
    expect(shareUnchanged(prev, { a: [1, 2], b: { c: 'd' } })).toBe(prev);
  });
});

describe('editing a wrapped', () => {
  beforeEach(() => {
    const p = newProject();
    useEditor.getState().load(p);
  });
  const ed = () => useEditor.getState();
  const blocks = () => ed().project!.slides[ed().slideIdx].blocks;

  it('adds, moves and deletes blocks, with undo and redo', () => {
    const n = blocks().length;
    ed().addBlock('text');
    const id = ed().selectedId!;
    expect(blocks()).toHaveLength(n + 1);
    ed().updateBlock(id, { x: 10, y: 20 });
    expect(blocks().find((b) => b.id === id)).toMatchObject({ x: 10, y: 20 });
    ed().deleteBlock(id);
    expect(blocks()).toHaveLength(n);
    ed().undo();
    expect(blocks().find((b) => b.id === id)).toMatchObject({ x: 10, y: 20 });
    ed().redo();
    expect(blocks()).toHaveLength(n);
  });

  it('only replaces the block that changed', () => {
    ed().addBlock('text');
    ed().addBlock('text');
    const [a, b] = blocks().slice(-2);
    const otherSlides = ed().project!.slides.filter((_, i) => i !== ed().slideIdx);
    ed().updateBlock(b.id, { x: 99 });
    expect(blocks().find((x) => x.id === a.id)).toBe(a);
    ed().project!.slides.filter((_, i) => i !== ed().slideIdx).forEach((s, i) => expect(s).toBe(otherSlides[i]));
  });

  it('counts a drag as one undo step', () => {
    ed().addBlock('text');
    const id = ed().selectedId!;
    const steps = ed().past.length;
    for (let x = 0; x < 20; x++) ed().updateBlock(id, { x }, `drag:${id}`);
    expect(ed().past.length).toBe(steps + 1);
  });

  it('adds, duplicates, moves and deletes slides', () => {
    const n = ed().project!.slides.length;
    ed().addSlide();
    expect(ed().project!.slides).toHaveLength(n + 1);
    ed().duplicateSlide(ed().slideIdx);
    expect(ed().project!.slides).toHaveLength(n + 2);
    const ids = ed().project!.slides.map((s) => s.id);
    ed().moveSlide(ed().slideIdx, -1);
    expect(ed().project!.slides.map((s) => s.id)).not.toEqual(ids);
    ed().deleteSlide(ed().slideIdx);
    expect(ed().project!.slides).toHaveLength(n + 1);
  });
});
