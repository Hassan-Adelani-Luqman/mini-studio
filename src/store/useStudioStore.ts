/**
 * The studio store (Zustand + Immer).
 *
 * Holds the undoable timeline document plus media, presets, keymap and UI state. Playback state
 * (current time, play/pause, shuttle speed) deliberately lives outside, in PlaybackController,
 * so 60fps playback never touches React or this store.
 *
 * Document edits all go through `commitDoc`, which normalizes the document (sorted clips, valid
 * and clamped transitions), records history, and keeps the selection pointing at something real.
 * Gesture actions (trim / move) recompute from the transaction base when a transaction is open,
 * so a drag's result depends only on the pointer position: a transition dropped when a seam opens
 * comes back if the drag returns.
 *
 * Only preferences persist (keymap, custom presets, HUD, welcome hint) under `mini-studio:v1`.
 */
import { freeze, produce, type Draft } from 'immer';
import { useStore } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createStore } from 'zustand/vanilla';
import {
  BUILT_IN_PRESETS,
  bakePresetIntoDocument,
  createCustomPreset,
  createDefaultColorState,
  offsetForValue,
  ORIGINAL_PRESET_ID,
  PRESET_NAME_MAX_LENGTH,
  parseCustomPresets,
  resolveEffectiveGrade,
} from '../data/colorPresets';
import {
  DEMO_ASSETS,
  PROCEDURAL_CLIP_DURATION,
  PROCEDURAL_CLIP_SOURCE_START,
  createDefaultDocument,
} from '../data/defaultProject';
import {
  OVERLAY_FADE_MAX,
  OVERLAY_SCALE_MAX,
  OVERLAY_SCALE_MIN,
  createOverlayFromTemplate,
} from '../data/elementTemplates';
import {
  DEFAULT_KEYMAP_SETTINGS,
  parseKeymapSettings,
  resolveBindings,
} from '../data/keymapProfiles';
import type {
  ActiveTool,
  BuiltInKeymapProfileId,
  ColorGradeParamKey,
  ColorPreset,
  InspectorTab,
  KeyBindingMap,
  KeymapProfileId,
  KeymapSettings,
  MediaAsset,
  OverlayElement,
  OverlayTemplateType,
  SelectionState,
  TimelineDocument,
  TransitionType,
} from '../types/studio';
import { deepEqual } from '../utils/deepEqual';
import { isRecord } from '../utils/guards';
import { createId } from '../utils/id';
import { clamp } from '../utils/math';
import { ceilToFrame, floorToFrame, snapToFrame } from '../utils/timecode';
import * as timeline from '../utils/timelineMath';
import * as historyEngine from './historyMiddleware';

export const STORAGE_KEY = 'mini-studio:v1';

export type ModalId = 'keymap' | 'commandPalette' | 'export' | 'resetDemo';

/** Options for discrete edits: same `mergeKey` within a second = one undo step (e.g. typing). */
export interface EditOptions {
  mergeKey?: string;
}
export type SplitOutcome = 'split' | 'no-clip' | 'too-close-to-edge';
export type OverlayPatch = Partial<
  Pick<OverlayElement, 'title' | 'subtitle' | 'accentColor' | 'position' | 'scale' | 'fadeIn' | 'fadeOut'>
>;

export const NO_SELECTION: SelectionState = Object.freeze({ type: null, id: null });

export interface StudioState {
  /** The undoable project: clips, transitions, overlays. */
  doc: TimelineDocument;
  history: historyEngine.HistoryState<TimelineDocument>;
  assets: MediaAsset[];
  customPresets: ColorPreset[];
  keymap: KeymapSettings;
  selection: SelectionState;
  activeTool: ActiveTool;
  inspectorTab: InspectorTab;
  snapEnabled: boolean;
  pxPerSecond: number;
  beforeAfter: { enabled: boolean; split: number };
  loopEnabled: boolean;
  hudEnabled: boolean;
  welcomeDismissed: boolean;
  activeModal: ModalId | null;
  /** Playhead time last synced from PlaybackController (on pause / scrub end), never per frame. */
  lastSyncedTime: number;
}

export interface StudioActions {
  undo: () => boolean;
  redo: () => boolean;
  beginTransaction: () => void;
  commitTransaction: () => void;
  /** Abandons the open gesture and restores the document to its state before the gesture. */
  cancelTransaction: () => void;

