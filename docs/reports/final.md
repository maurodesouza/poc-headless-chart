# Final report: can `@fragiola/charts` be headless, large, accessible and model-driven?

**Recommendation: go, with changes.** One chart core computed everything but pixels, and drew a
million points per series in SVG, 300 k points on a canvas styled from CSS custom properties, a
keyboard and screen reader layer with no text of its own, and six model API integrations, all
from the same view. No question came back "no". Two came back with a named gap: the canvas'
wheel zoom misses the frame rule at its 95th percentile by one frame, and the screen reader pass
still needs a person. Epic C (#17) then asked Q7, whether the architecture matches or beats
ECharts (canvas and GL) and uPlot from 300 k to 10 M points: **partly**. It is better or equal
up to 1 M points on zoom and pan, unthrottled and at 4× CPU, and on every line case but two small
ones; it is worse at 5 M and 10 M on this machine's software GPU, each case with a named cause
([performance.md](performance.md)).

This page is evidence for the maintainer's decision, not the decision. Nothing in the Fragiola
guidelines was edited; the proposals are at the end.

- Plan and verdict rules: [`docs/plan.md`](../plan.md). Decisions: [`docs/decisions.md`](../decisions.md).
- Reports: [svg.md](svg.md) (Q1, Q6), [canvas.md](canvas.md) (Q2, Q3),
  [accessibility.md](accessibility.md) (Q4), [model-api.md](model-api.md) (Q5),
  [performance.md](performance.md) (Q7), [zero-deps.md](zero-deps.md),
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
| Q7 | Match or beat ECharts, ECharts GL and uPlot from 300 k to 10 M points | **partly** | better or equal in 33 of 48 cases: `scatter-1m` zoom 4× 36.8 fps (ECharts 26.4), `line-10m` zoom 1× 53.6 (uPlot 25.8); worse at 5 M and 10 M zoom and pan (canvas 23–37 fps unthrottled against ECharts' progressive 47–55), hover at 5 M and 10 M (the hit test), and three small cases; WebGL unmeasured on a real GPU | [performance.md](performance.md#q7) |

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
- Still missing against d3's scope: log / pow / symlog / ordinal / sequential scales, curves,
  stack offsets, week ticks, tick formatting helpers, binning. None blocked a scenario.
- Effort to production scope: weeks for one person, concentrated in scales and ticks (already
  paid for time) and in hardening (touch devices, append path) ([production-scope.md](production-scope.md)).

### Size (a report, not a budget)

`pnpm size` ([`data/size.json`](data/size.json)): every subject bundled with the same Vite 8.3.8
library build (ES module, minified, React and React DOM external), gzip level 9.

| subject | minified | gzipped |
| --- | --- | --- |
| `@poc/chart` (everything) | 71.8 KB | **21.7 KB** |
| `@poc/chart`, as a line chart uses it | 65.6 KB | 19.7 KB |
| `@poc/chart/canvas` (opt-in) | 20.3 KB | **7.0 KB** |
| `@poc/chart/webgl` (opt-in) | 14.7 KB | **5.3 KB** |
| `@poc/chart/worker` (opt-in, page side) | 26.7 KB | 8.7 KB |
| `@poc/chart/worker`, worker side | 6.8 KB | 2.6 KB |
| `@poc/chart-react` (with the core) | 97.5 KB | **28.1 KB** |
| `@poc/chart-react` + canvas | 117.1 KB | 34.3 KB |
| `@poc/chart-react` + WebGL | 112.1 KB | 32.8 KB |
| `@poc/chart-react` + worker | 123.7 KB | 36.0 KB |
| ECharts, full | 1 497.9 KB | 420.5 KB |
| ECharts, tree-shaken line + scatter | 738.3 KB | 208.7 KB |
| ECharts + ECharts GL (`scatterGL`) | 1 166.4 KB | 309.7 KB |
| ECharts GL, full | 2 236.1 KB | 599.5 KB |
| uPlot | 70.4 KB | 24.2 KB |
| Recharts 3.11, a line chart | 604.8 KB | 144.9 KB |

The whole React stack with the canvas is about one and a half uPlots and a sixth of a tree-shaken
ECharts; the POC has fewer chart types than either, so this is a size class, not a win. The core
barely shakes (a line chart keeps 91 % of it), because the engine reaches every domain: v1
should split the engine's optional parts (brush, keyboard, announcements) behind subpaths if size
starts to matter.

## Recommendation: go, with changes

### v1: `@fragiola/charts` core + React

- **Renderers:** SVG by default; the canvas as the opt-in subpath (`/canvas`) for scatter,
  dense bars, heatmaps and the biggest lines; the worker (`/worker`) for scatter at a million
  points and more when the main thread is busy; WebGL (`/webgl`) once measured on real GPUs. The
  app picks one per chart from the [table](performance.md#which-renderer-when); the library never
  switches by itself. All draw the core's view; the layer order is the DOM order
  (`Chart.Layer`, canvas, `Chart.Plot`).
- **Chart types:** line, area, bar (grouped, stacked), scatter; time, linear and band axes, then
  log.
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
framework adapter (the core is framework-free: Vue or Svelte next), heatmaps and candlesticks on
the canvas, sonification.

### Risks left

- WebGL has only been measured on a software GPU (SwiftShader): its value on users' machines is
  a hypothesis.
- At 5 M and 10 M points the CPU paths lose to ECharts' progressive canvas on zoom and pan, and
  hover's hit test passes a frame at 10 M (fixes named in [performance.md](performance.md#q7)).
- (Closed by Epic C: the canvas zoom's p95 spikes and the canvas lines' lost frames were named
  by the trace and fixed, decisions 29–33.)
- NVDA's handling of a focusable `group` (manual pass).
- Touch: pinch zoom is implemented and unit-tested, but never run on a real device.
- Every number comes from one desktop machine with CPU throttling as the low-end proxy.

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
