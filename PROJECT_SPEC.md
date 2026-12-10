# PROJECT SPECIFICATION: Mini Studio — Browser Video Editor, Preset Engine & Keymap Playground

## 1. Executive Summary & Engineering Intent

### 1.1 Purpose
Build **Mini Studio**, a high-craft, zero-jank, browser-based video editor prototype engineered specifically to demonstrate product-minded frontend engineering aligned with modern AI creative suites (specifically **ElevenLabs Studio**).

Rather than building a bloated clone of a full NLE, this application focuses deeply on four high-craft surfaces:
1. **Curated Color Grading Presets + Progressive Disclosure:** One-click visual looks with a single master Intensity slider, hiding 8 fine-tune controls behind an expandable drawer—plus custom preset creation and before/after split comparison.
2. **Real-Time Clip Transitions:** Clickable transition badges between adjacent clips rendered at 60fps via a GPU-accelerated WebGL2 compositor (with automatic Canvas 2D fallback).
3. **Interactive Elements Library:** Draggable and one-click insertable motion/text overlay elements placed on a dedicated Overlay Track above the video track.
4. **One-Step Keymap Migration Engine:** Instant switching between **Studio Default**, **Premiere Pro**, and **Final Cut Pro** keyboard shortcuts—complete with a live diff modal, custom keybind recording, conflict detection, browser-shortcut safety warnings, an interactive Command Palette, and an on-screen Keystroke HUD.

### 1.2 Core Engineering Standard
- **Zero-Friction First Impression:** The application MUST load in under 1 second with a pre-populated 3-clip timeline, an active transition, and an overlay element ready to play immediately—with **zero login, zero backend, and zero broken external video URLs**.
- **60fps Playback Discipline:** The rendering and playback loop MUST be strictly decoupled from React's render cycle. React manages declarative UI and user mutations; a dedicated imperative `RenderEngine` + `PlaybackController` drives the canvas via `requestAnimationFrame`.
- **Pro-Tool Polish:** Studio-grade dark monochrome aesthetic, `tabular-nums` timecodes, keyboard focus isolation (shortcuts never hijack typing in form inputs), and undo/redo history with pointer-drag coalescing.

---

## 2. Tech Stack & Constraints

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework** | React 19 + TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) | Industry-standard reactive UI with maximum type safety. |
| **Build Tool** | Vite 6 | Fast HMR, clean ESM bundling, zero-config Vercel deployment. |
| **Styling** | Tailwind CSS v4 (or v3.4+) | Utility-first styling with crisp custom studio design tokens. |
| **State Management** | Zustand + Immer (`zustand`, `immer`) | Direct synchronous state reads (`useStore.getState()`) inside `requestAnimationFrame` without React re-renders. |
| **Rendering Engine** | Native WebGL2 Fragment Shaders + Canvas 2D Overlay Compositor (with full Canvas 2D fallback) | Deterministic 60fps color grading and clip transitions with zero third-party rendering bloat. |
| **Icons** | `lucide-react` | Crisp, consistent 1.5px stroke studio iconography. |
| **Testing** | Vitest + `@testing-library/react` | Fast unit tests for timeline math, keymap conflict resolution, preset interpolation, and history coalescing. |
| **Deployment** | Static SPA (Vercel / Netlify) | Zero server dependencies; 100% client-side execution. |

**Strict Prohibitions:**
- Do NOT use `any` anywhere in TypeScript source files.
- Do NOT pull in heavy FFmpeg WASM binaries (keeps initial load fast and avoids `SharedArrayBuffer` / COOP-COEP header friction).
- Do NOT rely on hotlinked external MP4 URLs that can fail due to CORS or link rot.
- Do NOT trigger React state updates on every frame (`60Hz`) during playback.

---

## 3. Functional Requirements (FR)

### FR-1: Media Source Engine (Instant Demo + Local Import)
1. **Built-In Zero-CORS Procedural Demo Clips:**
   - Provide **4 deterministic, visually rich synthetic demo video sources** rendered dynamically onto offscreen canvases (so `texImage2D` never triggers tainted-canvas CORS errors and bundle size stays tiny):
     1. `scene-golden-coast`: Animated sunset horizon with warm light gradient, drifting volumetric clouds, shimmering water reflections, and gentle camera pan.
     2. `scene-neon-city`: Cyberpunk rain/bokeh night scene with glowing cyan/magenta depth orbs, grid perspective lines, and subtle pulse motion.
     3. `scene-studio-voice`: Minimalist creator studio backdrop with dynamic animated audio waveform rings, soft key-light vignette, and floating depth particles.
     4. `scene-editorial-arch`: High-contrast monochrome/warm architectural light-and-shadow play with smooth geometric parallax.
   - Each procedural source exposes a clean unified interface: `renderFrame(ctx, timeInClipSec, width, height)` so it behaves identically to a decoded video frame.
2. **Local User Video Import:**
   - Support drag-and-drop onto the viewport/media bin or a file picker (`accept="video/mp4,video/webm,video/quicktime"`).
   - Load via `URL.createObjectURL(file)`, inspect real duration and aspect ratio via an offscreen `HTMLVideoElement`, generate a poster thumbnail, and allow inserting onto the main video track.
   - Cleanly revoke object URLs on project reset or unmount.