  select: (selection: SelectionState) => void;
  clearSelection: () => void;
  setActiveTool: (tool: ActiveTool) => void;
  setInspectorTab: (tab: InspectorTab) => void;

  /** Adds a clip for an asset at the end of the video track, or placed at `atTime` (drop). */
  addClipFromAsset: (assetId: string, atTime?: number) => string | null;
  splitAt: (time: number) => SplitOutcome;
  splitClipAt: (clipId: string, time: number) => SplitOutcome;
  trimClip: (clipId: string, edge: timeline.TrimEdge, time: number) => void;
  moveClip: (clipId: string, proposedStart: number) => void;
  /** Deletes the selected clip, overlay or transition. `ripple` closes the gap for clips. */
  deleteSelection: (options?: { ripple?: boolean }) => boolean;

  addOverlay: (template: OverlayTemplateType, startTime: number) => string;
  updateOverlay: (overlayId: string, patch: OverlayPatch, options?: EditOptions) => void;
  trimOverlay: (overlayId: string, edge: timeline.TrimEdge, time: number) => void;
  moveOverlay: (overlayId: string, proposedStart: number) => void;

  /** Adds (or retypes) the transition on the seam between two touching clips and selects it. */
  setSeamTransition: (fromClipId: string, toClipId: string, type: TransitionType) => string | null;
  setTransitionType: (transitionId: string, type: TransitionType) => void;
  setTransitionDuration: (transitionId: string, duration: number, options?: EditOptions) => void;
  removeTransition: (transitionId: string) => void;

  applyPreset: (clipId: string, presetId: string) => void;
  setIntensity: (clipId: string, intensity: number, options?: EditOptions) => void;
  /** Sets the effective value of one parameter by storing the offset that produces it. */
  setGradeParam: (
    clipId: string,
    key: ColorGradeParamKey,
    value: number,
    options?: EditOptions,
  ) => void;
  resetGradeParam: (clipId: string, key: ColorGradeParamKey) => void;
  resetGrade: (clipId: string) => void;
  applyGradeToAll: (sourceClipId: string) => void;
  /** Saves the clip's effective grade as a custom preset and switches the clip to it. */
  saveCustomPreset: (clipId: string, name: string) => string | null;
  /** Deletes a custom preset; clips using it (also in undo history) keep their look. */
  deleteCustomPreset: (presetId: string) => void;
  importCustomPresets: (presets: readonly ColorPreset[]) => number;

  addAsset: (asset: MediaAsset) => void;

  toggleSnap: () => void;
  setPxPerSecond: (pxPerSecond: number) => void;
  zoomStep: (direction: 1 | -1) => void;
  toggleBeforeAfter: () => void;
  setBeforeAfterSplit: (split: number) => void;
  toggleLoop: () => void;
  setHudEnabled: (enabled: boolean) => void;
  dismissWelcome: () => void;
  openModal: (modal: ModalId) => void;
  closeModal: () => void;
  setLastSyncedTime: (time: number) => void;

  setKeymapProfile: (profileId: KeymapProfileId) => void;
  /**
   * Stores edited bindings in the Custom slot and activates it. The Custom keymap is based on the
   * active profile (or `baseProfileId`, e.g. from an imported file).
   */
  setCustomBindings: (bindings: KeyBindingMap, baseProfileId?: BuiltInKeymapProfileId) => void;
  /** Leaves Custom and returns to the profile it was forked from. */
  resetKeymapToDefaults: () => void;

  /** Restores the demo timeline and clears history. Preferences are kept. */
  resetDemoProject: () => void;
}

export type StudioStore = StudioState & StudioActions;

interface PersistedPreferences {
  keymap: KeymapSettings;
  customPresets: ColorPreset[];
  hudEnabled: boolean;
  welcomeDismissed: boolean;
}

// ─── Selectors ──────────────────────────────────────────────────────────────────────────────────

let presetCache: { custom: readonly ColorPreset[]; all: readonly ColorPreset[] } | null = null;

/** Built-in + custom presets. Memoized on the custom list, so it is safe as a hook selector. */
export function selectAllPresets(state: Pick<StudioState, 'customPresets'>): readonly ColorPreset[] {
  if (presetCache?.custom !== state.customPresets) {
    presetCache = {
      custom: state.customPresets,
      all: [...BUILT_IN_PRESETS, ...state.customPresets],
    };
  }
  return presetCache.all;
}

