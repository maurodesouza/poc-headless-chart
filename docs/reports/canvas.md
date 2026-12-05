# Report: the headless canvas (Q2) and the hybrid layers (Q3)

Epic B (#10), Issue #6. Verdicts by the rules of [`docs/plan.md`](../plan.md#verdict-rules).
**The numbers are reports, never gates** (AGENTS.md rule 8): they compare only with each other,
taken on one machine in one run.

- **Q2 — yes, with one gap named.** 300 k scatter points on a canvas styled entirely from CSS
  custom properties (token mode), with hover and selection through the core's hit-testing and a
  dark mode switch with no reload, all work (e2e). A drag pan keeps every frame (p95 16.7 ms)
  unthrottled and at 4× CPU, where ECharts drops to a p95 of 117 ms and uPlot to seconds. **The
  gap:** during a continuous wheel zoom the frame p95 is 33 ms unthrottled (ECharts: 16.8) and
  50 ms at 4× (ECharts: 150, uPlot: 3 s): the p50 holds 16.7 ms, the 95th percentile misses one
  frame because of paint spikes (paint p50 5.4 ms, p95 27 ms). The plan's rule asks ~60 fps and
  ~30 fps at p95; the zoom misses it by one frame at both rates.
- **Q3 — yes.** The same series drawn on the canvas and in SVG over it is **pixel-aligned**: no
  solid ink pixel of one layer is more than one device pixel from the other's ink (measured
  distance 0) at DPR 1 and 2, at rest and zoomed; and the canvas paints in the same call stack as
  the commit the SVG overlay renders, so the two never stand a frame apart.
- **Go on.** A canvas renderer is a renderer of the same view: it reuses the core whole
  (downsampling, projection, hit-testing, keyboard), so the hybrid shape is the library's shape.

## Method

As in [`svg.md`](svg.md#method): `pnpm perf`, production builds, Chromium 159 headless, 3 repeats
per case (the tables give the median of the runs), Intel i7-10700F, 30 GB, Linux 7.0. Raw runs:
[`data/scatter-300k.json`](data/scatter-300k.json), [`data/line-1m-canvas.json`](data/line-1m-canvas.json).

- `scatter-300k`: 300 000 points in six clusters (`clusteredScatter`, seed 3), one series per
  cluster, stored **unsorted**. Fragiola: `ChartCanvas` in token mode (2 px squares, a palette
  colour per cluster from `--chart-series-<id>-color`), under `Chart.Plot` (axes, brush, crosshair
  marker, selected points, focus ring) and over a `Chart.Layer` (gridlines). ECharts 6.1: `large:
  true`, `symbolSize: 2`, `inside` data zoom. uPlot 1.6.32: `mode: 2` (faceted), `paths.points()`,
  wheel and drag written in the baseline.
- `line-1m-canvas`: the Q1 walks (3 × 1 M points) on the canvas against the same chart in SVG.
- **The core / paint / React split** (each chart frame, from the command to React's commit):
  "core" is the engine's view (`view-stats`: projection, downsampling for lines), "paint" the
  painter's own time (`paint-stats`), and the rest of "total" is React's render and commit of the
  SVG overlays plus the listener chain.

## Q2: the headless canvas

### Frames during interaction, scatter-300k

| case | renderer | first render | frame p50 / p95 | dropped | core p50 / p95 | paint p50 / p95 | total p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| wheel zoom, 1× | Fragiola canvas | 345 ms | 16.7 / 33.3 | 19 | 1.8 / 7.1 | 5.4 / 27.3 | 14.3 / 46.1 |
| | ECharts | 347 ms | 16.7 / 16.8 | 9 | | | |
| | uPlot | 669 ms | 16.7 / 617 | 277 | | | |
| drag pan, 1× | Fragiola canvas | 346 ms | 16.7 / 16.7 | 0 | 1.4 / 3.0 | 4.2 / 8.7 | 5.9 / 13.1 |
| | ECharts | 338 ms | 16.7 / 16.8 | 9 | | | |
| | uPlot | 760 ms | 16.7 / 483 | 267 | | | |
| wheel zoom, 4× | Fragiola canvas | 445 ms | 16.7 / 50 | 66 | 5.5 / 7.2 | 17.5 / 26.0 | 44.0 / 54.5 |
| | ECharts | 1 239 ms | 66.7 / 150 | 265 | | | |
| | uPlot | 5 120 ms | 16.7 / 3 167 | 310 | | | |
| drag pan, 4× | Fragiola canvas | 432 ms | 16.7 / 16.7 | 0 | 5.4 / 6.3 | 15.2 / 18.8 | 22.9 / 26.6 |
| | ECharts | 1 217 ms | 50 / 117 | 239 | | | |
| | uPlot | 3 027 ms | 16.7 / 2 333 | 398 | | | |
| pointer sweep, 1× / 4× | Fragiola canvas | | 16.7 / 16.8 both | 2 / 1 | | | |
| | ECharts | | 16.7 / 16.8, 16.7 / 16.7 | 1 / 3 | | | |

**Where the time goes.** At 1× a zoom update is core ~2 ms, paint ~5 ms, React's overlays and
the listener chain the rest; the p95 spikes are paint (27 ms). At 4× the paint is the largest
share (15–18 ms p50), the core stays under 8 ms, and React's overlays (axes, gridlines,
selected points) take ~20 ms of the 44 ms total. The paint is the canvas' own cost: 300 k points
written as pixels, then one `putImageData` (decision 17). As path rectangles it cost ~19 ms at 1×
before any frame budget was spent; a fresh `ImageData` per frame (before decision 17 kept the
buffer) doubled the zoom paint p50 (13.9 ms) through garbage collection.

**The gap, read honestly.** ECharts holds 16.8 ms at 1× in the zoom with its own progressive
large mode; it falls apart at 4× (p95 150 ms, 265 dropped frames, 73 long tasks) where the
Fragiola canvas keeps a p50 of one frame. uPlot's scatter (its faceted mode draws every point
as a path) is not built for 300 k points. The p95 spikes at 1× are worth one profile before a
library is built: the candidates are the first paint after the view's size changes (a new
buffer) and the overlays' React commit in the same frame.