### FR-2: Multi-Track Timeline & Playback Engine
1. **Tracks:**
   - **Track 1 (Main Video Track):** Contiguous/positioned sequence of video clips (`Clip[]`) with transitions between adjacent clips.
   - **Track 2 (Overlay Elements Track):** Positioned overlay elements (`OverlayElement[]`) spanning arbitrary start/end timestamps above the video track.
2. **Playback & Transport:**
   - Play/Pause (`Space`), Step Forward/Backward 1 frame at 30fps (`ArrowRight` / `ArrowLeft`).
   - **J / K / L Shuttle Controls:** Pressing `L` plays forward (`1x` -> `2x` -> `4x` on repeated presses); `K` pauses; `J` shuttles in reverse (`-1x` -> `-2x` -> `-4x`). Display current shuttle speed badge in the transport bar when `speed !== 1`.
   - Scrubbable Time Ruler and draggable Playhead needle with crisp `MM:SS:FF` (30fps) timecode readout.
   - Loop toggle and Jump to Start / End buttons.
3. **Editing Operations:**
   - **Tool Modes:** Selection Tool (`V` / `A`) and Razor/Blade Tool (`C` / `B`). Clicking a clip while Razor Tool is active splits the clip at the clicked timestamp.
   - **Instant Split at Playhead:** Splits whichever clip (or selected clip) intersects the playhead into two independent clips, preserving color grade settings and adjusting `sourceStart` / `duration` accurately.
   - **Edge Trimming:** Drag left or right edge handles on any video clip or overlay element to adjust `startTime`, `sourceStart`, and `duration` (enforcing minimum duration of `0.5s` and clamping to source media bounds).
   - **Drag-to-Reorder / Reposition:** Drag video clips horizontally to reorder or shift; drag overlay elements freely along the Overlay Track.
   - **Magnetic Snapping:** When snapping is enabled, dragged clip edges and playhead snap within an `8px` pixel threshold to the playhead, timeline start (`0s`), and adjacent clip/overlay boundaries—displaying a subtle vertical cyan snap guide line.
   - **Delete vs. Ripple Delete:** Standard Delete removes the selected clip leaving a gap (or black frame); Ripple Delete removes the clip and shifts all subsequent clips on that track leftward to close the gap (also clearing any orphaned transitions).
   - **Timeline Zoom & Fit-to-View:** Zoom slider + keyboard shortcuts scaling pixels-per-second (`20 px/s` to `200 px/s`), plus Fit-to-View calculating exact zoom to fit total timeline duration cleanly in the visible track container.

### FR-3: GPU-Accelerated Color Grading & Smart Presets System
1. **Grade Parameter Vector (`ColorGradeParams`):**
   - `exposure`: `-1.0` to `+1.0` (default `0`)
   - `contrast`: `-1.0` to `+1.0` (default `0`)
   - `saturation`: `-1.0` to `+1.0` (default `0`)
   - `temperature`: `-1.0` (cool) to `+1.0` (warm) (default `0`)
   - `tint`: `-1.0` (green) to `+1.0` (magenta) (default `0`)
   - `highlights`: `-1.0` to `+1.0` (default `0`)
   - `shadows`: `-1.0` to `+1.0` (default `0`)
   - `vignette`: `0.0` to `1.0` (default `0`)
   - `fade`: `0.0` to `0.5` (lifted matte blacks, default `0`)
2. **Curated Built-In Presets (8 Presets):**
   - `original` (Neutral)
   - `cinema-teal-orange` (Teal & Orange Cinema)
   - `golden-hour` (Warm Golden Hour)
   - `noir-mono` (High-Contrast Noir)
   - `muted-editorial` (Matte Editorial Film)
   - `crisp-broadcast` (Clean Tech Broadcast)
   - `kodak-warm` (2383 Warm Print)
   - `cyber-cool` (Cool Neon Contrast)
3. **Smart Preset UX (Progressive Disclosure):**
   - Display presets as a 2-column visual card grid where each card renders a **live preview thumbnail** of the currently selected clip graded with that preset.
   - **Master Intensity Slider (`0%` – `100%`):** Linearly interpolates (`lerp`) between neutral `DEFAULT_GRADE` and the active preset's target values: `effectiveParam = neutral + (target - neutral) * intensity`.
   - **Collapsible "Fine-Tune Controls" Accordion:** Collapsed by default to keep the interface clean. Expanding reveals individual sliders for all 9 parameters with double-click-to-reset on every slider and a "Reset Grade" button.
   - **Apply to All Clips:** One-click button to copy the active clip's grade/preset across all clips on the timeline.
   - **Custom Presets:** Users who tweak controls can click **"Save as Preset"**, name it, persist it to `localStorage`, and delete or export/import custom presets as JSON.
4. **Before / After Split-View Comparison:**
   - Toggleable via toolbar button or keyboard shortcut (`Shift+B`).
   - Renders raw ungraded footage on the left half of the viewport and graded footage on the right half, separated by a draggable vertical handle labeled `RAW` / `GRADED`.

### FR-4: Real-Time Transitions Engine
1. **Transition Types:**
   - `none` (Hard Cut)
   - `cross-dissolve` (Smooth alpha crossfade)
   - `dip-to-black` (Fade out to `#000000`, fade in)
   - `dip-to-white` (Fade out to `#FFFFFF`, fade in)
   - `wipe-left` (Crisp horizontal directional wipe with soft 3% feathered edge)
   - `zoom-blur` (Subtle punch-in scale + crossfade transition)
