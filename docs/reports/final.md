# Final report: can `@fragiola/charts` be headless, large, accessible and model-driven?

**Recommendation: go, with changes.** One chart core computed everything but pixels, and drew a
million points per series in SVG, 300 k points on a canvas styled from CSS custom properties, a
keyboard and screen reader layer with no text of its own, and six model API integrations, all
from the same view. No question came back "no". Two came back with a named gap: the canvas'
wheel zoom misses the frame rule at its 95th percentile by one frame, and the screen reader pass
still needs a person. Epic C (#17) then asked Q7, whether the architecture matches or beats
ECharts (canvas and GL) and uPlot from 300 k to 10 M points: **partly**. It is better or equal
up to 1 M points on zoom and pan, unthrottled and at 4× CPU, and on every line case but two small
ones. It was worse at 5 M and 10 M on this machine's software GPU, each case with a named
cause ([performance.md](performance.md)). Epic E (#30) took that up after the maintainer found
ECharts faster at those volumes in Chrome on a real GPU. It named the causes in the main thread
(the hit index built inside the first zoom step, a hit test on every wheel step, the data set made
on the main thread, one WebGL upload, the canvas' exact frame at every step) and fixed them. On
the CPU paths Fragiola is now better than or equal to ECharts' canvas at 5 M and 10 M on zoom,
pan, hover and load, at 1× and 4× CPU (for example a 10 M pan at 4×: 50.3 fps against 31.3).
WebGL against ECharts GL on a GPU is still open: the machine's driver needs a reboot before any
browser can reach the GPU, and `pnpm perf:gpu` is ready for that
([performance.md](performance.md#epic-e-5-m-and-10-m-points-load-zoom-and-pan-the-new-verdict)).

Epic D (#23) asked Q8: can the same architecture offer **every chart type the competitors
offer**, maps and 3D included? The answer is **partly**. The catalogue has 108 types in 11
families:

- **Ten families are proven** by a representative built on the one engine: polar, hierarchy,
  flow, network, statistical, financial, matrix, geographic and 3D, beside Epics A–C's cartesian
  family.
- **3D** counts only with its data table as the reading path.
- **No non-negotiable rule changed.**
- **Three small needs stay open**: animation, text measurement and raster images. They hold back
  five types ([catalogue.md](catalogue.md#the-q8-verdict)).

This page is evidence for the maintainer's decision, not the decision. Nothing in the Fragiola
guidelines was edited; the proposals are at the end.

- Plan and verdict rules: [`docs/plan.md`](../plan.md). Decisions: [`docs/decisions.md`](../decisions.md).
- Reports: [svg.md](svg.md) (Q1, Q6), [canvas.md](canvas.md) (Q2, Q3),
  [accessibility.md](accessibility.md) (Q4), [model-api.md](model-api.md) (Q5),
  [performance.md](performance.md) (Q7), [catalogue.md](catalogue.md) (Q8), [zero-deps.md](zero-deps.md),
  [production-scope.md](production-scope.md).
- Still open: [screen-readers.md](screen-readers.md) (pending, needs a person).
- Data: [`data/`](data/). All numbers are reports from one machine (Intel i7-10700F, Chromium
  159 headless); they compare only with each other.

## Answers

| # | question | verdict | key numbers | evidence |
| --- | --- | --- | --- | --- |
| Q1 | Large data in SVG through downsampling | **yes** | `line-1m` (3 × 1 M points): frame p95 16.7–16.8 ms during zoom and pan, unthrottled and at 4× CPU; ECharts and uPlot reach a p95 of 50–100 ms at 4× | [svg.md](svg.md) |
| Q2 | A headless canvas (300 k points, tokens, theme, hit-testing) | **yes, with one gap** | drag pan p95 16.7 ms at 1× and 4× (ECharts 117 ms at 4×); wheel zoom p95 33 ms at 1× (ECharts 16.8) and 50 ms at 4× (ECharts 150, uPlot 3 s); hover 0.2 ms p95 per move; a theme switch repaints in 2 frames with no reload | [canvas.md](canvas.md) |
| Q3 | Hybrid layers aligned | **yes** | ink distance between the canvas and SVG strokes: 0 px at DPR 1 and 2, at rest and zoomed; the canvas paints in the SVG overlay's frame | [canvas.md](canvas.md#q3-the-hybrid-layers) |
| Q4 | Accessibility (keyboard, screen readers, canvas too) | **yes, provisional** | every key on SVG and canvas in e2e (a million-point line and 300 k unsorted points included); axe: 0 violations; the library writes no announcement text (contract test); **the screen reader pass is pending a person** | [accessibility.md](accessibility.md), [screen-readers.md](screen-readers.md) |
| Q5 | Interaction state through the model API | **yes** | six app scenarios over `run` / `subscribe` / `dispatch` / middleware; ~0.02 ms per gesture step (0.1 ms at 4×) against a 16.7 ms frame | [model-api.md](model-api.md) |
| Q6 | A pleasant headless API | **yes** | every scenario styled by `className`, `data-*`, children functions and `render` only (contract test on all 15 scenarios); 7 awkward points, all API changes | [svg.md](svg.md#q6-the-headless-api) |
| Q7 | Match or beat ECharts, ECharts GL and uPlot from 300 k to 10 M points | **partly** | better or equal in 44 of 48 cases after Epic E: `scatter-1m` zoom 4× 36.8 fps (ECharts 26.4), `line-10m` zoom 1× 53.6 (uPlot 25.8), `scatter-10m` pan 4× 50.3 (ECharts 31.3); the 11 cases at 5 M and 10 M that were worse (zoom, pan, hover) are better or equal on the CPU paths since Epic E; worse in four small cases (A, D, E); WebGL against ECharts GL on a real GPU still unmeasured (software only on this machine until a reboot) | [performance.md](performance.md#epic-e-5-m-and-10-m-points-load-zoom-and-pan-the-new-verdict) |
| Q8 | One architecture for every competitor chart type, maps and 3D included | **partly** | 108 types in 11 families; ten families proven: the cartesian one from Epics A–C and nine new ones built on the same engine through `ChartLayout`, each keeping every rule (contract, keyboard and axe in e2e on SVG, canvas and WebGL); since Epic H every family draws from mark buffers through one pipeline, and its zoom, pan, camera and force steps run no layout; against ECharts or ECharts GL on every scenario, 230 of 233 rows are not worse (software only) and the 3 others have causes outside the chart's work; `candles-1m` keeps 56–58 fps on zoom and pan at 4× CPU where ECharts drops to 2–8; three open needs (animation, text measurement, raster images) for five types; 3D's reading path is the data table | [catalogue.md](catalogue.md), [performance.md](performance.md#epic-h-every-family-on-the-render-pipeline-measured-once-against-echarts), [performance.md](performance.md#epic-d-the-families) |

## Comparison with ECharts and uPlot

Same seeded data, same 992 × 420 px box, same scripted input, same machine and run. This is not
a claim of being faster: it shows where each gap is, and why. The table is Epic B's (frame times
from `requestAnimationFrame`, input awaited); Epic C replaced the harness with presented frames
from a Chromium trace and 60 Hz input that does not wait (decision 28), changed the canvas
painter, and re-measured everything up to 10 M points: [performance.md](performance.md) holds the
current numbers.

| scenario | Fragiola | ECharts 6.1 | uPlot 1.6 |
| --- | --- | --- | --- |
| `line-1m`, wheel zoom, frame p95 1× / 4× | 16.8 / 16.7 ms (SVG) | 33.4 / 100 ms | 16.8 / 100 ms |
| `line-1m`, drag pan, frame p95 1× / 4× | 16.7 / 16.7 ms | 33.3 / 100 ms | 16.8 / 50 ms |
| `line-1m`, first render 1× / 4× | 345 / 846 ms | 414 / 1 519 ms | 187 / 730 ms |
| `scatter-300k`, wheel zoom, frame p95 1× / 4× | 33.3 / 50 ms (canvas) | 16.8 / 150 ms | 617 / 3 167 ms |
| `scatter-300k`, drag pan, frame p95 1× / 4× | 16.7 / 16.7 ms | 16.8 / 117 ms | 483 / 2 333 ms |
| `scatter-300k`, first render 1× / 4× | 345 / 445 ms | 347 / 1 239 ms | 669 / 5 120 ms |
| `scatter-300k`, JS heap during zoom 1× | 7 MB | 29 MB | 24 MB |

Where the gaps are:

- **ECharts was ahead unthrottled on the scatter zoom** (16.8 vs 33 ms p95). Epic C's trace
  named the cause (the hover index rebuilt on every step, and every point repainted per step)
  and fixed it: `scatter-300k` zoom now presents 58.2 fps unthrottled against ECharts' 55.2, and
  47.1 at 4× against 26.6 ([performance.md](performance.md#causes)).
- **Under CPU pressure the core's design wins**: precomputed views (`Float32Array` pixels,
  min-max downsampling with a block index, a uniform grid for hits) keep the per-update work
  bounded, where ECharts and uPlot redo more per frame.
- **Downsampled lines do not need a canvas up to ~1 M points.** In Epic B the SVG `line-1m`
  beat `line-1m-canvas` at 4× (Skia rasterizing the wide stroke, outside the measured frame).
  Epic C fills the stroke's ink instead (decision 33), and the canvas now leads past 1 M points
  (`line-10m` pan 4× 35.8 fps against SVG's 17.8), so lines stay SVG by default and the canvas is
  the choice for the biggest ones ([which renderer when](performance.md#which-renderer-when)).

## Costs

### Zero dependencies ([zero-deps.md](zero-deps.md))

- The core is **5 732 lines of code** (6 624 with comments): the math (scales, ticks, time zones,
  downsampling, geometry, hit-testing) is 1 228 of them; the model API 1 685; the engine 1 528;
  the keyboard 403; the canvas painter 738. The React adapter is 2 058.
- Epic D roughly doubled the core. Counting every non-blank, non-comment line of
  `packages/core/src` (a coarser count than the one above), it went from 8 076 to 16 512 lines.
  Of those, 7 140 are the families: coordinate systems, marks, transforms, polar, stats, layouts,
  geo, the camera and the 3D scene. The families are written from their published algorithms
  (squarified treemap, Kahn layering, Barnes-Hut, Douglas-Peucker, the Equal Earth formulas,
  Tukey's quartiles, Gaussian KDE), with no library code (rule 6) and still with zero
  dependencies.
- Still missing against d3's scope: pow, symlog and ordinal scales, curves, stack offsets, week
  ticks and tick formatting helpers. Log and sequential scales, binning, quartiles, density,
  projections and hierarchy layouts came with Epic D. None blocked a scenario.
- Effort to production scope: weeks for one person, concentrated in scales and ticks (already
  paid for time) and in hardening (touch devices, append path) ([production-scope.md](production-scope.md)).

### Size (a report, not a budget)

`pnpm size` ([`data/size.json`](data/size.json)): every subject bundled with the same Vite 8.3.8
library build (ES module, minified, React and React DOM external), gzip level 9.

| subject | minified | gzipped | Epic C |
| --- | --- | --- | --- |
| `@poc/chart` (everything) | 95.2 KB | **28.8 KB** | 21.7 KB |
| `@poc/chart`, as a line chart uses it | 73.9 KB | 22.0 KB | 19.7 KB |
| `@poc/chart/canvas` (opt-in, with the marks painter) | 24.1 KB | **8.1 KB** | 7.0 KB |
| `@poc/chart/webgl` (opt-in, with the 3D scene) | 43.1 KB | **13.7 KB** | 5.3 KB |
| `@poc/chart/polar` (opt-in) | 18.9 KB | **6.0 KB** | |
| `@poc/chart/stats` (opt-in) | 23.8 KB | **7.5 KB** | |
| `@poc/chart/layout` (opt-in) | 39.6 KB | **11.7 KB** | |
| `@poc/chart/geo` (opt-in) | 34.7 KB | **10.9 KB** | |
| `@poc/chart/worker` (opt-in, both sides) | 27.4 KB | 8.9 KB | 8.9 KB |
| `@poc/chart/worker`, worker side | 7.0 KB | 2.6 KB | 2.6 KB |
| `@poc/chart-react` (with the core) | 123.7 KB | **35.8 KB** | 28.1 KB |
| `@poc/chart-react` + canvas | 148.1 KB | 43.3 KB | 34.3 KB |
| `@poc/chart-react` + WebGL | 158.2 KB | 46.4 KB | 32.9 KB |
| `@poc/chart-react` + worker | 150.5 KB | 43.9 KB | 36.2 KB |
| `@poc/chart-react` + polar | 133.7 KB | 38.8 KB | |
| `@poc/chart-react` + stats | 137.7 KB | 39.7 KB | |
| `@poc/chart-react` + layout | 155.1 KB | 44.7 KB | |
| `@poc/chart-react` + geo | 151.0 KB | 44.0 KB | |
| `@poc/chart-react`, every family | 259.1 KB | **74.0 KB** | |
| ECharts, full | 1 497.9 KB | 420.5 KB | |
| ECharts, tree-shaken line + scatter | 738.3 KB | 208.7 KB | |
| ECharts + ECharts GL (`scatterGL`) | 1 166.4 KB | 309.7 KB | |
| ECharts GL, full | 2 236.1 KB | 599.5 KB | |
| uPlot | 70.4 KB | 24.2 KB | |
| Recharts 3.11, a line chart | 604.8 KB | 144.9 KB | |

The whole React stack with the canvas is less than two uPlots and a fifth of a tree-shaken
ECharts. With every family (ten of the catalogue's eleven, maps and 3D included) it is 74 KB, a
sixth of full ECharts, which offers a comparable catalogue. The comparison is of size class, not
a win: no geometry ships, and ECharts has types the POC only plans. Epic D grew the main entry by
7 KB gzipped. The layout plumbing, the marks and guides, the transforms and the log and sequential
scales went into it (decisions 41, 42, 45), so a line chart pays 2.3 KB more than in Epic C. Every
family stays out of the main entry.

The core shakes only a little: a line chart keeps 76 % of it (91 % in Epic C), because the
engine reaches every domain. v1
should split the engine's optional parts (brush, keyboard, announcements) behind subpaths if size
starts to matter.

## Recommendation: go, with changes

### v1: `@fragiola/charts` core + React

- **Renderers:** SVG by default; the canvas as the opt-in subpath (`/canvas`) for scatter,
  dense bars, heatmaps and the biggest lines, and big scatter without a GPU (its progressive path,
  Epic E); the worker (`/worker`) for scatter at a million points and more when the main thread
  is busy; WebGL (`/webgl`) on a hardware GPU, once measured there (`pnpm perf:gpu`). The
  app picks one per chart from the [table](performance.md#which-renderer-when); the library never
  switches by itself. All draw the core's view; the layer order is the DOM order
  (`Chart.Layer`, canvas, `Chart.Plot`).
- **Chart types:** line, area, bar (grouped, stacked) and scatter, on time, linear, band and log
  axes. After v1, the families follow in the order of
  [production-scope.md](production-scope.md#the-full-catalogue-epic-d-q8), each as an opt-in
  subpath: statistical, financial and matrix; then polar; then hierarchy, flow and network; then
  geographic; then 3D. The `ChartLayout` contract (decision 41) is what each family implements.
- **Features as subpaths or keys:** canvas (`/canvas`), the keyboard parts and the data table in
  the main entry (accessibility is not optional), downsampling always on.
- **API changes found by Q6, Q5 and Q4** (none architectural):
  - `Chart.AxisTicks` inside one `Chart.Axis` (line and ticks in one part);
  - a tooltip offset prop or wrapper (no reliance on Tailwind's separate `translate`);
  - docs leading with module-level children functions (`MemoCall`);
  - typed series and axis ids (a generic registry, deferred by decision 13);
  - `data-series-index` on series parts, for colouring by order;
  - `data.append` (incremental extent, order check and block index) for live feeds;
  - `hover-at-value` on the engine, for synced crosshairs without a shared layout;
  - possibly `get("restore-commands", target)` for undo and URL state.
- **The accessibility pattern:** the plot as one tab stop (`role="group"`, the app's name and
  role description), points focused as model state, a DOM focus indicator, announcements as
  records with the commit's meta, the app's formatter in a throttled polite live region, a
  virtualised data table. The same for SVG and canvas. Pending the screen reader pass, and the
  `group` vs `application` question it answers.
- **Data outside the model** as the rule for high-volume libraries (proposal below).

### v2

Brushing on two axes, annotations and reference lines, export (PNG, SVG, CSV), a second
framework adapter (the core is framework-free: Vue or Svelte next), sonification. Then the
catalogue's three open needs, each small and none touching a rule:

- animation, as a host clock that interpolates the view;
- text measurement, as an app-injected `measure`;
- raster images, as an image part placed by the viewport.

### Risks left

- WebGL has only been measured on a software GPU (SwiftShader): its value on users' machines is
  a hypothesis until `pnpm perf:gpu` runs after a reboot (Epic E). The CPU side is settled: a
  zoom or pan step reads no values (tested), while ECharts GL re-projects every point per frame.
- (Closed by Epic E: at 5 M and 10 M points the CPU paths lost to ECharts' progressive canvas on
  zoom and pan, and the hit test passed a frame at 10 M; now better or equal, see
  [performance.md](performance.md#epic-e-5-m-and-10-m-points-load-zoom-and-pan-the-new-verdict).)
- (Closed by Epic C: the canvas zoom's p95 spikes and the canvas lines' lost frames were named
  by the trace and fixed, decisions 29–33.)
- NVDA's handling of a focusable `group` (manual pass).
- Touch: pinch zoom is implemented and unit-tested, but never run on a real device.
- Every number comes from one desktop machine with CPU throttling as the low-end proxy.
- 3D's accessibility: the keyboard and the announcements orient a reader, but depth and occlusion
  do not reach a screen reader. The data table is the reading path, and a person should judge
  whether that is enough (Q8).
- The families were measured once each, at one volume each: Epic D's run (decision 52), then
  Epic H's matrix of every scenario against ECharts or ECharts GL, software only. Epic H closed
  the 100 000 map points (zoom 58.2 / 57.9 fps at 1× / 4× against ECharts' 59.0 / 54.9, 0
  dropped frames on hover); 3 rows of 233 stay worse, each with a cause outside the chart's
  work ([performance.md](performance.md#epic-h-every-family-on-the-render-pipeline-measured-once-against-echarts)).

## What a person must still check

- The screen reader pass: NVDA with Firefox and Chrome, VoiceOver with Safari, on `a11y-line`
  and `a11y-scatter` ([screen-readers.md](screen-readers.md)). Q4 stays provisional until then.
- Real devices: pinch zoom and pan on a phone and a tablet; a low-end phone for the 300 k scatter
  and the million-point line.

## Proposed guideline changes (proposals only)

Nothing below was applied to `~/organizations/fragiola/guidelines`.

1. **Data outside the model, for high-volume libraries** (`architecture/model-api.md`): a model
   holds descriptors and interaction state; bulk values live in a store keyed by entity id, with
   revisions, and references into it are `{ entityId, index }` the app remaps when it replaces
   data. `get("<x>-json")` saves the descriptors; the app saves the data beside them.
2. **The canvas token convention** (`components/primitives.md`): a canvas part is styled by CSS
   custom properties on its element (`--<lib>-<token>`, per item `--<lib>-<item>-<id>-<token>`),
   set by classes like any part's style, read once per theme change; a paint function is the
   escape hatch.
3. **Announcements as records** (`components/primitives.md`, accessibility): a library that must
   announce emits typed records with the commit's meta; the app's formatter turns them into text
   in a live region part. This keeps "no text of its own" for live regions too.
4. **Layers in DOM order** for hybrid renderers: no `z-index` API, the app's JSX is the stack.