export function selectActiveBindings(state: Pick<StudioState, 'keymap'>): Readonly<KeyBindingMap> {
  return resolveBindings(state.keymap);
}

export function selectCanUndo(state: StudioState): boolean {
  return historyEngine.canUndo(state.history);
}

export function selectCanRedo(state: StudioState): boolean {
  return historyEngine.canRedo(state.history);
}

// ─── Helpers ────────────────────────────────────────────────────────────────────────────────────

/** Deep-freezes documents in development so an accidental mutation of history throws. */
function sealDocument(doc: TimelineDocument): TimelineDocument {
  return import.meta.env.DEV ? freeze(doc, true) : doc;
}

function sanitizeSelection(selection: SelectionState, doc: TimelineDocument): SelectionState {
  if (selection.type === null) return selection;
  const pool =
    selection.type === 'clip'
      ? doc.clips
      : selection.type === 'overlay'
        ? doc.overlays
        : doc.transitions;
  return pool.some((item) => item.id === selection.id) ? selection : NO_SELECTION;
}

/** "Look", "Look 2", "Look 3"… so custom presets stay distinguishable. */
function uniquePresetName(name: string, existing: readonly ColorPreset[]): string {
  const base = name.trim().slice(0, PRESET_NAME_MAX_LENGTH - 3) || 'Custom Look';
  const taken = new Set(existing.map((preset) => preset.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let index = 2;
  while (taken.has(`${base} ${index}`.toLowerCase())) index += 1;
  return `${base} ${index}`;
}

function revokeAssetUrls(assets: readonly MediaAsset[]): void {
  if (typeof URL.revokeObjectURL !== 'function') return;
  for (const asset of assets) {
    if (asset.type === 'local-video') URL.revokeObjectURL(asset.objectUrl);
    if (asset.posterUrl?.startsWith('blob:')) URL.revokeObjectURL(asset.posterUrl);
  }
}

function createInitialProject(): Pick<
  StudioState,
  'doc' | 'history' | 'assets' | 'selection' | 'activeTool' | 'beforeAfter' | 'activeModal' | 'lastSyncedTime'
> {
  return {
    doc: sealDocument(createDefaultDocument()),
    history: historyEngine.createHistory<TimelineDocument>(),
    assets: [...DEMO_ASSETS],
    selection: NO_SELECTION,
    activeTool: 'select',
    beforeAfter: { enabled: false, split: 0.5 },
    activeModal: null,
    lastSyncedTime: 0,
  };
}

function sanitizePreferences(value: unknown): Partial<PersistedPreferences> {
  if (!isRecord(value)) return {};
  const result: Partial<PersistedPreferences> = {};
  const keymap = parseKeymapSettings(value.keymap);
  if (keymap) result.keymap = keymap;
  const presets = parseCustomPresets(value.customPresets);
  if (presets) {
    const seen = new Set(BUILT_IN_PRESETS.map((preset) => preset.id));
    result.customPresets = presets.filter((preset) => !seen.has(preset.id) && seen.add(preset.id));
  }
  if (typeof value.hudEnabled === 'boolean') result.hudEnabled = value.hudEnabled;
  if (typeof value.welcomeDismissed === 'boolean') result.welcomeDismissed = value.welcomeDismissed;
  return result;
}

/** Skips writes whose value has not changed, and never lets a storage error escape. */
function guardedStorage(getStorage: () => StateStorage): StateStorage {
  const lastWritten = new Map<string, string>();
  return {
    getItem: (name) => {
      try {
        return getStorage().getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      if (lastWritten.get(name) === value) return;
      try {
        void getStorage().setItem(name, value);
        lastWritten.set(name, value);
      } catch {
        // Quota exceeded or storage disabled: preferences just won't persist this session.
      }
    },
    removeItem: (name) => {
      lastWritten.delete(name);
      try {
        void getStorage().removeItem(name);
      } catch {
        // Nothing to clean up if storage is unavailable.
      }
    },
  };
}

// ─── Store ──────────────────────────────────────────────────────────────────────────────────────

export interface StudioStoreOptions {
  /** Storage for persisted preferences. Defaults to localStorage; tests pass an in-memory one. */
  storage?: StateStorage;
}

export function createStudioStore(options: StudioStoreOptions = {}) {
  return createStore<StudioStore>()(
    persist(
      immer((set, get) => {
        /** Single entry point for document changes: normalize, record history, fix selection. */
        const commitDoc = (next: TimelineDocument, options: EditOptions = {}): void => {
          const { doc, history, selection } = get();
          const normalized = sealDocument(timeline.normalizeDocument(next));
          const nextSelection = sanitizeSelection(selection, normalized);
          if (historyEngine.isInTransaction(history)) {
            set({ doc: normalized, selection: nextSelection });
            return;
          }
          if (deepEqual(doc, normalized)) return;
          const merge = options.mergeKey ? { key: options.mergeKey, now: Date.now() } : undefined;
          set({
            doc: normalized,
            history: historyEngine.recordChange(history, doc, historyEngine.HISTORY_LIMIT, merge),
            selection: nextSelection,
          });
        };

        const editDoc = (
          recipe: (draft: Draft<TimelineDocument>) => void,
          options?: EditOptions,
        ): void => {
          commitDoc(produce(get().doc, recipe), options);
        };

        /** The document a gesture recomputes from: the transaction base while one is open. */
        const gestureBase = (): TimelineDocument => get().history.transactionBase ?? get().doc;

        const sourceDurationFor = (assetId: string): number =>
          get().assets.find((asset) => asset.id === assetId)?.duration ?? Number.POSITIVE_INFINITY;

        const applySplit = (result: timeline.SplitResult): SplitOutcome => {
          if (!result.ok) return result.reason;
          commitDoc(result.doc);
          return 'split';
        };

        const selectItem = (selection: SelectionState): void => {
          set((state) => {
            state.selection = selection;
            if (selection.type === 'transition') state.inspectorTab = 'transitions';
            else if (selection.type === 'overlay') state.inspectorTab = 'elements';
            else if (selection.type === 'clip' && state.inspectorTab !== 'media') {
              state.inspectorTab = 'presets';
            }
          });
        };

        return {
          ...createInitialProject(),
          customPresets: [],
          keymap: DEFAULT_KEYMAP_SETTINGS,
          inspectorTab: 'presets',
          snapEnabled: true,
          pxPerSecond: timeline.ZOOM_DEFAULT,
          loopEnabled: false,
          hudEnabled: true,
          welcomeDismissed: false,

          // ── History ──────────────────────────────────────────────────────────────────────────
          undo: () => {
            const { history, doc, selection } = get();
            const step = historyEngine.undo(history, doc, deepEqual);
            if (!step) {
              set({ history: historyEngine.commitAllTransactions(history, doc, deepEqual) });
              return false;
            }
            set({
              history: step.history,
              doc: step.present,
              selection: sanitizeSelection(selection, step.present),
            });
            return true;
          },
          redo: () => {
            const { history, doc, selection } = get();
            const step = historyEngine.redo(history, doc, deepEqual);
            if (!step) return false;
            set({
              history: step.history,
              doc: step.present,
              selection: sanitizeSelection(selection, step.present),
            });
            return true;
          },
          beginTransaction: () => {
            set({ history: historyEngine.beginTransaction(get().history, get().doc) });
          },
          commitTransaction: () => {
            set({ history: historyEngine.commitTransaction(get().history, get().doc, deepEqual) });
          },
          cancelTransaction: () => {
            const { history: next, restore } = historyEngine.cancelTransaction(get().history);
            const doc = restore ?? get().doc;
            set({ history: next, doc, selection: sanitizeSelection(get().selection, doc) });
          },

          // ── Selection & tools ────────────────────────────────────────────────────────────────
          select: selectItem,
          clearSelection: () => set({ selection: NO_SELECTION }),
          setActiveTool: (tool) => set({ activeTool: tool }),
          setInspectorTab: (tab) => set({ inspectorTab: tab }),

          // ── Clips ────────────────────────────────────────────────────────────────────────────
          addClipFromAsset: (assetId, atTime) => {
            const asset = get().assets.find((candidate) => candidate.id === assetId);
            if (!asset) return null;
            const { doc } = get();
            const isProcedural = asset.type === 'procedural';
            const fullLength = floorToFrame(asset.duration) || asset.duration;
            const id = createId('clip');
            const appended = [
              ...doc.clips,
              {
                id,
                assetId: asset.id,
                name: asset.name,
                startTime: ceilToFrame(timeline.getVideoTrackEnd(doc.clips)),
                duration: isProcedural ? PROCEDURAL_CLIP_DURATION : fullLength,
                sourceStart: isProcedural ? PROCEDURAL_CLIP_SOURCE_START : 0,
                color: createDefaultColorState(),
              },
            ];
            // A drop places the new clip like a drag would: into a gap, or inserted before / after.
            commitDoc({
              ...doc,
              clips: atTime === undefined ? appended : timeline.moveClip(appended, id, atTime),
            });
            selectItem({ type: 'clip', id });
            return id;
          },
          splitAt: (time) => applySplit(timeline.splitAtTime(get().doc, time, createId('clip'))),
          splitClipAt: (clipId, time) =>
            applySplit(timeline.splitClipInDocument(get().doc, clipId, time, createId('clip'))),
          trimClip: (clipId, edge, time) => {
            const base = gestureBase();
            const clip = base.clips.find((candidate) => candidate.id === clipId);
            if (!clip) return;
            const trimmed = timeline.trimClip(clip, edge, time, sourceDurationFor(clip.assetId), base.clips);
            commitDoc({
              ...base,
              clips: base.clips.map((candidate) => (candidate.id === clipId ? trimmed : candidate)),
            });
          },
          moveClip: (clipId, proposedStart) => {
            const base = gestureBase();
            commitDoc({ ...base, clips: timeline.moveClip(base.clips, clipId, proposedStart) });
          },
          deleteSelection: (options = {}) => {
            const { selection, doc } = get();
            if (selection.type === null) return false;
            if (selection.type === 'clip') {
              commitDoc(
                options.ripple
                  ? timeline.rippleDeleteClip(doc, selection.id)
                  : timeline.deleteClip(doc, selection.id),
              );
            } else if (selection.type === 'overlay') {
              commitDoc({ ...doc, overlays: doc.overlays.filter((item) => item.id !== selection.id) });
            } else {
              commitDoc({
                ...doc,
                transitions: doc.transitions.filter((item) => item.id !== selection.id),
              });
            }
            set({ selection: NO_SELECTION });
            return true;
          },

          // ── Overlays ─────────────────────────────────────────────────────────────────────────
          addOverlay: (template, startTime) => {
            const id = createId('overlay');
            const { doc } = get();
            commitDoc({
              ...doc,
              overlays: [...doc.overlays, createOverlayFromTemplate(template, snapToFrame(startTime), id)],
            });
            selectItem({ type: 'overlay', id });
            return id;
          },
          updateOverlay: (overlayId, patch, options) => {
            editDoc((draft) => {
              const overlay = draft.overlays.find((item) => item.id === overlayId);
              if (!overlay) return;
              if (patch.title !== undefined) overlay.title = patch.title.slice(0, 80);
              if (patch.subtitle !== undefined) overlay.subtitle = patch.subtitle.slice(0, 120);
              if (patch.accentColor !== undefined) overlay.accentColor = patch.accentColor;
              if (patch.position !== undefined) overlay.position = patch.position;
              if (patch.scale !== undefined) {
                overlay.scale = clamp(patch.scale, OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX);
              }
              if (patch.fadeIn !== undefined) overlay.fadeIn = clamp(patch.fadeIn, 0, OVERLAY_FADE_MAX);
              if (patch.fadeOut !== undefined) overlay.fadeOut = clamp(patch.fadeOut, 0, OVERLAY_FADE_MAX);
            }, options);
          },
          trimOverlay: (overlayId, edge, time) => {
            const base = gestureBase();
            commitDoc({
              ...base,
              overlays: base.overlays.map((item) =>
                item.id === overlayId ? timeline.trimOverlay(item, edge, time) : item,
              ),
            });
          },
          moveOverlay: (overlayId, proposedStart) => {
            const base = gestureBase();
            commitDoc({
              ...base,
              overlays: base.overlays.map((item) =>
                item.id === overlayId ? timeline.moveOverlay(item, proposedStart) : item,
              ),
            });
          },

          // ── Transitions ──────────────────────────────────────────────────────────────────────
          setSeamTransition: (fromClipId, toClipId, type) => {
            const { doc } = get();
            const from = doc.clips.find((clip) => clip.id === fromClipId);
            const to = doc.clips.find((clip) => clip.id === toClipId);
            if (!from || !to || !timeline.isSeam(from, to)) return null;

            const existing = doc.transitions.find(
              (item) => item.fromClipId === fromClipId && item.toClipId === toClipId,
            );
            const id = existing?.id ?? createId('transition');
            if (existing) {
              editDoc((draft) => {
                const transition = draft.transitions.find((item) => item.id === id);
                if (transition) transition.type = type;
              });
            } else {
              commitDoc({
                ...doc,
                transitions: [
                  ...doc.transitions,
                  {
                    id,
                    fromClipId,
                    toClipId,
                    type,
                    duration: timeline.clampTransitionDuration(
                      timeline.TRANSITION_DEFAULT_DURATION,
                      from,
                      to,
                    ),
                  },
                ],
              });
            }
            selectItem({ type: 'transition', id });
            return id;
          },
          setTransitionType: (transitionId, type) => {
            editDoc((draft) => {
              const transition = draft.transitions.find((item) => item.id === transitionId);
              if (transition) transition.type = type;
            });
          },
          setTransitionDuration: (transitionId, duration, options) => {
            editDoc((draft) => {
              const transition = draft.transitions.find((item) => item.id === transitionId);
              const from = draft.clips.find((clip) => clip.id === transition?.fromClipId);
              const to = draft.clips.find((clip) => clip.id === transition?.toClipId);
              if (transition && from && to) {
                transition.duration = timeline.clampTransitionDuration(duration, from, to);
              }
            }, options);
          },
          removeTransition: (transitionId) => {
            const { doc } = get();
            commitDoc({ ...doc, transitions: doc.transitions.filter((item) => item.id !== transitionId) });
          },

          // ── Color ───────────────────────────────────────────────────────────────────────────
          applyPreset: (clipId, presetId) => {
            editDoc((draft) => {
              const clip = draft.clips.find((item) => item.id === clipId);
              if (!clip || clip.color.presetId === presetId) return;
              const intensity = clip.color.presetId === ORIGINAL_PRESET_ID ? 1 : clip.color.intensity;
              clip.color = { presetId, intensity, overrides: {} };
            });
          },
          setIntensity: (clipId, intensity, options) => {
            editDoc((draft) => {
              const clip = draft.clips.find((item) => item.id === clipId);
              if (clip) clip.color.intensity = clamp(intensity, 0, 1);
            }, options);
          },
          setGradeParam: (clipId, key, value, options) => {
            const presets = selectAllPresets(get());
            editDoc((draft) => {
              const clip = draft.clips.find((item) => item.id === clipId);
              if (!clip) return;
              const offset = offsetForValue(clip.color, presets, key, value);
              if (Math.abs(offset) < 1e-6) delete clip.color.overrides[key];
              else clip.color.overrides[key] = offset;
            }, options);
          },
          resetGradeParam: (clipId, key) => {
            editDoc((draft) => {
              const clip = draft.clips.find((item) => item.id === clipId);
              if (clip) delete clip.color.overrides[key];
            });
          },
          resetGrade: (clipId) => {
            editDoc((draft) => {
              const clip = draft.clips.find((item) => item.id === clipId);
              if (clip) clip.color = createDefaultColorState();
            });
          },
          applyGradeToAll: (sourceClipId) => {
            const source = get().doc.clips.find((clip) => clip.id === sourceClipId);
            if (!source) return;
            editDoc((draft) => {
              for (const clip of draft.clips) {
                clip.color = { ...source.color, overrides: { ...source.color.overrides } };
              }
            });
          },
          saveCustomPreset: (clipId, name) => {
            const state = get();
            const clip = state.doc.clips.find((item) => item.id === clipId);
            if (!clip) return null;
            const preset = createCustomPreset(
              createId('preset'),
              uniquePresetName(name, state.customPresets),
              resolveEffectiveGrade(clip.color, selectAllPresets(state)),
            );
            set({ customPresets: [...state.customPresets, preset] });
            editDoc((draft) => {
              const target = draft.clips.find((item) => item.id === clipId);
              if (target) target.color = { presetId: preset.id, intensity: 1, overrides: {} };
            });
            return preset.id;
          },
          deleteCustomPreset: (presetId) => {
            const { customPresets, doc, history } = get();
            const preset = customPresets.find((item) => item.id === presetId);
            if (!preset) return;
            const bake = (target: TimelineDocument) =>
              sealDocument(bakePresetIntoDocument(target, preset));
            set({
              customPresets: customPresets.filter((item) => item.id !== presetId),
              doc: bake(doc),
              history: {
                ...history,
                past: history.past.map(bake),
                future: history.future.map(bake),
                transactionBase: history.transactionBase ? bake(history.transactionBase) : null,
              },
            });
          },
          importCustomPresets: (presets) => {
            const existing = get().customPresets;
            const takenIds = new Set([...BUILT_IN_PRESETS, ...existing].map((preset) => preset.id));
            const added: ColorPreset[] = [];
            for (const preset of presets) {
              const duplicate = existing.some(
                (item) =>
                  item.id === preset.id &&
                  item.name === preset.name &&
                  deepEqual(item.params, preset.params),
              );
              if (duplicate) continue;
              const id = takenIds.has(preset.id) ? createId('preset') : preset.id;
              takenIds.add(id);
              added.push(createCustomPreset(id, preset.name, preset.params));
            }
            if (added.length > 0) set({ customPresets: [...existing, ...added] });
            return added.length;
          },

          // ── Media ────────────────────────────────────────────────────────────────────────────
          addAsset: (asset) => set({ assets: [...get().assets, asset] }),

          // ── View ─────────────────────────────────────────────────────────────────────────────
          toggleSnap: () => set({ snapEnabled: !get().snapEnabled }),
          setPxPerSecond: (pxPerSecond) =>
            set({ pxPerSecond: clamp(pxPerSecond, timeline.ZOOM_FIT_MIN, timeline.ZOOM_MAX) }),
          zoomStep: (direction) => set({ pxPerSecond: timeline.stepZoom(get().pxPerSecond, direction) }),
          toggleBeforeAfter: () =>
            set((state) => {
              state.beforeAfter.enabled = !state.beforeAfter.enabled;
            }),
          setBeforeAfterSplit: (split) =>
            set((state) => {
              state.beforeAfter.split = clamp(split, 0.02, 0.98);
            }),
          toggleLoop: () => set({ loopEnabled: !get().loopEnabled }),
          setHudEnabled: (enabled) => set({ hudEnabled: enabled }),
          dismissWelcome: () => set({ welcomeDismissed: true }),
          openModal: (modal) => set({ activeModal: modal }),
          closeModal: () => set({ activeModal: null }),
          setLastSyncedTime: (time) => set({ lastSyncedTime: Math.max(0, time) }),

          // ── Keymap ───────────────────────────────────────────────────────────────────────────
          setKeymapProfile: (profileId) => {
            const { keymap } = get();
            if (profileId === keymap.activeProfileId) return;
            if (profileId === 'custom' && !keymap.customBindings) return;
            set({ keymap: { ...keymap, activeProfileId: profileId } });
          },
          setCustomBindings: (bindings, baseProfileId) => {
            const { keymap } = get();
            set({
              keymap: {
                activeProfileId: 'custom',
                customBindings: { ...bindings },
                customBaseProfileId:
                  baseProfileId ??
                  (keymap.activeProfileId === 'custom' ? keymap.customBaseProfileId : keymap.activeProfileId),
              },
            });
          },
          resetKeymapToDefaults: () => {
            const { keymap } = get();
            if (keymap.activeProfileId !== 'custom') return;
            set({
              keymap: {
                activeProfileId: keymap.customBaseProfileId,
                customBindings: null,
                customBaseProfileId: keymap.customBaseProfileId,
              },
            });
          },

          // ── Project ──────────────────────────────────────────────────────────────────────────
          resetDemoProject: () => {
            revokeAssetUrls(get().assets);
            set(createInitialProject());
          },
        };
      }),
      {
        name: STORAGE_KEY,
        version: 1,
        storage: createJSONStorage(() => guardedStorage(() => options.storage ?? window.localStorage)),
        partialize: (state): PersistedPreferences => ({
          keymap: state.keymap,
          customPresets: state.customPresets,
          hudEnabled: state.hudEnabled,
          welcomeDismissed: state.welcomeDismissed,
        }),
        merge: (persisted, current) => ({ ...current, ...sanitizePreferences(persisted) }),
      },
    ),
  );
}

export type StudioStoreApi = ReturnType<typeof createStudioStore>;

/** The app-wide store. Engine code reads it with `studioStore.getState()` (no React involved). */
export const studioStore: StudioStoreApi = createStudioStore();

/** React binding. Select narrowly; selectors must return stable references (see selectAllPresets). */
export function useStudioStore<T>(selector: (state: StudioStore) => T): T {
  return useStore(studioStore, selector);
}
