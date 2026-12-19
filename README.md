# CADAVER 1.0.11

A private Windows x64 parametric model viewer. Rust runs OpenSCAD 2026.12.14 (Manifold) locally. Three.js draws its binary STL output in a Windows Forms WebView2 window with Edge fallback. Use Windows 10/11 with WebGL2 and Edge. No administrator access needed. Exit the window before upgrading. Closing the native window exits after any active operation. Closing the last fallback window requests shutdown after a two-second refresh grace period. A three-minute idle timeout covers lost close notifications.

Open a trusted UTF-8 .scad file in a writable folder. Temporary source files live beside it to preserve relative includes. Preview uses real geometry. The sample tray uses reduced tessellation while dragging. Complex scenes may take time. Avoid untrusted scripts.

Adjust values, save parameter variants beside the file as .cadaver.json, or edit the in-memory source under Code. Applying code resets controls. Source edits are temporary. Export STL prompts for a destination per checked part. Select the Anycubic Slicer Next executable the first time, Shift-click to change it. The button opens the last export. Edge consistency and 250 mm axis limits are basic checks, not a printability guarantee.

Left drag orbits, middle/right drag pans, wheel zooms. Click a cube face to align. Tools includes section planes, a surface point ruler (use without clipping), overhang shading, wireframe, transparency, color and lighting. Section planes affect display only.

## Model conventions

Put one literal assignment per line at column 1 before modules. Supported values are JSON numbers, booleans and strings. Use OpenSCAD Customizer groups, numeric ranges and comma lists as in Tray.scad. Expressions, vectors and included definitions stay in OpenSCAD. Hidden parameter part with a trailing // cadaver-parts: Tray, Lid selects separate exports. Implement All and individual names. Hidden draft = false; // cadaver-draft opts into fast preview.

## Build

Run Windows installer under Actions, or follow its PowerShell steps with Rust and NSIS installed. The app binds only to loopback with a per-session token. No model upload. The installer bundles unmodified OpenSCAD, COPYING, the WebView2 SDK runtime bindings, and Three.js under MIT. This development build is unsigned.

Render feedback estimates geometry time from previous runs for the current model and part, using the other quality setting until the requested one has a timing sample. With no sample it shows elapsed time. Transfer percentages measure received bytes. During slider drags, red ASCII animates on visible preview surfaces closer than the last full mesh. It stops on release. Tiny or isolated changes may be filtered out. It is an approximate visual cue. Disable it in Tools. Reduced motion, wireframe, transparency, sections and Diff suppress it.

Windows dialogs use the short identifier in the window title to locate the owning browser window. Keep CADAVER active while opening a file. The identifier is separate from the session token.

Preview cache holds up to 24 meshes or 64 MiB per open document. Open or Apply clears it. Models using includes, external geometry or rands bypass it. Export always runs OpenSCAD again. Status time covers the individual preview job through mesh setup, excluding queue delay.

## Editing and inspection

- Shift-drag a slider to use tenths of its normal step. Undo (Ctrl+Z) and Redo (Ctrl+Y) keep 100 parameter edits. Text fields keep native keyboard undo. Switching variants, applying code and opening a file reset history.
- Pin A captures current parameters in memory. Edit values and use A/B to swap. Diff shows the current solid minus the reference in green and the reverse in red. Exit Diff before export. Compare one part or all. Use standalone deterministic solid models with ordinary literal parameters. OpenSCAD evaluates two separate modules, so imported definitions, special root modifiers or complex scoping can be unsuitable. Differences are computed on release.
- Tools includes finishes, point distance with axis components, and a print check. Solid volume assumes a closed, consistently oriented mesh. Overhang area is an estimate based on face normals. This does not predict support, infill, filament consumption or successful printing.
- When the open SCAD file changes on disk, including in a locally synced Dropbox folder, use Reload to accept it. Only the main file is monitored. Save variants before reloading. Source edits remain in memory only.
- Browser regression test on Linux: cargo build, then python tests/smoke.py with OpenSCAD on PATH, Playwright and Chromium installed. CHROMIUM may point to a local Chromium executable.

## Updates

Windows WebView2 builds check the public Kranium6000/CADAVER GitHub releases at startup. Updates in the toolbar opens settings, version notes and a manual check. Automatic download and experimental releases are off by default. Supported experimental tags use -alpha.N, -beta.N or -rc.N. The Edge fallback needs manual updates. GitHub receives the release request, no model data. The installer remains unsigned. Both checksums come from the same GitHub repository.

Update & Restart uses the default per-user installation. Close other copies first. A local session file stores the current model path, code, parameter values, selected parts, camera and pinned reference for restart. Save important work as a variant and keep your source file available. Undo history is session-only. An interrupted update can leave a resume file in the application folder. Settings are in %LOCALAPPDATA%/CADAVER.

The Windows OpenSCAD snapshot is built from openscad/openscad at bd45a510d17b4e9ea9598e0217e0420011f81b2a. See OpenSCAD-COPYING.txt and the matching source archive on Releases.

## Adaptive previews

For optional adaptive detail, follow Tray.scad. Under Hidden, add `draft_segments = 16; // cadaver-adaptive` alongside the draft flag and use `$fn = draft ? draft_segments : 80;`. During dragging, CADAVER chooses 8, 12, 16 or 24 segments based on recent draft times for that part. Only use this for curves that can safely be simplified. Release and export use the model's normal settings.

## Live comparison

- Drag a slider to move a translucent red target while the finished model stays solid. On release the original accelerates to the new bounds once the final result is ready. Changes inside unchanged bounds use a short dissolve. Dense models skip the edge overlay.
- New edits interrupt obsolete full renders. Drafts can complete while dragging so the viewport continues to update. Releasing the slider prioritizes final quality.
- The reference is display-only. STL exports run independently of preview cancellation.
- Slider changes that resize the model now settle with a short minimum-jerk flex and a scatter of small particles. The particles bounce on the build plane.
- Toggle Flex on release and Falling particles independently under Tools. Both respect reduced motion. Measurement, section, overhang mode and models above 100,000 triangles skip these effects.
- Visual effects do not affect STL exports.
- Thin ghost edges switch from light coral to deep red behind the solid for better contrast.
- Fine dust rises from the moving edge on impact. The existing falling fragments remain independently switchable.
- Sparse curved hairs fade in above 1.55x zoom. Measurement, section, transparency, wireframe, overhangs and Diff hide them.
- Use Tools to toggle Impact dust and Fine hairs on zoom. These effects are viewport only.
- Impact dust and falling fragments inherit the selected surface color. Surface-area sampling spreads the burst over moving faces.
- Fine grains drift through soft, animated clouds. Shards tumble and bounce on the build plane. Individual bursts fade over roughly one to three seconds.
- New adjustments clear the effects immediately. The geometry and STL remain unaffected.

## Effects

- Tools → Effects adds independent controls for fragment and dust counts, smoke density and size, turbulence, drag, lifetime, impact, springs and hair density.
- Test Impact and Loop Preview reuse the displayed mesh at 100%, 50% or 25% speed. Preview simulates a height change. Reset Defaults restores the effect controls.
- Nearby smoke shares a flow and noise field. Overlapping translucent layers soften the individual puffs.
- Settings are stored per user in %LOCALAPPDATA%/CADAVER/effects.json on Windows. The loop stays off at startup.
