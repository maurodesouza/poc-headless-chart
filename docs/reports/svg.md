# Report: downsampling + SVG (Q1) and the headless API (Q6)

Epic A (#5), Issue #4. Verdicts by the rules of [`docs/plan.md`](../plan.md#verdict-rules).
**The numbers are reports, never gates** (AGENTS.md rule 8): they compare only with each other,
taken on one machine in one run.

- **Q1 — yes.** `line-1m` (3 × 1 M points, SVG rendered by React) keeps a frame p95 of 16.7–16.8 ms
  during a continuous wheel zoom and a drag pan, unthrottled and at 4× CPU, where ECharts and
  uPlot reach a frame p95 of 100 ms at 4× (~10 fps at the 95th percentile; their p50 stays at
  16.7 ms). First render is between uPlot's and ECharts'.
- **Q6 — yes.** The three composed scenarios are styled only through `className`, `data-*`,
  children functions and `render`; no `engine.adapter`, no DOM query, no cosmetic inline style
  (enforced by `e2e/src/contract/primitives.test.ts`). Every awkward point is an API change.
- **Go on to Epic B (#10).** The core's view (downsampled pixels, ticks, hit-testing) is fast and
  renderer-agnostic; nothing found here argues against the canvas and hybrid layers.

## Method

- `pnpm perf` (`e2e/src/perf/`), production builds, Chromium 159 headless (frames are paced at
  60 Hz: a frame "p95 16.7 ms" means no frame was missed), 3 repeats per case; the tables give the
  median of the 3 runs. Raw runs: [`data/line-1m.json`](data/line-1m.json),
  [`data/line-1m-area.json`](data/line-1m-area.json).
- Machine: Intel Core i7-10700F (16 threads), 30 GB, Linux 7.0, Node 26.
- Each case: a fresh page load (first render), then 5 s of one scripted interaction: continuous
  wheel zoom (in for 2.5 s, out for 2.5 s), drag pan (a sine swing after zooming to ~10 %), or a
  pointer sweep (hover). CPU unthrottled and at 4× (`Emulation.setCPUThrottlingRate`).
- The three renderers draw the same seeded data (`randomWalk`, seed 1, one point a minute from
  2025-01-01) in the same 992 × 420 px box. ECharts 6.1: canvas, `sampling: "lttb"`, `inside` data
  zoom. uPlot 1.6.32: canvas, its own decimation; wheel zoom and drag pan written in the baseline
  (uPlot has none). Fragiola: SVG `path`s from the core's min-max downsampling (decision 1), with
  the block index (decision 12).
- "core" is the engine's view computation (downsample + project + path strings, `view-stats`);
  "frame total" runs from the command (a model middleware) to React's commit (a layout effect).
- **The input rate bounds the chart's updates.** Playwright's scripted wheel and drag events
  reach the page at about 16 (zoom) to 27 (pan) a second, so the chart updated on 77–145 of the
  ~310 frames of a 5 s run (at 4×: 61–76). The page's frame p95 therefore includes idle frames;
  the per-update cost is the "frame total" column, which is the number to read for "does an
  update fit a frame". The baselines get the same input, so the comparison holds.

## Q1: volume through downsampling and SVG

### line-1m

| CPU | renderer | interaction | first render (ms) | frame p50 | frame p95 | frame max | dropped frames | long tasks | heap (MB) | core p50 / p95 | frame total p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1× | **Fragiola** | wheel zoom | 345 | 16.7 | **16.8** | 33.4 | 2 | 0 | 17.8 | 7.0 / 14.7 | 8.9 / 18.6 |
| 1× | **Fragiola** | drag pan | 348 | 16.7 | **16.7** | 16.8 | 0 | 0 | 23.8 | 3.1 / 5.0 | 4.2 / 6.7 |
| 1× | **Fragiola** | hover sweep | 331 | 16.7 | 16.8 | 33.4 | 2 | 0 | 23.8 | | |
| 1× | ECharts | wheel zoom | 414 | 16.7 | 33.4 | 50.0 | 53 | 10 | 18.7 | | |
| 1× | ECharts | drag pan | 434 | 16.7 | 33.3 | 33.4 | 23 | 0 | 22.0 | | |
| 1× | ECharts | hover sweep | 405 | 16.7 | 16.7 | 16.8 | 0 | 0 | 31.9 | | |
| 1× | uPlot | wheel zoom | 187 | 16.7 | 16.8 | 33.4 | 3 | 0 | 31.1 | | |
| 1× | uPlot | drag pan | 215 | 16.7 | 16.8 | 16.8 | 0 | 0 | 42.0 | | |
| 1× | uPlot | hover sweep | 196 | 16.7 | 16.8 | 16.8 | 0 | 0 | 43.0 | | |
| 4× | **Fragiola** | wheel zoom | 846 | 16.7 | **16.7** | 33.4 | 2 | 0 | 58.0 | 13.7 / 19.9 | 17.1 / 25.3 |
| 4× | **Fragiola** | drag pan | 832 | 16.7 | **16.7** | 16.8 | 0 | 0 | 73.9 | 11.3 / 13.0 | 15.8 / 17.7 |
| 4× | **Fragiola** | hover sweep | 836 | 16.7 | 16.8 | 16.8 | 0 | 0 | 44.8 | | |
| 4× | ECharts | wheel zoom | 1519 | 16.7 | 100.0 | 133.3 | 149 | 31 | 34.9 | | |
| 4× | ECharts | drag pan | 1579 | 16.7 | 100.1 | 116.7 | 172 | 34 | 32.6 | | |
| 4× | ECharts | hover sweep | 1560 | 16.7 | 16.8 | 33.3 | 2 | 0 | 39.2 | | |
| 4× | uPlot | wheel zoom | 730 | 16.7 | 100.0 | 133.4 | 143 | 32 | 42.6 | | |
| 4× | uPlot | drag pan | 749 | 16.7 | 50.0 | 50.1 | 105 | 35 | 53.7 | | |
| 4× | uPlot | hover sweep | 749 | 16.7 | 16.8 | 16.8 | 0 | 0 | 42.8 | | |

**DOM size.** The whole `line-1m` page has 121–206 elements, of which 74–155 are SVG (three
`path`s of at most 4 × 920 = 3 680 vertices each on the 920 px plot, the ticks, gridlines,
crosshair): a million points per series
become at most four vertices per pixel column. ECharts' and uPlot's pages have 28 and 46
elements (one canvas each).

**Core against React.** At 4× during the wheel zoom the frame takes ~17 ms (p50) from command to
commit, of which ~14 ms is the core and ~3.5 ms React's render and commit of three long `d`
strings and the moved ticks. The core is the cost to watch, not React: the frame's p95 is 25 ms
total, still inside one 33 ms frame at 4× and inside 16.7 ms unthrottled (18.6 ms p95 at 1×: the
odd frame where a zoom-out spans the whole range). The core's own bench (`pnpm bench`,
[`data/core-bench.json`](data/core-bench.json), at 2 000 buckets, wider than the page's 920 px):
3 × 1 M min-max at full range 3.7 ms with the block index (23 ms without), at a 10 % zoom 3.1 ms;
paths for 3 × ~7 800 points 3.3 ms.

Read with the input-rate note above: at 4× the median update takes ~17 ms and the p95 ~25 ms
from command to commit, inside the ~33 ms budget of the 30 fps rule but not inside 16.7 ms; at
1× the p95 update (18.6 ms) slightly exceeds a 60 Hz frame on the odd zoom-out spanning the whole
range, which the page's frames absorbed (2 dropped frames in 5 s).

**What changed on the way.** The first run, before the block index, had the core at a p95 of
~106 ms per frame during the 4× wheel zoom (each zoom-out frame scanned the full 3 M points), and
the frame p95 at 67 ms: a "no" at 4×. The block index (decision 12) fixed it in the core; nothing
in the React adapter needed to change.

### line-1m-area (Fragiola only)

| CPU | interaction | first render (ms) | frame p95 | dropped | core p50 / p95 | frame total p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| 1× | wheel zoom | 332 | 16.8 | 0 | 5.4 / 15.0 | 7.3 / 20.0 |
| 1× | hover sweep | 363 | 16.8 | 3 | | |
| 4× | wheel zoom | 812 | 33.3 | 18 | 18.6 / 24.4 | 23.3 / 30.2 |
| 4× | hover sweep | 813 | 16.7 | 0 | | |

Areas cost one more path string per series (the fill and its line): at 4× the zoom drops a
frame now and then (p95 one 33 ms frame), still within the ~30 fps rule.

### Verdict Q1: yes

- **~60 fps unthrottled** (p95 ≤ ~17 ms): wheel zoom 16.8, drag pan 16.7. ✔
- **~30 fps at 4× CPU** (p95 ≤ ~33 ms): wheel zoom 16.7, drag pan 16.7 (areas: 33.3). ✔
- **First render in the same order as the baselines:** 345 ms against uPlot's 187 ms and ECharts'
  414 ms (4×: 846 against 730 and 1 519). ✔ (Each page builds the same 3 M-point dataset before
  its first render; the Fragiola page also builds the min-max block index then.)

The heap is in the same range as the baselines (18–74 MB against 19–54 MB). On this machine the
Fragiola renderer kept its frames during zoom and pan where both canvas baselines dropped to
~10 fps at 4×; the likely difference is the work per update over the visible points (ECharts runs LTTB over
them, uPlot decimates them per pixel while building its path, every frame) against the core's
block index, not SVG against canvas; this run does not profile the baselines to confirm it.

## Q6: the headless API

### What each scenario took

| scenario | lines (Biome-formatted `.tsx`) | uses |
| --- | --- | --- |
| `line-1m` + `line-1m-area` (`line-chart-1m.tsx`, shared) | 157 | `Chart.Root`, `Plot`, `Gridlines`, `Series` + `Line`/`Area`, `Brush`, `Axis` + `AxisTick` ×2, `Crosshair` + `CrosshairLine`/`CrosshairMarker`, `Tooltip` (class by `state.side`), `Legend` + `LegendItem`; tick labels by `axis.interval` through `Intl` |
| `bars-composition` | 157 | two charts (grouped, stacked) from one function; `Bars` + `Bar` with `data-hovered`, `data-selected`; `LegendItem` with `data-hidden`; `AxisLine`; dark theme by the palette roles only |
| `custom-render` | 189 | value ticks as pills, month-start ticks by a `data-*` the app adds to `AxisTick`, a dashed series by `className` of the state, the tooltip replaced with `render` (an `aside`), a legend built on `useChartLegendItem`, a readout outside the plot on `useChartHover` |

About half of each file is the app's own content (names, colours, formats, the document); the
chart composition itself is 30–40 lines of JSX. Each scenario passes axe (light theme; the bars
in light and dark).

### Awkward points (each an API change, none an architecture change)

1. **A bare `Chart.Line` fills black.** SVG's default `fill` is black, so every line needs
   `fill-none`. Headless by design; the final library should say so in the part's docs, or ship
   the class in a recipe.
2. **An axis with a line and ticks takes two `Chart.Axis`** (`children` is either nodes or a
   per-tick function). A `Chart.AxisTicks` sub-part (children function) inside one `Chart.Axis`
   would compose both.
3. **An area's outline.** The area path is closed down to zero, so its stroke outlined the whole
   shape. Fixed during the Issue by an API addition: `SeriesView.line` and drawing `Chart.Area`
   (fill) plus `Chart.Line` (stroke) in one series (decision 11).
4. **The tooltip's offset relies on Tailwind 4's separate `translate` property:** the part
   positions with `transform` (structural), the app offsets with `translate-*`. With a CSS tool
   that writes `transform` the two would clash; a part prop for an offset, or a wrapper element,
   would remove the dependency.
5. **Collection children must be stable functions** for the fewest re-renders (`MemoCall`): an
   inline arrow re-calls every series on each app render. Correct but easy to miss; the docs
   should lead with module-level functions.
6. **Ids are strings.** Part types are not generic over the series registry (decision 13): a typo
   in `seriesId` or `axisId` renders nothing instead of failing to compile.
7. **Colours per series are the app's mapping** (`itemClassName` by `state.seriesId`): fine, but a
   `data-series-index` would let one CSS rule colour series by order.

### Verdict Q6: yes

All three scenarios are styled only through `className` (values and functions of the state),
`data-*`, children functions and `render`; none reaches into `engine.adapter`, queries the DOM or
writes a cosmetic inline style (the e2e contract test checks the inline style of every element
under each chart root against the structural list). The awkward points above are API changes.

## Go on to Epic B

Interim note for #10: the core already computes every pixel (downsampled points as a
`Float32Array` a canvas can draw directly, ticks, hit targets), so the canvas and the hybrid
layers reuse it as it is. To keep in mind there: the core's frame cost at 4× (~14 ms during a
zoom) leaves less room for a canvas redraw plus SVG overlays than the SVG renderer needed; and
decision 4's cost (data outside the model) is Q5's to weigh.
