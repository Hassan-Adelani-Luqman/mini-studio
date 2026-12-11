# Mini Studio

A browser video editor prototype focused on four surfaces: one-click **color presets** with an
Intensity slider and hidden fine-tune controls, **real-time transitions** composited on the GPU,
an **elements library** for titles and captions, and **one-step keymap migration** between
Studio Default, Premiere Pro and Final Cut Pro shortcuts.

It runs entirely in the browser: no login, no backend, no network media. The demo timeline is
generated procedurally, so it is ready to play the moment the page loads.

## Quick start

Requires Node 20.19+ or 22.12+.

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Typecheck, then production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | `tsc -b` (strict, `noUncheckedIndexedAccess`, `noUnusedLocals`) |
| `npm run lint` | ESLint with type-checked rules; `any` is an error |
| `npm test` | Vitest unit tests |

Add `?renderer=canvas` to the URL to force the Canvas 2D fallback renderer.

To publish it, see [DEPLOYMENT.md](DEPLOYMENT.md) (Netlify: GitHub-connected, CLI or drag and drop).

## What you can do

- **Play and scrub**: Space, J / K / L shuttle (1×, 2×, 4× both ways), arrow keys step one frame
  at 30fps, click or drag the ruler.
- **Edit**: drag clips (they swap when the leading edge passes a neighbour's midpoint), trim
  edges, split at the playhead or with the razor, delete or ripple-delete. Magnetic snapping to
  the playhead, timeline start and other edges shows a cyan guide.
- **Grade**: pick one of eight looks (thumbnails are live, graded by the same shader as the
  preview), set its Intensity, open Fine-Tune Controls for the nine parameters, save your own
  looks, and compare raw against graded with the Before / After divider.
- **Transitions**: click the badge on any cut: cross dissolve, dip to black / white, wipe, zoom
  blur, with a duration clamped to 45% of the shorter clip.
- **Elements**: lower third, title card, callout badge and karaoke caption; add at the playhead
  or drag onto the Elements track, then edit text, accent, position, scale and fades.
- **Media**: import MP4 / WebM / MOV (drop on the preview, the video track or the Media tab).
- **Keymaps**: switch profiles from the header pill (a toast reports what changed, with View Diff),
  record your own shortcuts with conflict resolution, export / import them as JSON.
- **Command palette** (`Mod+Shift+P` or `F1`) and a keystroke HUD over the preview.
- **Export**: a 1280×720 PNG of the current frame, or a real-time WebM render.
- **Undo / redo**: 50 steps; a whole drag is one step, a burst of typing is one step.

`Mod` is ⌘ on macOS and Ctrl elsewhere.

### Keymap profiles

All three profiles share Space, J / K / L, arrows, `Shift+B` (before / after), `Mod+Z` /
`Mod+Shift+Z` and `Shift+?` (keyboard shortcuts). They differ here:

| Command | Studio Default | Premiere Pro | Final Cut Pro |
| --- | --- | --- | --- |
| Selection tool | `V` | `V` | `A` |
| Razor / blade | `C` | `C` | `B` |
| Split at playhead | `S` | `Mod+K` | `Mod+B` |
| Toggle snapping | `N` | `S` | `N` |
| Delete (leave gap) | `Backspace` | `Backspace` | `Shift+Backspace` |
| Ripple delete | `Shift+Backspace` | `Shift+Backspace` | `Backspace` |
| Zoom in / out | `=` / `-` | `=` / `-` | `Mod+=` / `Mod+-` |
| Fit timeline | `Shift+Z` | `\` | `Shift+Z` |

`Delete` behaves like `Backspace`, and `F1` always opens the command palette (Firefox keeps
`Ctrl+Shift+P` for private windows).

## Architecture

```
React UI ──(edits, selections)──▶ Zustand store (document + history, presets, keymap, UI)
                                         ▲
                                         │ getState() at render time, no subscriptions per frame
                                         │
DOM refs (playhead, timecode) ◀── PlaybackController (rAF clock) ──▶ RenderEngine
                                                                     ├─ WebGL2 compositor
                                                                     └─ overlay canvas (DPR-sharp)
```

- **Two loops.** React renders the UI and handles edits. Playback time lives in
  `PlaybackController`, outside React and the store; the render engine, playhead and timecode
  subscribe to it and update canvases and DOM directly. Playback causes zero React commits
  (verified by counting commits through a DevTools hook).
- **Rendering.** One WebGL2 fragment pass grades both layers (all nine parameters), blends the
  transition and draws the before / after split. Overlays are drawn with Canvas 2D on a second,
  device-pixel-ratio canvas so text stays crisp. If WebGL2 is missing or its context is lost, a
  Canvas 2D compositor takes over.
- **Media.** Demo footage is four deterministic Canvas 2D scenes behind a `renderFrame(ctx, time,
  w, h)` interface, so they seek and reverse like video. Imported videos get one `<video>` per
  clip; they play natively while playing forward and seek (latest request wins) otherwise.
- **Editing logic** is pure functions in `src/utils/timelineMath.ts`; every store edit goes through
  one `commitDoc` that normalises the document (sorted clips, valid and clamped transitions) and
  records history. Gestures recompute from their starting document, so a drag depends only on
  the pointer.
- **History.** `src/store/historyMiddleware.ts` is a generic undo stack with begin / commit
  transactions (drags) and merge keys (typing, keyboard nudges).
- **Keymaps.** `src/keymap/` normalises key events (layout-aware letters, Alt and non-Latin
  layouts fall back to the physical key, `?` is always `Shift+?`), routes them (text fields keep
  their keys, sliders keep arrows, buttons keep Space, dialogs and the recorder suspend
  shortcuts), and detects conflicts and browser-reserved combos.
- **Export.** The timeline plays once in real time while each frame is painted into a 1280×720
  canvas recorded with `captureStream()` + `MediaRecorder`. The exporter reads the WebM stream's
  own timestamps to stop only once the final frame is encoded (see Known limitations).

```
src/
  engine/      playback clock, render engine, WebGL2 + Canvas 2D compositors, scenes, media, export
  store/       Zustand store and history engine
  keymap/      key normalisation, routing, conflicts, commands, global listener
  data/        presets, keymap profiles, element templates, transitions, demo project
  utils/       timeline math, timecode, ruler ticks, drag tracking
  components/  header, inspector panels, viewport, timeline, modals, UI primitives
  tests/       unit tests
```

## Testing

`npm test` runs the unit suites: timeline editing (split, trim, move, ripple, snapping, seams,
frame resolution, plus a 500-drag random check that clips never overlap), color preset
interpolation and import, keymap normalisation, routing, conflicts and files, undo / redo with
transactions and merge groups, the playback clock (fake scheduler), overlay animation, ruler
ticks, the store, export helpers and the WebM progress reader.

During development every phase was also checked in real browsers with scripted mouse and keyboard
input (headless Chrome on the GPU, and Firefox): gestures, shortcuts across all three keymaps,
the recorder's swap / override / reserved flows, imports, and exports re-imported and inspected
frame by frame.

## Performance

- Production JavaScript: about 132 KB gzipped (budget 250 KB).
- First rendered frame on a cold cache over a 25 Mbps / 30 ms connection: 0.5 to 0.9 s.
- Rendering costs about 1.5 to 3 ms of CPU per frame; on a 2015 Intel HD 520 laptop playback holds
  60 fps, with occasional dropped frames during transitions when the machine is busy.

## Decisions and deviations from the spec

- Vite 8 instead of Vite 6; TypeScript 6.0 (the newest version `typescript-eslint` supports).
- `OverlayElement` gained `fadeIn` / `fadeOut`; `KeyBindingMap` values may be `null` (unassigned
  after Override); `MediaAsset` and `SelectionState` are discriminated unions.
- Fine-tune controls store offsets on top of the intensity-scaled preset, so Intensity keeps your
  tweaks; picking another preset clears them (undoable).
- The fade parameter lifts shadows toward grey 0.28 rather than 0.08, which was too subtle to see.
- Final Cut Pro uses its own delete convention (Delete ripples, Shift+Delete leaves a gap).
- Transitions are centred on the cut and use source frames beyond the in / out points; sources
  hold their first / last frame when they run out.
- Clips never overlap: they move into gaps, stop flush against neighbours and swap past midpoints.
  Overlapping elements stack in lanes on the Elements track.
- Only preferences persist (`mini-studio:v1`: keymap, custom presets, HUD, welcome hint); the
  timeline resets on reload, and Reset Demo restores it.
- Audio is out of scope: imported videos are muted and exports are silent.
- Fonts are bundled instead of loaded from Google Fonts.

## Known limitations

- **Safari is untested** (developed on Linux). The code paths are standard, and export falls back
  to MP4 where WebM recording is unavailable.
- **Export is real time** and the tab must stay visible (recording pauses while it is hidden).
  The final frame holds briefly at the end: about 0.1 to 0.3 s in Chrome, up to about 1 s in
  Firefox, whose recorder reports progress later. MediaRecorder WebM files carry no duration
  header; players handle this, and Mini Studio imports its own exports fine.
- **Imported video in reverse** (J) is choppy, since browsers can't decode backwards. `.mov`
  plays only where the browser supports its codec.
- Laid out for screens at least 1024 px wide.
