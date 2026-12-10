/**
 * Mini Studio domain model (PROJECT_SPEC §5.2).
 *
 * Everything here is plain, serializable data: no DOM handles, no class instances. That keeps
 * documents safe to snapshot for undo/redo, to patch with Immer and to export as JSON.
 *
 * Deliberate deviations from the spec's listing, agreed before implementation:
 * - `MediaAsset` is a discriminated union, so `proceduralId` / `objectUrl` are guaranteed by `type`.
 *   It also gains `posterUrl` for imported-video thumbnails.
 * - `OverlayElement` gains `fadeIn` / `fadeOut` (the Element Inspector edits them).
 * - `KeyBindingMap` values may be `null`: "Override" in the keybind recorder leaves the displaced
 *   command unbound.
 * - `SelectionState` is a union, so a selection type always comes with an id (and vice versa).
 */

// ─── Media ──────────────────────────────────────────────────────────────────────────────────────

export type MediaSourceType = 'procedural' | 'local-video';

export type ProceduralSceneId =
  | 'scene-golden-coast'
  | 'scene-neon-city'
  | 'scene-studio-voice'
  | 'scene-editorial-arch';

interface MediaAssetBase {
  id: string;
  name: string;
  /** Source length in seconds. */
  duration: number;
  width: number;
  height: number;
  /** Color used for the clip's scene strip on the timeline and in the media bin. */
  accentColor: string;
  /** Poster thumbnail (data URL or object URL) for the media bin and clip blocks. */
  posterUrl?: string;
}

export interface ProceduralMediaAsset extends MediaAssetBase {
  type: 'procedural';
  proceduralId: ProceduralSceneId;
}

export interface LocalVideoMediaAsset extends MediaAssetBase {
  type: 'local-video';
  /** Created with URL.createObjectURL; revoked on project reset or unmount. */
  objectUrl: string;
}

export type MediaAsset = ProceduralMediaAsset | LocalVideoMediaAsset;

// ─── Color grading ─────────────────────────────────────────────────────────────────────────────

export interface ColorGradeParams {
  exposure: number; // -1.0 to 1.0
  contrast: number; // -1.0 to 1.0
  saturation: number; // -1.0 to 1.0
  temperature: number; // -1.0 (cool) to 1.0 (warm)
  tint: number; // -1.0 (green) to 1.0 (magenta)
  highlights: number; // -1.0 to 1.0
  shadows: number; // -1.0 to 1.0
  vignette: number; //  0.0 to 1.0
  fade: number; //  0.0 to 0.5
}

export type ColorGradeParamKey = keyof ColorGradeParams;

export type ColorPresetCategory = 'Cinematic' | 'Editorial' | 'Broadcast' | 'Stylized' | 'Custom';

export interface ColorPreset {
  id: string;
  name: string;
  category: ColorPresetCategory;
  isCustom?: boolean;
  params: ColorGradeParams;
}

export interface ClipColorState {
  /** 'original' or a built-in / custom preset id. */
  presetId: string;
  /** Master intensity, 0.0 to 1.0: lerps from the neutral grade to the preset's values. */
  intensity: number;
  /**
   * Fine-tune offsets added on top of the intensity-scaled preset, then clamped to each
   * parameter's range. Choosing a different preset clears them (undoable).
   */
  overrides: Partial<ColorGradeParams>;
}

// ─── Timeline ───────────────────────────────────────────────────────────────────────────────────

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  /** Timeline start in seconds. */
  startTime: number;
  /** Visible duration on the timeline in seconds. */
  duration: number;
  /** In-point offset into the source media, in seconds. */
  sourceStart: number;
  color: ClipColorState;
}

export type TransitionType =
  | 'none'
  | 'cross-dissolve'
  | 'dip-to-black'
  | 'dip-to-white'
  | 'wipe-left'
  | 'zoom-blur';

export interface ClipTransition {
  id: string;
  fromClipId: string;
  toClipId: string;
  type: TransitionType;
  /** Seconds, 0.2 to 2.0, and never more than 45% of the shorter adjacent clip. */
  duration: number;
}

export type OverlayTemplateType = 'lower-third' | 'title-card' | 'callout-badge' | 'caption-bar';

export type OverlayPosition = 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-center';

export interface OverlayElement {
  id: string;
  template: OverlayTemplateType;
  startTime: number;
  duration: number;
  title: string;
  subtitle?: string;
  accentColor: string;
  position: OverlayPosition;
  /** 0.6 to 1.5 */
  scale: number;
  /** Entry animation length in seconds. */
  fadeIn: number;
  /** Exit animation length in seconds. */
  fadeOut: number;
}

/** The undoable part of the project: everything history snapshots. */
export interface TimelineDocument {
  clips: TimelineClip[];
  transitions: ClipTransition[];
  overlays: OverlayElement[];
}

// ─── Keymap ─────────────────────────────────────────────────────────────────────────────────────

export type KeymapProfileId = 'studio-default' | 'premiere-pro' | 'final-cut-pro' | 'custom';

export type BuiltInKeymapProfileId = Exclude<KeymapProfileId, 'custom'>;

export type CommandId =
  | 'playPause'
  | 'shuttleReverse'
  | 'shuttlePause'
  | 'shuttleForward'
  | 'stepBackFrame'
  | 'stepForwardFrame'
  | 'toolSelect'
  | 'toolRazor'
  | 'splitAtPlayhead'
  | 'toggleSnap'
  | 'deleteSelected'
  | 'rippleDelete'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitTimeline'
  | 'toggleBeforeAfter'
  | 'undo'
  | 'redo'
  | 'openCommandPalette'
  | 'openKeymapModal';

/**
 * Canonical combo per command, e.g. 'Mod+Shift+Z'. `null` means unbound (a binding taken over
 * with "Override" in the recorder).
 */
export type KeyBindingMap = Record<CommandId, string | null>;

/** Persisted keymap preferences. There is one Custom slot, forked from a built-in profile. */
export interface KeymapSettings {
  activeProfileId: KeymapProfileId;
  /** Bindings of the Custom profile; null until the user customizes a binding. */
  customBindings: KeyBindingMap | null;
  /** The built-in profile Custom was forked from ("Reset to Profile Defaults" returns to it). */
  customBaseProfileId: BuiltInKeymapProfileId;
}

// ─── UI ─────────────────────────────────────────────────────────────────────────────────────────

export type ActiveTool = 'select' | 'razor';

export type InspectorTab = 'presets' | 'transitions' | 'elements' | 'media';

export type SelectableType = 'clip' | 'transition' | 'overlay';

export type SelectionState = { type: null; id: null } | { type: SelectableType; id: string };