**Memory.** The canvas page's JS heap stays at 7–9 MB unthrottled (ECharts 29–35 MB, uPlot
24–39 MB), because the points live once, in `Float64Array`s, and the view is a `Float32Array` per
series.

### Hit-testing and theme

| | 1× | 4× |
| --- | --- | --- |
| first hover after a view change (builds the uniform grid over 300 k points) | 27 ms | 43 ms |
| each later pointer move (`hover-at`: hit test and the hover's commit), p50 / p95 | < 0.1 / 0.2 ms | < 0.1 / 1.0 ms |
| theme switch: token read p50 / p95 | 0.1 / 5 ms | 0.3 / 10 ms |
| theme switch: repaint p50 | 6.4 ms | 31.6 ms |
| theme switch: from the class change to the repainted frame, p50 | 33 ms (2 frames) | 46 ms |

The theme switch is a `class` change on `<html>`: the painter observes it (a `MutationObserver`
and `prefers-color-scheme`), reads the tokens once (`getComputedStyle`, every series' custom
properties) and repaints on the next frame. The e2e test reads a canvas pixel before and after:
`rgb(37, 99, 235)` in light, `rgb(96, 165, 250)` in dark, with no reload.

### Lines on canvas, line-1m-canvas

| case | renderer | frame p50 / p95 | dropped | core p95 | paint p50 / p95 | total p95 |
| --- | --- | --- | --- | --- | --- | --- |
| wheel zoom, 1× | canvas | 16.7 / 33.3 | 26 | 14.3 | 0.4 / 1.0 | 16.7 |
| | SVG | 16.7 / 16.8 | 2 | 16.0 | | 20.6 |
| drag pan, 1× | canvas | 16.7 / 16.7 | 3 | 5.9 | 0.3 / 0.4 | 7.3 |
| | SVG | 16.7 / 16.8 | 1 | 8.7 | | 12.2 |
| wheel zoom, 4× | canvas | 16.7 / 66.7 | 102 | 17.4 | 0.9 / 1.2 | 21.2 |
| | SVG | 16.7 / 16.8 | 3 | 19.3 | | 23.3 |
| drag pan, 4× | canvas | 16.7 / 50 | 102 | 11.4 | 0.9 / 1.2 | 15.2 |
| | SVG | 16.7 / 16.7 | 1 | 14.1 | | 20.2 |

For downsampled lines the canvas is **not** a win: the core already reduced each line to a few
thousand vertices, so SVG's cost is small, and the canvas' measured paint (under 1.2 ms) is only
the recording of the drawing commands. **An open finding:** the canvas lines drop frames at 4×
(p95 50–67 ms) although every chart frame's measured total stays near 21 ms; the time is spent
outside the chart's frame, most likely in Chromium rasterizing the recorded strokes (Canvas 2D
is recorded on the main thread and rasterized later). The SVG chart has no such cost. Lines stay
SVG by default; the canvas is for marks that do not downsample (scatter, heatmaps, dense bars).

