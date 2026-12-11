import { beforeEach, describe, expect, it } from 'vitest';
import * as history from '../store/historyMiddleware';
import { createStudioStore, type StudioStoreApi } from '../store/useStudioStore';
import { deepEqual } from '../utils/deepEqual';
import { createMemoryStorage } from './memoryStorage';

type Doc = { value: number };
const eq = (a: Doc, b: Doc) => a.value === b.value;

describe('history engine', () => {
  it('records, undoes and redoes', () => {
    let h = history.createHistory<Doc>();
    h = history.recordChange(h, { value: 0 });
    h = history.recordChange(h, { value: 1 });
    const back = history.undo(h, { value: 2 }, eq);
    expect(back?.present).toEqual({ value: 1 });
    const forward = back && history.redo(back.history, back.present, eq);
    expect(forward?.present).toEqual({ value: 2 });
  });

  it('clears redo after a new change', () => {
    let h = history.recordChange(history.createHistory<Doc>(), { value: 0 });
    const step = history.undo(h, { value: 1 }, eq);
    h = history.recordChange(step?.history ?? h, { value: 0 });
    expect(history.canRedo(h)).toBe(false);
  });

  it('keeps at most 50 states', () => {
    let h = history.createHistory<Doc>();
    for (let value = 0; value < 80; value += 1) h = history.recordChange(h, { value });
    expect(h.past).toHaveLength(history.HISTORY_LIMIT);
    expect(h.past[0]).toEqual({ value: 30 });
  });

  it('coalesces a transaction into one entry holding the pre-gesture value', () => {
    let h = history.beginTransaction(history.createHistory<Doc>(), { value: 0 });
    for (let value = 1; value <= 20; value += 1) h = history.recordChange(h, { value: value - 1 });
    h = history.commitTransaction(h, { value: 20 }, eq);
    expect(h.past).toEqual([{ value: 0 }]);
    expect(history.undo(h, { value: 20 }, eq)?.present).toEqual({ value: 0 });
  });

  it('records nothing for a gesture that ends where it started', () => {
    let h = history.beginTransaction(history.createHistory<Doc>(), { value: 5 });
    h = history.commitTransaction(h, { value: 5 }, eq);
    expect(h.past).toHaveLength(0);
    expect(history.isInTransaction(h)).toBe(false);
  });

  it('only records when the outermost of nested transactions commits', () => {
    let h = history.beginTransaction(history.createHistory<Doc>(), { value: 0 });
    h = history.beginTransaction(h, { value: 3 });
    h = history.commitTransaction(h, { value: 4 }, eq);
    expect(h.past).toHaveLength(0);
    h = history.commitTransaction(h, { value: 4 }, eq);
    expect(h.past).toEqual([{ value: 0 }]);
  });

  it('undo during an open transaction reverts the whole gesture', () => {
    const h = history.beginTransaction(history.createHistory<Doc>(), { value: 1 });
    const step = history.undo(h, { value: 9 }, eq);
    expect(step?.present).toEqual({ value: 1 });
    expect(step && history.isInTransaction(step.history)).toBe(false);
  });

  it('cancel hands back the pre-gesture value', () => {
    const h = history.beginTransaction(history.createHistory<Doc>(), { value: 1 });
    expect(history.cancelTransaction(h).restore).toEqual({ value: 1 });
  });
});

