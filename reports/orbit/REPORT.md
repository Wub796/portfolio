# Orbital Dock — verification report

Everything here is measured, not asserted. The suites use Node built-ins only (no install, no
build): a static server and an isolated Chrome debugging listener.

```bash
python3 -m http.server 8000 --bind 127.0.0.1
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --remote-debugging-port=9227 \
  --user-data-dir=/tmp/plan-audit-chrome about:blank
```

Port `9227` runs without WebGL (the compositor path, which is the meaningful one for motion).
A second listener on `9228` adds `--enable-unsafe-swiftshader --use-angle=swiftshader` when the
Three.js planet itself has to be exercised.

## Suites and results

| Suite | What it covers | Result |
| --- | --- | --- |
| `tests/orbit-check.mjs` | Every page, every port open/close, browser metrics | 9/9 pages, all ports, `LayoutCount 0`, `LayoutDuration 0`, 60 fps, `maxFrameGap` 16.8 ms |
| `tests/orbit-interactions.mjs` | Docked cursor suppression, inert pass, focus, history, scroll lock, Ground Control, rollback | `failures: []` |
| `tests/orbit-fallbacks.mjs` | Mobile and reduced-motion per planet | 9/9 pages |
| `tests/anim-probe.mjs` | Motion itself: applied part animations, compositor census, close interpolation, scrim, bottom sheet | 19/19 assertions |
| `tests/audit-static.mjs` | Local links, fragments, assets, duplicate ids, CSS integrity | 0 problems |
| `tests/audit-runtime.mjs` | All ten pages plus the client-side router chain | 10/10 pages clean, router 10/10 hops landed, `failures: []` |
| `tests/fold-shot.mjs` | Freezes the close fold and the sheet slide for inspection | frames in `diag/` |

Per page the runtime audit reports `dupIds 0`, `brokenImgs 0`, `emptyHrefs 0`, `hashOnlyHrefs 0`,
`exceptions 0`, `http 0`, `console 0`, `fonts loaded`, `orbitLayers 1`, `cursorEls 3`. Every planet
page also reports `bodyOverflowX: hidden`, which is deliberate rather than a defect. The eight
`envNoise` entries per page are the expected WebGL-unavailable lines from the no-WebGL listener.

## Static audit triage

The auditor previously failed on two findings that are not defects, and it now says so instead:

- `var(--orb-arm-angle)` and `var(--sz)` have no definition anywhere, but every single use supplies
  a fallback (`var(--orb-arm-angle,0deg)`). An optional knob with a fallback is a note, not an
  error; the check now only fails an undefined property that is used somewhere *without* a
  fallback.
- `"max-height" declared twice in one block` for `.orb__panel` is the intentional `82vh` → `82dvh`
  pair, and remains a note.

Three genuine duplicate properties were removed from [../../css/style.css](../../css/style.css):
`.sec__num` declared `font-weight` twice in one block (`800` then `700`), `.dl-card__head` declared
`padding:0` and then `padding:1.15rem 1rem`, and the `.glow` progressive-enhancement block
re-declared the resting plain gradient verbatim before its `color-mix` version. All three were
no-ops at runtime; the audit now reports no duplicate property in `style.css`.

`reports/orbit/REPORT.md` did not exist while `README.md` linked to it. It does now.

## Animation defects found and fixed

### 1 · The panel close snapped to its end value

`@keyframes orb-fold` targeted `clip-path: inset(48% 44%)`. `polygon() → inset()` does **not**
interpolate, so the panel jumped to the collapsed rectangle on the first frame of the close while
only the opacity eased. Measured directly:

```
polygon -> inset   : inset(48% 44%)          <- at 50%, i.e. the end value already
polygon -> polygon : polygon(calc(24% + 6px) 23%, 76% 23%, 76% calc(77% - 6px), ...)
```

The fold now targets a polygon with the same six points as `orb-unfurl`'s `from`, so closing is
opening played backwards. Sampled at 45% of the real animation:

```
polygon(calc(41.2121% + 0.498938px) 38.3369%, 58.7879% 38.3369%,
        58.7879% calc(61.6631% - 0.498938px), calc(45.37% - 0.498938px) 61.6631%,
        41.2121% 61.6631%, 41.2121% calc(38.3369% + 0.498938px))
```

See `diag/fold-desktop-45.png`.

### 2 · The bottom sheet bloomed out of the middle of the viewport