2. **Timeline & Inspector UX:**
   - Whenever two video clips are contiguous (or within `0.05s` of each other), render a small interactive **Transition Badge** (`+` or active transition icon) right on the seam between them.
   - Clicking the seam badge selects that transition and opens the **Transitions Inspector** (type picker with animated hover previews + duration slider `0.2s` to `2.0s`, automatically clamped to `<= 45%` of the shorter adjacent clip's duration).
   - Transition rendering computes exact normalized progress `t ∈ [0, 1]` centered on the cut seam (or overlapping outgoing tail + incoming head) and blends Frame A and Frame B directly in the compositor at 60fps.

### FR-5: Elements Library & Overlay Track
1. **Built-In Element Templates (4 Categories):**
   - **Lower Third:** Clean editorial name/role banner with animated slide-in/fade-out and accent bar.
   - **Title Card:** Centered bold typographic headline + subtitle with subtle scale-in easing.
   - **Callout Badge:** Floating pill tag (e.g., `"AI VOICE ENABLED"`, `"4K HDR"`) with icon dot and corner placement.
   - **Caption Bar:** Studio-style karaoke/subtitle pill centered at the lower safe margin.
2. **Workflow:**
   - Users can click **"Add at Playhead"** or drag an element card from the **Elements Library** tab directly onto the Overlay Track.
   - Selecting an overlay element opens its **Element Inspector**: editable primary/secondary text, accent color picker, position preset (`Top-Left`, `Top-Right`, `Center`, `Bottom-Left`, `Bottom-Center`), scale slider, and fade-in/out duration.
   - Overlays composite cleanly onto the final preview canvas in real time with smooth cubic ease-out entry/exit animations.

### FR-6: One-Step Keymap Migration & Shortcut Engine (Centerpiece Feature)
1. **Built-In Keymap Profiles:**
   - `studio-default` (**Studio Default**)
   - `premiere-pro` (**Premiere Pro**)
   - `final-cut-pro` (**Final Cut Pro**)
   - `custom` (**Custom** — automatically activated or forked when a user customizes any binding)
2. **Exact Shortcut Matrix (Verified Zero Intra-Profile Collisions):**

| Command ID | Action Label | Studio Default | Premiere Pro | Final Cut Pro |
| :--- | :--- | :--- | :--- | :--- |
| `playPause` | Play / Pause | `Space` | `Space` | `Space` |
| `shuttleReverse` | Shuttle Reverse (J) | `J` | `J` | `J` |
| `shuttlePause` | Shuttle Pause (K) | `K` | `K` | `K` |
| `shuttleForward` | Shuttle Forward (L) | `L` | `L` | `L` |
| `stepBackFrame` | Step Back 1 Frame | `ArrowLeft` | `ArrowLeft` | `ArrowLeft` |
| `stepForwardFrame` | Step Forward 1 Frame | `ArrowRight` | `ArrowRight` | `ArrowRight` |
| `toolSelect` | Selection Tool | `V` | `V` | `A` |
| `toolRazor` | Razor / Blade Tool | `C` | `C` | `B` |
| `splitAtPlayhead` | Split Clip at Playhead | `S` | `Mod+K` | `Mod+B` |
| `toggleSnap` | Toggle Magnetic Snapping | `N` | `S` | `N` |
| `deleteSelected` | Delete Selected | `Backspace` | `Backspace` | `Backspace` |
| `rippleDelete` | Ripple Delete Clip | `Shift+Backspace` | `Shift+Backspace` | `Alt+Backspace` |
| `zoomIn` | Zoom Timeline In | `=` | `=` | `Mod+=` |
| `zoomOut` | Zoom Timeline Out | `-` | `-` | `Mod+-` |
| `fitTimeline` | Fit Timeline to View | `Shift+Z` | `\` | `Shift+Z` |
| `toggleBeforeAfter` | Toggle Raw / Graded Split | `Shift+B` | `Shift+B` | `Shift+B` |
| `undo` | Undo | `Mod+Z` | `Mod+Z` | `Mod+Z` |
| `redo` | Redo | `Mod+Shift+Z` | `Mod+Shift+Z` | `Mod+Shift+Z` |
| `openCommandPalette` | Command Palette | `Mod+Shift+P` | `Mod+Shift+P` | `Mod+Shift+P` |
| `openKeymapModal` | Keymap Settings & Migration | `Shift+?` | `Shift+?` | `Shift+?` |

*(Note: `Mod` resolves automatically to `⌘` / `metaKey` on macOS and `Ctrl` / `ctrlKey` on Windows/Linux.)*

3. **One-Step Migration UX:**
   - Top toolbar includes a prominent **Keymap Profile Pill** (e.g., `⌨ Keymap: Studio Default ▾`).
   - Switching profiles immediately applies the new bindings AND displays a non-blocking toast (`"Switched to Premiere Pro keymap — 5 shortcuts updated"`) with a **"View Diff"** button.
   - Inside the **Keymap Migration Modal**, show:
     - 1-click profile cards (`Studio Default`, `Premiere Pro`, `Final Cut Pro`) with a visual **Diff Table** highlighting changed keys (old key struck through -> new key highlighted).
     - **Interactive Keybind Recorder:** Click any shortcut row to record a new key combo.
     - **Conflict Detection:** If the pressed combo is already assigned to another command, show an inline warning banner with **"Swap Bindings"**, **"Override"**, or **"Cancel"**.
     - **Browser-Reserved Guard:** Warn immediately if the user attempts to bind browser-protected shortcuts (`Mod+W`, `Mod+T`, `Mod+N`, `Mod+Q`, `Mod+R`).
     - **Export / Import JSON** + **"Reset to Profile Defaults"**.
4. **On-Screen Keystroke HUD (Toggleable, On by Default):**
   - Floating glassmorphic pill at the bottom-center of the video preview canvas that appears for `1.4s` whenever a shortcut executes, showing formatted keycaps + action name + active profile tag (e.g., `[⌘] [K]  Split Clip at Playhead  •  Premiere Pro`).
5. **Command Palette (`Mod+Shift+P`):**
   - Fast fuzzy-searchable modal listing all commands, color presets, and actions—always rendering the **live shortcut badge** from the currently active keymap profile.

### FR-7: History Engine (Undo / Redo with Drag Coalescing)
1. Support up to **50 history states** for timeline, color grading, transition, and overlay mutations.
2. **Drag Coalescing:** Continuous interactions (dragging a color slider, trimming a clip edge, dragging a clip) MUST call `beginTransaction()` on `pointerdown` and `commitTransaction()` on `pointerup` so the entire drag collapses into **one single undo step**.
3. Playback state (`currentTime`, `isPlaying`, `shuttleSpeed`) and ephemeral UI state (hover, modal open) MUST NOT pollute the undo history stack.

### FR-8: Persistence & Client-Side Export
1. **Auto-Save:** Persist active keymap profile, custom keybinds, and custom color presets to `localStorage` under a versioned key (`mini-studio:v1`). Include a **"Reset Demo Project"** action in the top bar.
2. **Export Modal:**
   - **Snapshot PNG:** Instant download of the current composited & graded frame at full canvas resolution (`1280×720`).
   - **Render WebM Sequence:** Uses `canvas.captureStream(30)` + `MediaRecorder` (`video/webm;codecs=vp9` with `video/webm` fallback) to play through the timeline from `0` to `totalDuration`, displaying a live progress bar, and downloads `mini-studio-export.webm` upon completion.

---

## 4. Non-Functional Requirements (NFR)

1. **Frame-Rate & Latency:**
   - Video preview canvas renders smoothly at **60fps** (`<= 16.6ms` frame budget) at internal `1280×720` resolution (crisp scaling via `devicePixelRatio` for text overlays).
   - Zero React component re-renders during steady-state playback (verified via React Profiler or render-counter guard). Update playhead CSS `transform: translateX(...)` and timecode `textContent` directly via DOM refs subscribed to the `PlaybackController`.
2. **Keyboard & Input Isolation:**
   - Global shortcut handler MUST ignore keydown events when `document.activeElement` is an `<input>`, `<textarea>`, `<select>`, or `contentEditable` element—EXCEPT for `Escape` (to blur/close modals) and `Mod+Shift+P` (if appropriate).
   - When the Keybind Recorder is active, temporarily suspend normal command execution so the pressed key is captured cleanly.
3. **Accessibility:**
   - All toolbar controls, timeline tracks, and modal dialogs have descriptive `aria-label` attributes, visible focus rings, and `Escape` dismissal.
4. **Bundle & Startup Performance:**
   - Initial JS bundle under `250KB` gzipped.
   - Time-to-interactive under `1s` on standard broadband.
5. **Cross-Browser Compatibility:**
   - Must work reliably in latest Chrome, Safari, Firefox, and Edge.
   - Automatic graceful fallback to Canvas 2D color/transition pipeline if `canvas.getContext('webgl2')` returns `null` or fires `webglcontextlost`.

---

## 5. System Architecture & Data Models

### 5.1 Core Architectural Rule: The Two-Loop Separation

```
[ React UI Layer ]  <--- (Declarative edits, selections, inspector changes) --->  [ Zustand Store ]
                                                                                        ^
                                                                   (Direct read via getState() — zero React re-renders)
                                                                                        |
[ DOM Refs: Playhead & Timecode ] <--- (Direct RAF updates) --- [ PlaybackController + RenderEngine (WebGL2 + Canvas2D) ]
```

- **Never put `currentTime` in a React `useState` hook or subscribe React components to `currentTime` at 60Hz.**
- Maintain `currentTime` inside `PlaybackController` (with a lightweight subscriber callback list). The playhead DOM element, timecode span, and `RenderEngine` subscribe directly to `PlaybackController` and mutate DOM/Canvas imperatively inside `requestAnimationFrame`.
- When playback pauses or a user finishes scrubbing, sync `lastSyncedTime` if needed for inspector thumbnails.

### 5.2 Core TypeScript Interfaces (`src/types/studio.ts`)

```typescript
export type MediaSourceType = 'procedural' | 'local-video';

export type ProceduralSceneId =
  | 'scene-golden-coast'
  | 'scene-neon-city'
  | 'scene-studio-voice'
  | 'scene-editorial-arch';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaSourceType;
  proceduralId?: ProceduralSceneId;
  objectUrl?: string;
  duration: number; // seconds
  width: number;
  height: number;
  accentColor: string;
}