### Token mode and paint function mode

- **Token mode** (the default): the canvas' look is CSS custom properties on the canvas element,
  set with classes like any part's style: per series `--chart-series-<id>-{color, line-width,
  point-size, point-shape, area-opacity}`, falling back to `--chart-<token>`, then to the
  element's `color`; `--chart-unselected-opacity` for the clusters with no selected point.
  Theme switches are free for the app: the palette roles change, the painter repaints.
- **Paint function mode**: `paint={(context, mark, state) => …}` draws each series with the 2D
  context (the scenario's `glow` line); state gives the tokens, the selection, the plot and the
  device pixel ratio. The dedupe key includes the function, so a new one repaints.

**What token mode loses against SVG:** CSS selectors per mark (`data-selected:` on one point),
`:hover` styles, transitions, filters, gradients and patterns (unless a paint function draws
them), per-element accessibility (none of the marks is a DOM node; the a11y layer is the DOM
overlay, Q4), and devtools inspection of a mark. A selected or focused point is therefore drawn
in the DOM (`Chart.SelectedPoints`, `Chart.FocusIndicator`), where all of those work again.

## Q3: the hybrid layers

`hybrid-alignment` draws a 5 000-point walk twice: in red on the canvas (2 px) and in blue in SVG
over it (2 px, round caps and joins). The e2e test (`e2e/src/alignment/`) screenshots each layer
alone and compares their ink in the page: for every solid pixel of one (alpha ≥ 0.5), the
Chebyshev distance to the nearest ink of the other (alpha ≥ 0.2); and per pixel column, the offset
between the two strokes' vertical centroids.

| case | max ink distance | centroid offset p50 / p95 / max |
| --- | --- | --- |
| DPR 1, at rest | **0 px** | 0.06 / 0.24 / 0.53 px |
| DPR 2, at rest | **0 px** | 0.12 / 0.53 / 1.29 px |
| DPR 1, zoomed | **0 px** | — / 0.15 / — px |
| DPR 2, zoomed | **0 px** | — / 0.63 / 1.49 px |

The rule (≤ 1 device px) holds everywhere; the centroid offsets over one pixel are columns where
the line is nearly vertical and the two rasterizers spread the ink differently, not an offset of
the line. What makes it hold:

- both layers draw the same projected points (`SeriesView.points`, CSS pixels, from the core);
- the canvas' backing store is the CSS size times the device pixel ratio, rounded, with the
  transform set from the rounded store (`backingStore`), and it is re-measured on a DPR change
  (`matchMedia` on the resolution);
- the canvas, the layer and the plot are all `position: absolute; inset: 0` in the root;
- the painter runs in the engine's `view` notification (decision 16): the SVG overlay commits the
  same view in the same frame, so during a zoom the crosshair, the axes and the marks never
  disagree by a frame.

## Carry-overs from Epic A

- `Chart.Points` and bars are in the contract test (`contract-small`).
- A consumer's callback ref swapped on a mounted part no longer re-runs the engine's attach
  (decision 20).