Below 760px the panel is a bottom sheet that overrides `clip-path` to `none`, but it still ran the
centred-card clip animation, so it unfurled from the centre of the screen while sitting on the
bottom edge. It now has its own `orb-sheet-in` / `orb-sheet-out` pair. At 600×900 the resolved
`translateY` travels `453 → 0` going up and `0 → 302 → 445 → 453` coming down, with no `clip-path`
left behind at rest. At ≤480px the open animation stays disabled by design; closing still slides.
See `diag/sheet-mobile-50.png`.

### 3 · The scrim popped, and lagged the panel

`.orb__void` was toggled with `hidden`, so it appeared instantly and vanished only in `finish()` —
about 450 ms after the panel had already folded, leaving a bare scrim over nothing and then a hard
removal. It now fades in when it is revealed and fades out over 210 ms in step with the fold, sampled from its current opacity
(`veilFade` in [../../js/orbit.js](../../js/orbit.js), cancelled in `finish()` so a later open
cannot inherit opacity 0).

### 4 · Dead per-part animations were a latent layout hazard

The rule that kills the named machinery animations is `!important`, so the roughly twelve per-part
`animation:` declarations beneath it were dead code — and a live trap: the comment above them
claimed they animated, so a later specificity nudge would have re-enabled the per-frame Chrome
layout path measured earlier at ~61 layouts/s. The declarations and their nine orphaned keyframes
(`orb-libration`, `orb-ring`, `orb-hunt`, `orb-wing`, `orb-arm`, `orb-leg`, `orb-cube`,
`orb-flutter`, `orb-cargo`) are gone; the static geometry (`transform-origin`, `transform-box`, the
`--orb-arm-angle` rotation) is kept. No referenced keyframe is missing and no defined keyframe is
unreferenced.

### 5 · Reduced motion left the panel and the scrim animating

The reduced-motion selectors only matched *descendants* of `.orb__layer` and `.orb__panel`. The
panel animates on the panel itself, and `.orb__void` sits outside both trees, so both kept
animating. All three roots are now named.

Steady flight remains compositor-only: 30 running animations, **0** animating a non-composited
property, and `LayoutCount 0` with `LayoutDuration 0` while docked.

## Motion-detail refinement pass · October 8, 2026

New source changes are confined to [orbital CSS](../../css/orbit.css) and
[the dock controller](../../js/orbit.js); no dependency, build, content, or HTML changes.

- Corrected duplicated SVG pivots: CSS origins on rings and sail quadrants were added to
  pivots already encoded in SVG rotation attributes. Sail pieces visibly spilled across the
  reading panel; their bounds now stay within the thumbnail. Thumbnails also stop rotating
  while reading.
- Docking now uses a 120 ms lock + 300 ms flight (previously 220 + 420). Escape cancels either
  phase, restores focus and inert/scroll state, and cancels the pending reveal.
- Closing finishes on return-flight completion, with a 560 ms safety timeout rather than a
  fixed 658 ms wait. The scrim fades from its current opacity over the panel's 210 ms fold.
- Port switches use a single replaceable 180 ms directional animation, not accumulated
  340 ms animations plus another payload entrance. Persistent controls retain focus,
  reading positions restore immediately, and single-port manifests disable pointless steps.
- The mobile sheet tracks the handle's pointer; short pulls settle, longer pulls close from
  the release offset, and cancellation restores it. Release deltas handle coalesced moves
  so a fast pull cannot accidentally become a click. Vertical gestures don't rotate ports.
- Live reduced-motion changes complete pending docking/closing and cancel transitional
  animations; reduced-motion gestures don't translate the sheet. Cleanup cancels all
  transient animations, and background tabs don't resume idle motion after a close.
- Added tactile hover/pressed/keyboard-focus states and mobile bottom-safe-area padding.

[The new browser suite](../../tests/motion-refinements.mjs) passes **23/23 checks**;
[its measurements](motion-refinements.json) record reveal at **430 ms**, complete close at
**558 ms**, and idle `LayoutCount 0` / `LayoutDuration 0` across a two-second window.
These are observed interaction timings, not a claimed hardware rendering speedup.
See [the corrected desktop frame](diag/refined-desktop.png) and
[the 35px sheet-pull frame](diag/refined-sheet-drag.png).

The original animation probe passes 19/19 and now actually exits nonzero on a failed
assertion (previously it only printed FAIL). Nine-page desktop and mobile/reduced suites
and the interaction suite pass. The nine-page desktop measurement reports zero recurring
layouts and approximately 60 fps on the no-WebGL test listener.