export interface ColorGradeParams {
  exposure: number;    // -1.0 to 1.0
  contrast: number;    // -1.0 to 1.0
  saturation: number;  // -1.0 to 1.0
  temperature: number; // -1.0 to 1.0
  tint: number;        // -1.0 to 1.0
  highlights: number;  // -1.0 to 1.0
  shadows: number;     // -1.0 to 1.0
  vignette: number;    //  0.0 to 1.0
  fade: number;        //  0.0 to 0.5
}

export interface ColorPreset {
  id: string;
  name: string;
  category: 'Cinematic' | 'Editorial' | 'Broadcast' | 'Stylized' | 'Custom';
  isCustom?: boolean;
  params: ColorGradeParams;
}

export interface ClipColorState {
  presetId: string;          // 'original' or preset id
  intensity: number;         // 0.0 to 1.0
  overrides: Partial<ColorGradeParams>; // fine-tune deltas or explicit values
}

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  startTime: number;   // timeline start in seconds
  duration: number;    // visible duration on timeline in seconds
  sourceStart: number; // in-point offset in source media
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
  duration: number; // seconds (0.2 - 2.0, clamped to <= 45% of min adjacent clip)
}

export type OverlayTemplateType =
  | 'lower-third'
  | 'title-card'
  | 'callout-badge'
  | 'caption-bar';