describe('studio store history', () => {
  let store: StudioStoreApi;
  beforeEach(() => {
    store = createStudioStore({ storage: createMemoryStorage() });
  });
  const state = () => store.getState();
  const clip = (id: string) => state().doc.clips.find((candidate) => candidate.id === id);

  it('a color slider drag is exactly one undo step', () => {
    const initial = state().doc;
    state().beginTransaction();
    for (let step = 1; step <= 30; step += 1) {
      state().setGradeParam('clip-golden-coast', 'exposure', step / 30);
    }
    state().commitTransaction();

    expect(state().history.past).toHaveLength(1);
    expect(clip('clip-golden-coast')?.color.overrides.exposure).toBeDefined();
    state().undo();
    expect(deepEqual(state().doc, initial)).toBe(true);
  });

  it('a trim drag is one undo step, recomputed from the drag start', () => {
    const initial = state().doc;
    expect(initial.transitions).toHaveLength(1);
    state().beginTransaction();
    // Shrinking the first clip opens its seam, which drops the transition...
    state().trimClip('clip-golden-coast', 'end', 4);
    expect(state().doc.transitions).toHaveLength(0);
    // ...and dragging back closes it again, so the transition comes back.
    state().trimClip('clip-golden-coast', 'end', 6);
    expect(state().doc.transitions).toHaveLength(1);
    state().trimClip('clip-golden-coast', 'end', 5);
    state().commitTransaction();

    expect(clip('clip-golden-coast')?.duration).toBe(5);
    expect(state().history.past).toHaveLength(1);
    state().undo();
    expect(deepEqual(state().doc, initial)).toBe(true);
  });

  it('a clip drag is one undo step and cancel restores the start position', () => {
    state().beginTransaction();
    state().moveClip('clip-studio-voice', 14);
    state().moveClip('clip-studio-voice', 16);
    state().commitTransaction();
    expect(clip('clip-studio-voice')?.startTime).toBe(16);
    expect(state().history.past).toHaveLength(1);

    state().beginTransaction();
    state().moveClip('clip-studio-voice', 20);
    state().cancelTransaction();
    expect(clip('clip-studio-voice')?.startTime).toBe(16);
    expect(state().history.past).toHaveLength(1);
  });

  it('ignores playback and UI state', () => {
    state().setLastSyncedTime(4.2);
    state().toggleSnap();
    state().toggleLoop();
    state().setPxPerSecond(120);
    state().select({ type: 'clip', id: 'clip-neon-city' });
    state().openModal('keymap');
    state().setKeymapProfile('premiere-pro');
    expect(state().history.past).toHaveLength(0);
  });

  it('a no-op edit adds no history entry', () => {
    state().resetGradeParam('clip-golden-coast', 'exposure');
    state().applyPreset('clip-golden-coast', 'golden-hour');
    expect(state().history.past).toHaveLength(0);
  });

  it('undo and redo clear a selection that no longer exists', () => {
    state().splitAt(3);
    const rightId = state().doc.clips[1]?.id ?? '';
    state().select({ type: 'clip', id: rightId });
    state().undo();
    expect(state().selection).toEqual({ type: null, id: null });
    state().redo();
    expect(state().doc.clips).toHaveLength(4);
  });
});

describe('merge groups', () => {
  const merge = (key: string, now: number) => ({ key, now });

  it('collapses same-key edits within the window into one entry', () => {
    let h = history.createHistory<Doc>();
    h = history.recordChange(h, { value: 0 }, 50, merge('title', 1000));
    h = history.recordChange(h, { value: 1 }, 50, merge('title', 1300));
    h = history.recordChange(h, { value: 2 }, 50, merge('title', 2100));
    expect(h.past).toEqual([{ value: 0 }]);
  });

  it('starts a new entry for another key, after the window, or after undo', () => {
    let h = history.recordChange(history.createHistory<Doc>(), { value: 0 }, 50, merge('title', 0));
    h = history.recordChange(h, { value: 1 }, 50, merge('subtitle', 100));
    expect(h.past).toHaveLength(2);
    h = history.recordChange(h, { value: 2 }, 50, merge('subtitle', 5000));
    expect(h.past).toHaveLength(3);
    const step = history.undo(h, { value: 3 }, eq);
    h = history.recordChange(step?.history ?? h, { value: 2 }, 50, merge('subtitle', 5100));
    expect(h.past).toHaveLength(3);
    expect(h.mergeKey).toBe('subtitle');
  });

  it('is interrupted by unkeyed changes', () => {
    let h = history.recordChange(history.createHistory<Doc>(), { value: 0 }, 50, merge('title', 0));
    h = history.recordChange(h, { value: 1 });
    h = history.recordChange(h, { value: 2 }, 50, merge('title', 10));
    expect(h.past).toHaveLength(3);
  });
});

describe('studio store typing', () => {
  it('typing a title is one undo step', () => {
    const store = createStudioStore({ storage: createMemoryStorage() });
    const id = 'overlay-intro-lower-third';
    for (const title of ['M', 'My', 'My T', 'My Title']) {
      store.getState().updateOverlay(id, { title }, { mergeKey: `overlay:${id}:title` });
    }
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc.overlays[0]?.title).toBe('Mini Studio');
  });
});