During verification, the added scroll-position test initially chose non-overflowing telemetry
instead of coursework; it now uses genuinely overflowing content. A concurrent runtime audit
also timed out on a CDP mouse event; the sequential rerun completed all 10 pages and all
10 router hops with `failures: []` in [audit-runtime.json](audit-runtime.json).
No assertion was weakened to accept a broken interaction.

## Planet-synchronized arrival · October 8, 2026

The belt previously replaced an invalid/offscreen 3D projection with a viewport-centred
fallback, so spacecraft were visible before their planet arrived. It also used a staggered
per-body launch. Both behaviors are removed.

[The scene projection](../../js/scene.js) now identifies its planet, reports actual viewport
visibility and approach scale, and invalidates the previous projection at flight start.
A planet's centre must be in front of the camera, inside the viewport, and its projected disc
must reach 60% of the resting radius. [The dock](../../js/orbit.js) waits for that signal,
then reveals the whole already-moving belt. Offscreen live scenes never use the fallback;
failed modules still do. Pending modules wait for load/error, not an arbitrary timeout.
Queued/deep-linked docking waits for the same arrival signal. Reduced-motion navigation
renders the new planet synchronously because that scene has no recurring render loop.

[orbit-arrival.mjs](../../tests/orbit-arrival.mjs) passes **25/25 checks** with real Three.js
camera flights on SwiftShader: initial commit, interplanet clicks, revisits, cold/lazy Sol
arrival, mobile, reduced motion, and a module download held for 2.2 seconds.
[Arrival samples](arrival.json) assert that every painted belt sample belongs to its own
visible planet. [The settled WebGL screenshot](diag/arrival-settled.png) confirms the full
planet/belt scene; software rendering is not a performance benchmark.

The motion suite passes **29/29 checks**, additionally covering invalid/stale projections,
queued docking, immediate flight invalidation, and failed-scene recovery. The interaction
suite now waits for visible/non-inert controls, not just a mounted dock, and its injected
projection error explicitly uses a live scene (failed scenes intentionally skip projection).
These changes preserve the interaction and rollback assertions; they do not skip them.
Mobile/reduced fallback coverage and the 19 animation assertions pass. The older refinement
results above remain historical; current measurements are in the generated JSON artifacts.

## Airbrake sandbox, accessibility and real-hardware motion · October 15, 2026

The five limitations this report used to carry are closed. What closed them, and the measurements
that say so, are below.

### Real hardware, measured

A third listener now runs with the GPU live (`--headless=new --enable-gpu --use-angle=metal`,
port `9229`). [gpu-motion.mjs](../../tests/gpu-motion.mjs) asserts the renderer is hardware before
it measures anything, then measures pacing instead of asserting it. All **13 checks pass**, writing
[gpu-motion.json](gpu-motion.json).

| What | Measurement |
| --- | --- |
| Renderer | `ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro)` — not SwiftShader |
| Sol landing scene | **60.1 fps**, mean frame gap 16.64 ms, max 16.8 ms, **0 long frames** |
| Docked planet, steady state | **60.4 fps**, `LayoutCount 0`, `LayoutDuration 0` over 2.5 s |
| Docked planet, opening | `LayoutCount 1` — the reading panel mounting once, never recurring |
| Airbrake sandbox | **151 canvas paints in 151 frames** at 60.2 fps, 0 long frames |
| Transfer console | 60.1 fps, max gap 16.8 ms, 0 long frames |

That replaces the SwiftShader numbers (15–25 fps, 50–70 ms tasks) as the performance evidence;
the software listener stays for the no-WebGL compositor path it is good at. Screenshots from the
GPU listener: [gpu-sol.png](diag/gpu-sol.png), [gpu-docked.png](diag/gpu-docked.png),
[gpu-airbrake.png](diag/gpu-airbrake.png).

The previous report also claimed that reading a *paused* animation's computed `transform` inside
one long-running page expression returns stale values, so samples had to cross the CDP boundary.
That is measured here and is false: seeking `sunPulse` to four progress points inside a single
expression returns four distinct transforms, and one seek read in-page and again from a separate
expression returns the identical matrix (`matrix(1.04592, 0, 0, 1.04592, -390, -390)`). In-page
sampling is trustworthy, and the stale-value note has been removed from
[the README](../../README.md) as well.

### The accessibility tree, and announcements that actually fire

[a11y-mobile.mjs](../../tests/a11y-mobile.mjs) asserts what the browser hands a screen reader,
then asserts that the behaviour behind it fires. **19/19 checks pass**, writing
[verification.json](../../reports/a11y/verification.json).