export type OverlayPosition =
  | 'top-left'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center';

export interface OverlayElement {
  id: string;
  template: OverlayTemplateType;
  startTime: number;
  duration: number;
  title: string;
  subtitle?: string;
  accentColor: string;
  position: OverlayPosition;
  scale: number; // 0.6 to 1.5
}

export type KeymapProfileId = 'studio-default' | 'premiere-pro' | 'final-cut-pro' | 'custom';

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

export type KeyBindingMap = Record<CommandId, string>;

export type ActiveTool = 'select' | 'razor';
export type InspectorTab = 'presets' | 'transitions' | 'elements' | 'media';

export interface SelectionState {
  type: 'clip' | 'transition' | 'overlay' | null;
  id: string | null;
}

export interface TimelineDocument {
  clips: TimelineClip[];
  transitions: ClipTransition[];
  overlays: OverlayElement[];
}
```

### 5.3 WebGL2 Fragment Shader Specification (`src/engine/webglCompositor.ts`)
Implement a clean full-screen quad WebGL2 renderer with two `sampler2D` texture inputs (`u_texA`, `u_texB`) so both **color grading** and **transitions** execute in a single GPU pass per frame:

- **Uniforms:**
  - `u_texA`, `u_texB` (incoming/outgoing clip frames)
  - `u_hasTexB` (`int`: 0 for normal clip, 1 during transition)
  - `u_transitionType` (`int`: 0=none, 1=cross-dissolve, 2=dip-to-black, 3=dip-to-white, 4=wipe-left, 5=zoom-blur)
  - `u_transitionProgress` (`float`: 0.0 to 1.0)
  - `u_gradeA[9]` and `u_gradeB[9]` (or packed vec4 uniforms: `u_basicA` = exposure/contrast/saturation/fade, `u_toneA` = temp/tint/highlights/shadows, `u_vignetteA` = vignette; same for B)
  - `u_splitCompare` (`float`: `-1.0` when off, `0.0–1.0` normalized X split line when Before/After comparison is active)
- **Color Grading Math in GLSL (`applyGrade(vec3 color, ...)`):**
  1. Apply Exposure (`color *= exp2(exposure * 1.4)`).
  2. Apply Temperature & Tint shifts to R/G/B channels smoothly.
  3. Apply Highlights & Shadows luminance-masked adjustments (`luma = dot(color, vec3(0.2126, 0.7152, 0.0722))`).
  4. Apply Contrast around midpoint `0.5`: `((color - 0.5) * (1.0 + contrast * 0.85)) + 0.5`.
  5. Apply Saturation via `mix(vec3(luma), color, 1.0 + saturation)`.
  6. Apply Fade (matte lift): `mix(color, vec3(0.08), fade * (1.0 - luma))` or `color * (1.0 - fade) + fade * 0.25`.
  7. Apply Vignette based on radial distance from UV center `(0.5, 0.5)`.
- **Before/After Split:** If `u_splitCompare >= 0.0 && v_uv.x < u_splitCompare`, output ungraded sample; otherwise output graded sample.
- **Overlay Pass:** Render the WebGL2 graded/transitioned video frame first, then composite active `OverlayElement`s onto a crisp 2D overlay canvas stacked identically (`pointer-events: none`) above the WebGL canvas—giving pixel-sharp retina typography without texture-uploading text every frame. During PNG/WebM export, draw both canvases onto a single offscreen export canvas in order.

---

## 6. UI Layout & Design System Specification

### 6.1 Visual Aesthetic ("ElevenLabs Studio Craft")
- **Viewport Lock:** `h-screen w-screen overflow-hidden select-none bg-[#0A0A0C] text-[#F4F4F6]` — behaves like a native desktop NLE, never a scrolling webpage.
- **Color Palette:**
  - App Background: `#0A0A0C`
  - Panel Surface: `#111114`
  - Elevated Surface / Cards: `#18181D`
  - Hairline Borders: `rgba(255, 255, 255, 0.08)` (hover: `rgba(255, 255, 255, 0.16)`)
  - Primary Accent (Active Playhead, Selected Clip, Primary CTA): `#FFFFFF` with subtle `#6366F1` (indigo) or `#38BDF8` (cyan) semantic indicators for snapping/overlays.
  - Video Track Clip Accent: Slate/Indigo tint (`#1E2235` with `#4F46E5` selected border).
  - Overlay Track Element Accent: Emerald/Teal tint (`#132A26` with `#10B981` selected border).
- **Typography:**
  - UI Sans: `Inter, -apple-system, BlinkMacSystemFont, sans-serif` (12px–13px compact studio scale).
  - Monospace Timecode & Keycaps: `JetBrains Mono, ui-monospace, monospace` with `font-variant-numeric: tabular-nums`.

### 6.2 Four-Zone Pro NLE Layout
1. **Top Header Bar (`h-12`, full width):**
   - Left: Minimal Studio brand mark + Project Title (`"Mini Studio"`) + Undo / Redo icon buttons with tooltipped active shortcuts.
   - Center: **Keymap Profile Pill** (`Studio Default` | `Premiere Pro` | `Final Cut Pro` | `Custom`) with 1-click dropdown + `"Compare / Customize"` action.
   - Right: Keystroke HUD toggle (`HUD: ON`), Command Palette trigger (`⌘⇧P`), Reset Demo button, and primary white **Export** button.
2. **Main Middle Workspace (`flex-1 min-h-0 flex`):**
   - **Left Panel (`w-[340px] shrink-0`, tabbed rail + scrollable content):**
     - Vertical or top icon tabs: `Color Presets`, `Transitions`, `Elements`, `Media`.
     - Clean, dense cards with zero clutter. Progressive disclosure for fine-tune color sliders.
   - **Center Viewport (`flex-1 flex flex-col items-center justify-center bg-[#070709]`):**
     - 16:9 letterboxed preview canvas (`max-w-full max-h-full aspect-video`) with subtle border and optional draggable Before/After split divider.
     - Floating **Keystroke HUD** overlay near bottom-center of preview when shortcuts trigger.
     - **Transport Bar** directly below viewport: Jump Start, Step Back, Play/Pause, Step Forward, Shuttle Speed indicator, `MM:SS:FF / MM:SS:FF` tabular timecode, Before/After toggle, Loop toggle.
3. **Bottom Multi-Track Timeline (`h-[250px] shrink-0 border-t`):**
   - **Timeline Toolbar (`h-9`):** Selection Tool (`V`/`A`), Razor Tool (`C`/`B`), Split at Playhead, Delete / Ripple Delete, Magnetic Snap toggle, Zoom Out / Slider / Zoom In, Fit-to-View.
   - **Time Ruler (`h-6`):** Click/drag anywhere to scrub playhead immediately; crisp second markers adapting dynamically to zoom level.
   - **Tracks Container:**
     - **Overlay Track (`T2 — Elements`):** Displays positioned overlay pills with resize handles and element titles.
     - **Video Track (`T1 — Video`):** Displays positioned clip blocks with scene color strip, clip title, active preset badge, resize handles, and interactive **Transition Seam Badges** between adjacent clips.
     - **Full-Height Playhead Needle:** Crisp 1.5px white vertical line with top scrubber cap extending across the ruler and both tracks.

---

## 7. Target Directory Structure

```text
mini-studio/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── types/
│   │   └── studio.ts                 # All domain interfaces & types
│   ├── data/
│   │   ├── defaultProject.ts         # Pre-loaded 3-clip demo sequence + transition + overlay
│   │   ├── colorPresets.ts           # 8 curated presets + lerp/resolution utilities
│   │   ├── keymapProfiles.ts         # Studio Default, Premiere Pro, Final Cut Pro maps + metadata
│   │   └── elementTemplates.ts       # Built-in Lower Third, Title Card, Callout, Caption templates
│   ├── store/
│   │   ├── useStudioStore.ts         # Zustand store: document, selection, presets, keymap, UI
│   │   └── historyMiddleware.ts      # Undo/redo stack with begin/commit drag coalescing
│   ├── engine/
│   │   ├── proceduralScenes.ts       # 4 deterministic 60fps Canvas2D demo scenes
│   │   ├── mediaManager.ts           # Unified frame provider for procedural scenes + local videos
│   │   ├── webglCompositor.ts        # WebGL2 fragment shader color grader & transition blender
│   │   ├── canvasFallback.ts         # Canvas2D fallback compositor + OverlayElement renderer
│   │   ├── playbackController.ts     # Imperative RAF clock, J/K/L shuttle, frame stepping
│   │   └── exporter.ts               # PNG frame capture & WebM MediaRecorder export
│   ├── keymap/
│   │   ├── normalizeKey.ts           # Cross-platform key normalization (Mod, Shift, Alt, symbols)
│   │   ├── conflictDetector.ts       # Intra-profile conflict check + browser-reserved warnings
│   │   └── useGlobalKeymap.ts        # Global keyboard listener with input-focus isolation & HUD dispatch
│   ├── utils/
│   │   ├── timecode.ts               # Seconds <-> MM:SS:FF formatting & clamping
│   │   └── timelineMath.ts           # Split, trim, ripple-delete, magnetic snap, seam detection
│   ├── components/
│   │   ├── HeaderBar.tsx             # Brand, Undo/Redo, Keymap Switcher Pill, Export
│   │   ├── Viewport/
│   │   │   ├── PreviewViewport.tsx   # Dual-canvas (WebGL + Overlay 2D), Before/After handle, HUD
│   │   │   ├── TransportBar.tsx      # Play/Pause, JKL badge, direct-DOM timecode
│   │   │   └── KeystrokeHud.tsx      # Animated floating shortcut display
│   │   ├── Inspector/
│   │   │   ├── LeftSidebar.tsx       # Tabbed inspector shell
│   │   │   ├── ColorPresetsPanel.tsx # Live-thumbnail preset grid, Intensity slider, Fine-Tune drawer
│   │   │   ├── TransitionsPanel.tsx  # Transition picker & duration control
│   │   │   ├── ElementsPanel.tsx     # Elements library + active overlay property editor
│   │   │   └── MediaPanel.tsx        # Built-in demo scenes + local video drag-and-drop
│   │   ├── Timeline/
│   │   │   ├── TimelinePanel.tsx     # Timeline toolbar, ruler, tracks, playhead
│   │   │   ├── TimelineClipItem.tsx  # Draggable/trimmable video clip + transition seam badge
│   │   │   └── TimelineOverlayItem.tsx
│   │   └── Modals/
│   │       ├── KeymapModal.tsx       # 1-click profile cards, diff table, custom recorder, conflicts
│   │       ├── CommandPalette.tsx    # Fuzzy search launcher with live active shortcuts
│   │       └── ExportModal.tsx       # PNG snapshot + WebM sequence renderer
│   └── tests/
│       ├── timelineMath.test.ts      # Split, trim, ripple delete, snap, transition clamp tests
│       ├── colorPresets.test.ts      # Intensity lerp & override resolution tests
│       ├── keymap.test.ts            # Normalization, diffing, conflict & reserved key tests
│       └── history.test.ts           # Undo/redo & drag coalescing transaction tests
```

---

## 8. Phased Execution Plan (For Claude)

Execute strictly in order. After each phase, run `npm run typecheck` (and `npm test` once tests exist) to guarantee zero regressions before advancing.

### Phase 0: Project Scaffolding & Design Tokens
1. Initialize Vite + React + TypeScript project (`npm create vite@latest` or manual clean config).
2. Install `zustand`, `immer`, `lucide-react`, `tailwindcss`, `vitest`, `@testing-library/react`, `jsdom`.
3. Configure `tsconfig.json` with `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noUnusedLocals": true`.
4. Add `Inter` and `JetBrains Mono` via Google Fonts in `index.html`, set up dark studio CSS custom properties and scrollbar styling in `src/index.css`.
5. Define all types in `src/types/studio.ts`.

### Phase 1: Pure Domain Logic, State Store & History Engine
1. Implement `src/utils/timecode.ts` and `src/utils/timelineMath.ts` (pure functions for `splitClip`, `trimClip`, `rippleDeleteClip`, `findAdjacentSeams`, `clampTransitionDuration`, `computeSnapTime`).
2. Implement `src/data/colorPresets.ts` (`resolveEffectiveGrade(clipColor, presets)` with intensity `lerp` + overrides), `src/data/keymapProfiles.ts`, `src/data/elementTemplates.ts`, and `src/data/defaultProject.ts`.
3. Implement `src/store/historyMiddleware.ts` supporting `undo()`, `redo()`, `beginTransaction()`, and `commitTransaction()`.
4. Implement `src/store/useStudioStore.ts` with `localStorage` hydration for keymaps and custom presets.
5. Write and pass unit tests in `src/tests/timelineMath.test.ts`, `src/tests/colorPresets.test.ts`, and `src/tests/history.test.ts`.

### Phase 2: Media Manager, WebGL2 Compositor & Playback Clock
1. Implement `src/engine/proceduralScenes.ts` with 4 genuinely attractive, smooth 60fps animated scenes (Golden Coast, Neon City, Studio Voice Waveform, Editorial Architecture).
2. Implement `src/engine/mediaManager.ts` supporting both procedural scenes and local uploaded `HTMLVideoElement` files (with proper seeking and frame extraction).
3. Implement `src/engine/webglCompositor.ts` (vertex + fragment shader for all 9 color parameters, all 5 transitions, and split Before/After wipe) and `src/engine/canvasFallback.ts` (fallback color/transition renderer + crisp 2D `OverlayElement` renderer with ease-out animations).
4. Implement `src/engine/playbackController.ts` with `requestAnimationFrame` clock, J/K/L variable-speed shuttle, looping, and direct subscriber hooks for playhead & timecode DOM updates.

### Phase 3: Viewport, Transport & Multi-Track Timeline UI
1. Build `PreviewViewport.tsx` (stacking WebGL canvas + 2D overlay canvas, responsive 16:9 container, draggable Before/After split divider, click-to-play/pause).
2. Build `TransportBar.tsx` with ref-driven `MM:SS:FF` timecode and shuttle speed pill.
3. Build `TimelinePanel.tsx`, `TimelineClipItem.tsx`, and `TimelineOverlayItem.tsx`:
   - Scrubbable ruler with pointer capture.
   - Smooth edge trimming (`beginTransaction` -> update -> `commitTransaction`).
   - Magnetic snapping with visual cyan snap guide line.
   - Razor tool hover indicator line on clips + click-to-split.
   - Clickable Transition Seam Badges between contiguous clips.
   - Overlay track drag/trim support.

### Phase 4: Smart Presets, Transitions, Elements & Media Inspectors
1. Build `ColorPresetsPanel.tsx`:
   - Generate crisp live mini-thumbnails for each preset using the current clip frame (cached/throttled cleanly).
   - Prominent **Intensity (0–100%)** slider.
   - Collapsible **Fine-Tune Controls** accordion (9 sliders, double-click to reset).
   - **"Save Custom Preset"**, **"Apply to All Clips"**, and **"Reset"** controls.
2. Build `TransitionsPanel.tsx`: clickable transition cards + clamped duration slider + "Remove Transition".
3. Build `ElementsPanel.tsx`: 4 element templates with 1-click "Add at Playhead" + live property editor when an overlay is selected.
4. Build `MediaPanel.tsx`: built-in demo scenes + drag-and-drop local `.mp4`/`.webm` importer.

### Phase 5: One-Step Keymap Migration Engine, Command Palette & Keystroke HUD
1. Implement `src/keymap/normalizeKey.ts` and `src/keymap/conflictDetector.ts` (including Mac `⌘` vs Win `Ctrl` display formatting and browser-reserved combo checks).
2. Write and pass unit tests in `src/tests/keymap.test.ts`.
3. Implement `src/keymap/useGlobalKeymap.ts` with strict input-focus isolation and HUD event dispatch.
4. Build `KeystrokeHud.tsx` (animated floating keycap overlay in viewport).
5. Build `KeymapModal.tsx` (1-click profile switcher cards, live Diff Table comparing active vs target profile, interactive Keybind Recorder with Swap/Override conflict resolution, JSON export/import).
6. Build `CommandPalette.tsx` (`Mod+Shift+P`, fuzzy filter, arrow-key navigation, live active shortcut badges).
7. Build `HeaderBar.tsx` tying together the Keymap Profile Pill, Undo/Redo, HUD toggle, Reset Demo, and Export button.

### Phase 6: Export Pipeline, Polish & Final Verification
1. Implement `src/engine/exporter.ts` and `ExportModal.tsx` (instant 720p PNG snapshot + `MediaRecorder` WebM sequence export with progress indicator and cancel support).
2. Conduct full visual and interaction polish pass:
   - Verify keyboard tooltips everywhere dynamically reflect the **currently active keymap profile**.
   - Verify zero console warnings, zero TypeScript errors, zero layout overflow on `1280×720` and `1920×1080` screens.
   - Add a crisp, subtle first-visit welcome pill or non-intrusive hint highlighting `Try switching to Premiere Pro / FCP keymap ↗` (dismissible).
3. Run `npm run typecheck`, `npm test`, and `npm run build` and confirm all pass cleanly.

---

## 9. Critical Edge Cases to Handle Explicitly

1. **Shortcuts vs. Text Inputs:** Typing `"b"`, `"c"`, `"Space"`, or `"Backspace"` inside the Overlay Title input, Custom Preset Name input, or Command Palette search box MUST NEVER trigger playback, razor tool, or clip deletion.
2. **Undo inside Inputs vs. Global Undo:** Pressing `Mod+Z` while focused inside a text input should use native browser text undo; outside inputs, it triggers the Studio history stack.
3. **Transition Duration Clamping:** If a user trims a clip shorter than `2 * transition.duration`, automatically clamp the adjacent transition's duration (`Math.min(transition.duration, Math.min(clipA.duration, clipB.duration) * 0.45)`)—or remove the transition if the seam opens up (gap `> 0.05s`).
4. **Split Clip Under Active Transition:** Splitting a clip must reassign any outgoing transition on the right edge to the newly created right-hand clip ID so transitions never become orphaned.
5. **macOS vs. Windows/Linux Keys:** Normalize `event.code` / `event.key` consistently (e.g., `Shift+?` on US keyboards emits `?`, `Mod+Shift+Z` emits lowercase/uppercase `z`/`Z`). Always normalize to canonical uppercase key tokens (`Mod+Shift+Z`).
6. **WebGL Texture & Context Safety:** Dispose WebGL textures/programs cleanly on unmount; attach `webglcontextlost` listener to fall back gracefully to Canvas 2D without crashing the preview.
7. **Empty Timeline / Gaps:** When the playhead sits over an empty gap between clips or past the last clip, render clean black (`#000000`) while still rendering any active Overlay Elements on Track 2.

---

## 10. Acceptance Criteria & Definition of Done

The project is complete ONLY when ALL of the following pass:

- [ ] `npm run typecheck` passes with 0 errors under `strict: true`.
- [ ] `npm test` passes all unit test suites (timeline math, color preset interpolation, keymap normalization/conflicts, history coalescing).
- [ ] `npm run build` produces a clean production bundle in `dist/` with zero warnings.
- [ ] Opening the app immediately shows a playable 3-clip sequence with a transition and overlay element—clicking Play runs smoothly at 60fps with zero broken media.
- [ ] Switching keymap from `Studio Default` to `Premiere Pro` updates tooltips, Command Palette badges, and actual shortcut behavior (`C` = Razor, `Mod+K` = Split, `S` = Snap) in one click, with a viewable diff table.
- [ ] Recording a conflicting shortcut detects the collision and cleanly swaps or overrides without duplicating bindings.
- [ ] Selecting any of the 8 color presets updates the live preview immediately; dragging Intensity blends smoothly from 0% to 100%; expanding Fine-Tune adjusts individual controls; Before/After split divider compares raw vs. graded cleanly.
- [ ] Dragging a color slider or trimming a clip creates **exactly one** undo history entry (`Mod+Z` reverts the entire drag cleanly).
- [ ] Exporting a PNG snapshot downloads a correctly graded & composited image; exporting WebM renders and downloads a playable `.webm` video file.