Both sim panels are named `group`s, both charts are named `image`s rather than blank canvases, the
shear control is a `button` carrying a `pressed` state, and each sim carries a `status` region with
`live: polite` and `atomic: true`. Those regions are not decoration: a real click, a real Enter key
and a real finger tap each produce the sentence a screen reader would read —
*“Wind shear queued. It applies 2.4 seconds into the next flight…”*, then, once the peak can no
longer change, *“Flight complete. Apogee 815 feet, inside the 800 to 820 foot target band.”* The
transfer console reports its fault and its recovery the same way. The sandbox is operable from the
keyboard, and the palette is still a labelled `dialog` with `aria-modal`.

### Phones, driven by touch

At 390×844@3x with real `touchStart`/`touchEnd` input, a tap arms the shear (45 px target), the
palette opens from a tap and a tapped command navigates with no sideways scroll. The suite first
found **26 controls under 44 CSS px** on a phone — dock pills at 32, card buttons at 34, filter
chips at 29, header controls at 24. They now all clear the touch minimum, asserted across every
control outside prose rather than the two that were originally sampled. Links inside sentences are
deliberately left at text size. Screenshots: [touch-airbrake.png](../../reports/a11y/touch-airbrake.png),
[touch-palette.png](../../reports/a11y/touch-palette.png).

One measurement detail worth keeping: cards arrive with a GSAP reveal that scales them to `0.985`,
so a control measured before its reveal reads ~0.7 px under its true size. The suite scrolls the
page through once before measuring, which is why the first run reported a phantom undershoot.

### The app's own preview pane

The pane's ordering bug is fixed and verified where it matters: with `importmap` ahead of
`modulepreload` in every page, the pane reports `window.__scene3d.ok === true` with a live `#scene3d`
canvas, both sim panels expose their `group`/`image`/`status` contract, and its console carries only
benign speculation-rule warnings. That is read from the live pane, not from a listener.

The pane also pauses `requestAnimationFrame` whenever it is not the frontmost, composited window:
rAF callbacks stop, timers fall back to ~1 Hz, and the sandbox holds its last painted frame. Two
consequences, both of which this report previously miscounted as defects:

- A capture from the pane composites only while the pane is the attended webview. It can otherwise
  return the last composited frame, or refuse with *“produced no frames”*. Captures that did land
  were checked against live DOM telemetry at the same moment (one mid-flight frame, one completed
  sheared flight reading `815 ft ✓` and `18 mph`), which is why visual artifacts in this report come
  from the isolated listeners and the pane is used for runtime truth.
- Pausing rAF off-screen is Chrome's occlusion behaviour and exactly the gating the canvases were
  built for: both paint synchronously on first sight and resume through the IntersectionObserver, so
  an occluded pane still shows a real frame instead of an empty canvas. Nothing in the page is owed
  a fix here, and motion is measured on the isolated listeners or in-page within one bounded
  expression rather than by leaving a probe running in a pane that is not on screen.

### Suites after this pass

`bash tests/run-all.sh` runs the whole set in dependency order and prints one summary. All twelve
pass:

| Suite | Result |
| --- | --- |
| `audit-static.mjs` | `0` static problems |
| `js syntax` (`node --check`, every file) | clean |
| `audit-runtime.mjs` | 10/10 pages and the router chain clean |
| `orbit-check.mjs` | 9/9 pages, `LayoutCount 0`, 60 fps, `maxFrameGap` 16.8 ms |
| `orbit-interactions.mjs` | `failures: []` |
| `orbit-fallbacks.mjs` | 9/9 pages, mobile and reduced motion |
| `orbit-arrival.mjs` | 25/25 checks on software WebGL |
| `motion-refinements.mjs` | 29/29 checks |
| `anim-probe.mjs` | 19/19 assertions |
| [`portfolio-check.mjs`](../../tests/portfolio-check.mjs) | 35/35 checks, [verification.json](../portfolio/verification.json) |
| [`a11y-mobile.mjs`](../../tests/a11y-mobile.mjs) | 19/19 checks, [verification.json](../a11y/verification.json) |
| [`gpu-motion.mjs`](../../tests/gpu-motion.mjs) | 13/13 checks, [gpu-motion.json](gpu-motion.json) |

### Boundaries that remain

Two, both about the harness rather than the site:

- No screen-reader *application* was launched, so the speech a person would hear is not measured.
  What is measured is the tree that application consumes, plus the announcements, states and focus
  behaviour that feed it.
- No physical phone was used. Touch is real `Input.dispatchTouchEvent` input against device
  metrics, not a thumb on glass.
