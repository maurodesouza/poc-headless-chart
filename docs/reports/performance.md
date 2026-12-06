# Report: frames at volume, and how Fragiola compares (Q7)

Epic C (#17), Issues #13–#16. Verdict by the rule of [`docs/plan.md`](../plan.md#verdict-rules).
**The numbers are reports, never gates** (AGENTS.md rule 8): they compare only with each other,
taken on one machine, and nothing in the repository asserts a time or a size.

- **Q7 — partly.** Up to 1 M points Fragiola's best renderer is **better or equal** than the best
  of ECharts, ECharts GL and uPlot on zoom and pan, unthrottled and at 4× CPU (often by a wide
  margin: `scatter-1m` zoom at 4× 36.8 fps against ECharts' 26.4; `line-10m` zoom unthrottled
  53.6 against uPlot's 25.8), and on first render at 4×. It is **worse** in 15 of 48 cases, each
  with a named cause below: zoom and pan at 5 M and 10 M points (8 cases, where ECharts' canvas
  presents partial progressive frames and WebGL, Fragiola's and ECharts GL's alike, runs on a
  software GPU here), hover at 5 M and 10 M (3 cases, the hit test), hover at 300 k and 1 M
  unthrottled (2 cases, 4–5 frames more dropped, in the display compositor), `line-1m` drag pan
  unthrottled (57.7 against 59.2 fps) and `line-1m` first render unthrottled (366 against
  uPlot's 231 ms).
- **What changed in this Epic** (the [before and after](#before-and-after) tables): scatter zoom
  at 4× went from 7.7 to 36.8 fps at 1 M points, lines on the canvas from 10.6 to 52.0 fps on a
  pan at 4×, and `line-10m` on the canvas from 21.0 to 54.0 fps on a pan. The new WebGL and worker
  painters are opt-in entries; the library never picks a renderer by itself.
- **The caveat that matters most:** this machine's headless Chromium has **no GPU** (decision 39),
  so every WebGL number here is SwiftShader, a software rasterizer: 0.4–17 fps for Fragiola's
  WebGL painter, 0.1–3.1 fps for ECharts GL. On a real GPU a WebGL frame costs the CPU next to
  nothing (it is uniforms), so the WebGL rows say nothing about WebGL on users' machines.

## Method

`pnpm perf` (`e2e/src/perf/`), production builds, Chromium 159 headless, Intel i7-10700F, 16
threads, 30 GB, Linux 7.0. Raw runs: [`data/`](data/) (`scatter-300k`, `scatter-1m`,
`scatter-5m`, `scatter-10m`, `line-1m`, `line-1m-canvas`, `line-10m`).

- **Presented frames from a Chromium trace** (decision 28): a frame counts when the page's
  compositor drew it (`DrawFrame`); a dropped frame is an update the browser could not present
  in time (`PipelineReporter`). Each frame carries its main-thread split (script, GC, style and
  layout, paint, other), raster and display compositor ("GPU") time, which names the cause of a
  slow frame. The input runs at a steady 60 Hz without waiting for the page, as a hand does.
- **Interactions** (5 s each): `wheel-zoom` (a wheel step every frame), `drag-pan`,
  `pointer-sweep` (hover across the plot), and the first render (navigation to the chart's
  first painted frame). Each unthrottled and at **4× CPU** (CDP throttling, a mid-range laptop
  proxy).
- **Repeats:** 3 for the line scenarios, 2 for `scatter-300k` and `scatter-1m`, 1 for
  `scatter-5m` and `scatter-10m` (decision 40: at 3 repeats `scatter-10m` ran over 76 minutes
  without finishing on the software GPU). Tables give the median (min–max) of the runs.
- **Baselines** use each library's documented high-volume settings, never tuned down: ECharts 6.1
  `large: true` (scatter) and `sampling: "lttb"` (lines), its progressive defaults at 5 M and
  10 M; ECharts GL 2.1.0 `scatterGL` with typed arrays, `large: true`, `progressive: 1e6`;
  uPlot 1.6.32 faceted points and its own line paths. uPlot has no 5 M or 10 M page: it drew
  `scatter-1m` at 0.6–0.8 fps (decision 38).
- **Fragiola's renderers:** `fragiola-svg` (`Chart`), `fragiola-canvas` (`ChartCanvas`),
  `fragiola-webgl` (`ChartWebgl`), `fragiola-worker` (`ChartWorkerCanvas`), the same page
  with `?renderer=` (decision 35).

### The comparison rule

For each scenario, interaction and throttling, **the best Fragiola renderer against the best
baseline**: by presented fps for zoom and pan, by dropped frames for hover (a crosshair that
snaps to points has nothing new to show for many moves, so its fps undercounts), by the median for
first render. Worse means the Fragiola runs' best is worse than the baseline runs' worst; with a
single run, worse means past 10 % of the fps or 5 dropped frames. Hover cells also show the p95
of the intervals between presented frames: it is long on Fragiola's scatter pages (34–84 ms)
because a crosshair that snaps to the nearest point presents nothing while the pointer stays
nearest to the same point, not because frames are late; the dropped frames are the late ones.
Three readings from decision 40:

- **The worker** (marked †) counts by the rate its points refresh, `min(fps, 1000 / worker paint
  p50)`, only unthrottled, and not for first render (its mark is the page's first frame, before
  the worker has painted the points): the page presents ~58 fps while the worker paints (42–48 ms a
  frame at 5 M, ≈ 21–24 point updates a second), and CDP throttling does not reach the worker
  thread (its paint p50 is the same at 1× and 4×).
- **ECharts GL presents no frame during the pointer sweep** (`scatterGL` gives no hover
  feedback), so it is out of the hover comparison.
- **ECharts' progressive frames count as frames**, though during a gesture at 5 M and 10 M each
  one draws only part of the cloud. That favours ECharts; it is its own setting, so it stays.

## Q7

| scenario | case | CPU | best Fragiola | fps median (min–max), p95 ms | best baseline | fps median (min–max), p95 ms | verdict | cause |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `scatter-300k` | drag-pan | 1× | fragiola-worker† | 58.3 (58.3–58.4), 16.9 | echarts | 52.1 (51.3–52.9), 28.8 | **better** |  |
| `scatter-300k` | drag-pan | 4× | fragiola-canvas | 55.9 (54.0–57.8), 32.4 | echarts | 30.8 (27.8–33.8), 116.0 | **better** |  |
| `scatter-300k` | hover (dropped frames) | 1× | fragiola-worker† | 6.5 dropped (6–7); 33.8 fps, p95 78.9 | echarts | 2.5 dropped (2–3); 38.0 fps, p95 16.8 | **worse** | A |
| `scatter-300k` | hover (dropped frames) | 4× | fragiola-webgl | 0.0 dropped (0–0); 34.1 fps, p95 84.0 | echarts | 5.0 dropped (4–6); 37.8 fps, p95 16.7 | **better** |  |
| `scatter-300k` | wheel-zoom | 1× | fragiola-canvas | 58.2 (58.1–58.3), 16.7 | echarts | 55.2 (54.4–56.0), 31.0 | **better** |  |
| `scatter-300k` | wheel-zoom | 4× | fragiola-canvas | 47.1 (46.3–47.9), 43.5 | echarts | 26.6 (26.2–26.9), 116.7 | **better** |  |
| `scatter-300k` | first render | 1× | fragiola-canvas | 351 ms (344–393) | echarts | 335 ms (300–419) | **equal** |  |
| `scatter-300k` | first render | 4× | fragiola-webgl | 410 ms (402–502) | echarts | 1308 ms (1227–1339) | **better** |  |
| `scatter-1m` | drag-pan | 1× | fragiola-canvas | 58.3 (58.1–58.4), 16.8 | echarts | 48.1 (48.1–48.1), 28.9 | **better** |  |
| `scatter-1m` | drag-pan | 4× | fragiola-canvas | 45.6 (44.2–46.9), 72.9 | echarts | 37.5 (31.6–43.4), 96.7 | **better** |  |
| `scatter-1m` | hover (dropped frames) | 1× | fragiola-webgl | 6.5 dropped (6–7); 37.4 fps, p95 51.6 | echarts | 1.5 dropped (1–2); 39.3 fps, p95 16.9 | **worse** | A |
| `scatter-1m` | hover (dropped frames) | 4× | fragiola-webgl | 0.0 dropped (0–0); 37.4 fps, p95 51.2 | uplot | 2.0 dropped (0–4); 55.0 fps, p95 17.1 | **equal** |  |
| `scatter-1m` | wheel-zoom | 1× | fragiola-canvas | 58.3 (58.1–58.5), 16.8 | echarts | 54.8 (54.3–55.2), 33.0 | **better** |  |
| `scatter-1m` | wheel-zoom | 4× | fragiola-canvas | 36.8 (35.4–38.1), 67.7 | echarts | 26.4 (26.3–26.5), 123.7 | **better** |  |
| `scatter-1m` | first render | 1× | fragiola-canvas | 387 ms (361–459) | echarts-gl | 396 ms (357–733) | **equal** |  |
| `scatter-1m` | first render | 4× | fragiola-canvas | 742 ms (727–752) | echarts-gl | 1419 ms (1412–2194) | **better** |  |
| `scatter-5m` | drag-pan | 1× | fragiola-canvas | 30.7 (30.7–30.7), 78.1 | echarts | 47.0 (47.0–47.0), 28.9 | **worse** | C |
| `scatter-5m` | drag-pan | 4× | fragiola-canvas | 19.1 (19.1–19.1), 242.6 | echarts | 29.8 (29.8–29.8), 117.9 | **worse** | C |
| `scatter-5m` | hover (dropped frames) | 1× | fragiola-worker† | 3.0 dropped (3–3); 39.0 fps, p95 34.1 | echarts | 2.0 dropped (2–2); 39.9 fps, p95 16.8 | **equal** |  |
| `scatter-5m` | hover (dropped frames) | 4× | fragiola-webgl | 21.0 dropped (21–21); 33.7 fps, p95 34.6 | echarts | 3.0 dropped (3–3); 39.2 fps, p95 16.7 | **worse** | B |
| `scatter-5m` | wheel-zoom | 1× | fragiola-canvas | 37.4 (37.4–37.4), 67.0 | echarts | 54.0 (54.0–54.0), 33.3 | **worse** | C |
| `scatter-5m` | wheel-zoom | 4× | fragiola-canvas | 12.9 (12.9–12.9), 255.1 | echarts | 26.2 (26.2–26.2), 117.2 | **worse** | C |
| `scatter-5m` | first render | 1× | fragiola-canvas | 746 ms (733–754) | echarts-gl | 1508 ms (1168–2586) | **better** |  |
| `scatter-5m` | first render | 4× | fragiola-canvas | 2819 ms (2811–3053) | echarts-gl | 5916 ms (5857–6913) | **better** |  |
| `scatter-10m` | drag-pan | 1× | fragiola-canvas | 25.7 (25.7–25.7), 131.4 | echarts | 49.1 (49.1–49.1), 29.4 | **worse** | C |
| `scatter-10m` | drag-pan | 4× | fragiola-canvas | 12.0 (12.0–12.0), 452.3 | echarts | 32.8 (32.8–32.8), 120.7 | **worse** | C |
| `scatter-10m` | hover (dropped frames) | 1× | fragiola-webgl | 12.0 dropped (12–12); 36.2 fps, p95 41.0 | echarts | 3.0 dropped (3–3); 41.3 fps, p95 16.8 | **worse** | B |
| `scatter-10m` | hover (dropped frames) | 4× | fragiola-webgl | 39.0 dropped (39–39); 25.3 fps, p95 52.8 | echarts | 2.0 dropped (2–2); 40.5 fps, p95 16.7 | **worse** | B |
| `scatter-10m` | wheel-zoom | 1× | fragiola-canvas | 23.4 (23.4–23.4), 119.8 | echarts | 54.9 (54.9–54.9), 33.0 | **worse** | C |
| `scatter-10m` | wheel-zoom | 4× | fragiola-canvas | 7.0 (7.0–7.0), 469.9 | echarts | 25.2 (25.2–25.2), 109.2 | **worse** | C |
| `scatter-10m` | first render | 1× | fragiola-canvas | 1362 ms (1353–1371) | echarts-gl | 6811 ms (5175–8725) | **better** |  |
| `scatter-10m` | first render | 4× | fragiola-canvas | 5469 ms (5392–5841) | echarts-gl | 15201 ms (14874–19801) | **better** |  |
| `line-1m` | drag-pan | 1× | fragiola-svg | 57.7 (57.2–57.9), 17.5 | echarts | 59.2 (58.6–59.3), 26.5 | **worse** | D |
| `line-1m` | drag-pan | 4× | fragiola-svg | 41.8 (41.5–43.8), 25.6 | echarts | 20.8 (16.4–20.8), 30.9 | **better** |  |
| `line-1m` | hover (dropped frames) | 1× | fragiola-svg | 3.0 dropped (2–4); 55.4 fps, p95 17.2 | uplot | 2.0 dropped (2–18); 54.3 fps, p95 17.0 | **equal** |  |
| `line-1m` | hover (dropped frames) | 4× | fragiola-svg | 0.0 dropped (0–0); 55.6 fps, p95 17.8 | uplot | 0.0 dropped (0–4); 55.1 fps, p95 17.5 | **equal** |  |
| `line-1m` | wheel-zoom | 1× | fragiola-svg | 55.1 (54.5–55.6), 26.1 | uplot | 52.8 (51.6–53.0), 29.8 | **better** |  |
| `line-1m` | wheel-zoom | 4× | fragiola-svg | 31.3 (27.9–35.0), 43.7 | uplot | 18.3 (18.0–18.4), 114.9 | **better** |  |
| `line-1m` | first render | 1× | fragiola-svg | 366 ms (332–395) | uplot | 231 ms (185–252) | **worse** | E |
| `line-1m` | first render | 4× | fragiola-svg | 838 ms (817–848) | uplot | 804 ms (773–878) | **equal** |  |
| `line-10m` | drag-pan | 1× | fragiola-svg | 55.8 (54.7–57.2), 20.9 | uplot | 31.1 (31.0–31.1), 32.0 | **better** |  |
| `line-10m` | drag-pan | 4× | fragiola-canvas | 35.8 (32.8–40.3), 147.2 | echarts | 28.3 (23.9–29.0), 39.7 | **better** |  |
| `line-10m` | hover (dropped frames) | 1× | fragiola-svg | 3.0 dropped (2–4); 55.5 fps, p95 17.5 | echarts | 3.0 dropped (3–3); 58.2 fps, p95 16.8 | **equal** |  |
| `line-10m` | hover (dropped frames) | 4× | fragiola-canvas | 0.0 dropped (0–2); 55.5 fps, p95 17.4 | uplot | 0.0 dropped (0–4); 54.9 fps, p95 17.5 | **equal** |  |
| `line-10m` | wheel-zoom | 1× | fragiola-svg | 53.6 (40.4–53.9), 27.9 | uplot | 25.8 (25.7–26.1), 89.1 | **better** |  |
| `line-10m` | wheel-zoom | 4× | fragiola-canvas | 18.9 (17.8–19.1), 166.0 | uplot | 7.3 (7.3–7.5), 408.5 | **better** |  |
| `line-10m` | first render | 1× | fragiola-svg | 574 ms (569–643) | uplot | 594 ms (541–618) | **equal** |  |
| `line-10m` | first render | 4× | fragiola-svg | 2289 ms (2283–2303) | uplot | 2246 ms (2212–2329) | **equal** |  |

**A to E**, the causes of every worse case:

- **A — hover at 300 k and 1 M, unthrottled (6–7 against 1–3 dropped frames).** Not the
  chart's work: script is 2–3.5 ms per presented frame at p95 and the hit test 0.2–0.6 ms per move.
  The display compositor is: its time per frame is 15–20 ms at p95 on the compared pages (up to
  29 ms with the canvas painter) against 8 ms on ECharts', the hybrid page compositing a painted layer under the SVG overlay and the
  tooltip in software. At 4× the same pages drop none (throttling slows the page, not the GPU
  process, so frames arrive further apart). Known fix, untested: draw the crosshair into the
  painted layer's overlay so a move changes one layer; and a hardware compositor.
- **B — hover at 5 M and 10 M (`scatter-5m` 4×, `scatter-10m` both).** The hit test: its
  p95 per move is 4.2 / 17.2 ms at 5 M (1× / 4×) and 9.8 / 39.9 ms at 10 M (`hitTest` in the
  data files). The data-space index stops at 1024 × 1024 cells, so at 10 M a cell in a cluster
  holds hundreds of points, and the full view's hover radius spans several cells. Known fix:
  scale the grid past 1024² for big series (or a second, coarser level) and search the cells
  outward from the pointer's, stopping once no nearer cell can win (today the query scans the
  whole box of the radius).
- **C — zoom and pan at 5 M and 10 M (8 cases).** An exact canvas frame touches every point on
  the main thread (the density grid is bounded by the plot's pixels to paint, not to fill):
  script 2.9 s during the 5 s zoom at 5 M and 4.4 s at 10 M (11.4 s at 10 M and 4×, the
  frames running on past the gesture). The preview keeps
  the gesture moving between exact frames, which is why the canvas still presents 23–37 fps
  unthrottled. ECharts presents 47–55 fps there, but progressive: each frame draws part of the
  cloud. The worker keeps the page at 56–58 fps with a point refresh of ~21–24 a second (below the
  canvas painter's fps, so the canvas is the "best Fragiola" here). Known fix: the WebGL painter
  on a hardware GPU (a zoom is uniforms: about 1 ms of chart work a frame at 10 M, 0.1 ms of it the
  paint; everything else is SwiftShader rasterizing); for a CPU path, a density pyramid built once per
  series so an exact frame costs the pixels, not the points.
- **D — `line-1m` drag pan unthrottled (57.7 against ECharts' 59.2 fps).** One frame in 40.
  The SVG renderer commits a new path per step (script 1.3 s, style and layout 90 ms over the
  5 s); Fragiola's frames are steadier (p95 17.5 ms against ECharts' 26.5). Known fix: the canvas
  painter for big lines (`line-1m-canvas` pan unthrottled 58.4 fps, its spread 49–58.5).
- **E — `line-1m` first render unthrottled (366 against uPlot's 231 ms).** React's mount and
  the SVG commit of three downsampled paths over the engine's first view; uPlot draws one canvas
  with no framework (ECharts' page takes 430 ms). Equal at 4× (838 against 804 ms). Known fix,
  untested: the framework-free entry (the core with a painter, no React) for a first-paint
  sensitive page.

## Causes

What the trace named in the old frames, and what each fix did (all other changes on, against
the fix off; decisions 29–33):

- **Scatter hover rebuilt its index on every zoom step.** A CPU profile of `scatter-300k` zoom at
  4× put ~38 % of the CPU in rebuilding the pixel grid over 300 k projected points after every
  step, while the pointer sat on the plot. Now a data-space grid (`createScatterIndex`) is built
  once per series and queried through the scales (decision 29).
- **Every view projected every point** even for painters that never read the projection. Now
  the view computes it on first read (decision 30).
- **The canvas repainted all points on every gesture step.** Now it draws the last exact frame
  scaled and moved, and paints exactly when the drift passes ×1.25 or 85 % coverage, or two
  frames after the last step (decision 31): `scatter-1m` zoom 4× 16.6 → 36.0 fps, pan 4×
  15.7 → 44.7; `line-10m` canvas pan 1× 26.6 → 54.0.
- **Dense points were stamped one by one.** Now they aggregate per device pixel when they
  outnumber the plot's pixels, and round points stamp a mask (decision 32).
- **Canvas lines were a wide stroke of the min-max zigzag**: `SkCanvas::drawPath` took 2.2 s of
  3 s on `line-1m-canvas` at 4×. Now the stroke's ink is filled as rectangles per half device
  pixel column (decision 33): `line-1m-canvas` pan 4× 47.3 → 52.0, `line-10m` pan 1×
  33.2 → 55.1.
- **Overlays were not the cause**: React's commit of the tooltip and selection is a small share
  of the lost frames, so they were not decoupled (decision 34).

## Before and after

Presented fps, median (min–max), the same harness before the Epic's painters changed (Issue #13's
baseline run, [`data/epic-c/before/`](data/epic-c/before/)) and at the end. The ablation runs
behind decisions 31–33 (all changes on, the preview off, the stroke instead of the ink fill) are
in [`data/epic-c/`](data/epic-c/) too.

| scenario | renderer | case | CPU | before | after |
| --- | --- | --- | --- | --- | --- |
| `scatter-300k` | canvas | wheel-zoom | 4× | 21.2 (20.8–21.3) | 47.1 (46.3–47.9) |
| `scatter-300k` | canvas | drag-pan | 4× | 36.9 (34.3–37.1) | 55.9 (54.0–57.8) |
| `scatter-300k` | canvas | drag-pan | 1× | 57.8 (57.3–58.4) | 52.2 (46.1–58.2) |
| `scatter-1m` | canvas | wheel-zoom | 1× | 31.0 (31.0–31.2) | 58.3 (58.1–58.5) |
| `scatter-1m` | canvas | wheel-zoom | 4× | 7.7 (7.5–7.7) | 36.8 (35.4–38.1) |
| `scatter-1m` | canvas | drag-pan | 4× | 13.4 (13.3–13.5) | 45.6 (44.2–46.9) |
| `line-1m-canvas` | canvas | wheel-zoom | 4× | 13.8 (13.0–14.1) | 38.5 (37.0–40.0) |
| `line-1m-canvas` | canvas | drag-pan | 4× | 10.6 (5.7–14.8) | 52.0 (51.2–52.6) |
| `line-10m` | canvas | drag-pan | 1× | 21.0 (20.7–21.5) | 54.0 (53.6–55.3) |
| `line-10m` | canvas | wheel-zoom | 1× | 22.8 (22.2–23.2) | 48.6 (47.2–49.5) |
| `line-10m` | canvas | drag-pan | 4× | 4.7 (4.0–5.2) | 35.8 (32.8–40.3) |
| `line-10m` | canvas | wheel-zoom | 4× | 5.6 (4.5–5.7) | 18.9 (17.8–19.1) |
| `line-1m` | svg | wheel-zoom | 4× | 28.6 (28.2–36.6) | 31.3 (27.9–35.0) |
| `line-1m` | svg | drag-pan | 4× | 45.3 (43.5–45.8) | 41.8 (41.5–43.8) |

`scatter-300k` unthrottled is bimodal with the preview on: of two runs, one lands near 46 fps,
the other near 58. In the ablation it showed on the zoom (decision 31: preview off 57.6, on
52.3, spread 46–58), in the final runs on the pan (52.2, spread 46.1–58.2, against 57.8 before)
while the zoom held 58.2; the preview was kept for what it wins at 4× and at 1 M. `line-1m` SVG
pan at 4× moved within the runs' spread from one day to the next; the SVG path was not changed.
The baselines moved too between the two runs (`line-10m` ECharts pan unthrottled 13.4 → 9.9),
which is why the comparison reads the spread, never one number.

## Epic D: the families

Epic D (#23) changed the engine to take a `ChartLayout` (decision 41). It also added nine
families. Each has an opt-in entry, its own scenarios and its baselines in ECharts and ECharts GL
(decision 51). Numbers come from the same harness, machine and kind of run as above. The families
ran once each (decision 52), so the single-run rule applies: a case is worse only past 10 % of the
fps, or past 5 dropped frames for hover. All of this is a report (rule 8): Q8 is judged on
architecture, not on these numbers ([catalogue.md](catalogue.md#the-q8-verdict)).

### The cartesian hot path after the refactor

`line-1m` and `scatter-300k` were run again after the refactor, with Epic C's repeats
([`data/epic-d/`](data/epic-d/)). The script time per frame did not move: these are the p50
values, in ms.

| case | Epic C | Epic D |
| --- | --- | --- |
| `line-1m`, SVG, wheel zoom 1× | 4.04 | 3.97 |
| `line-1m`, SVG, drag pan 4× | 18.28 | 17.02 |
| `scatter-300k`, canvas, wheel zoom 1× | 0.88 | 0.93 |
| `scatter-300k`, canvas, drag pan 4× | 2.75 | 2.78 |

Presented fps stayed within the runs' spread, in both directions. For example, `line-1m` SVG pan
at 4× was 41.8 in Epic C and 45.3 in Epic D; `scatter-300k` canvas zoom at 4× was 47.9 and 48.6.

One case first came out lower: the worker's wheel zoom at 1×, at 50.1 and 46.8 fps against Epic
C's 57.3 and 57.5. The worker painter was not changed. Three more runs gave 57.3–58.3
([`data/epic-d/scatter-300k-worker-zoom-rerun.json`](data/epic-d/scatter-300k-worker-zoom-rerun.json)):
the same bimodal behaviour that `scatter-300k` shows unthrottled ([before and after](#before-and-after)).

### The families at volume

Presented fps, Fragiola against each baseline. For hover (a pointer sweep), the comparison is by
dropped frames (lower is better), following the Q7 rule. "Orbit" is the drag on a 3D scene.

| scenario | Fragiola | case | 1× | 4× | baseline 1× | baseline 4× |
| --- | --- | --- | --- | --- | --- | --- |
| `candles-1m` (1 M bars, volume) | canvas | zoom | 58.4 | 56.0 | ECharts 42.0, uPlot 58.3 | ECharts 9.1, uPlot 46.5 |
| | | pan | 58.1 | 58.1 | ECharts 12.2, uPlot 58.5 | ECharts 3.5, uPlot 37.1 |
| | | hover, dropped | 1 | 0 | ECharts 264, uPlot 0 | ECharts 283, uPlot 0 |
| `heatmap` (8 760 cells) | canvas | zoom | 53.8 | 41.5 | ECharts 55.6 | ECharts 36.9 |
| | | pan | 58.3 | 52.9 | 59.6 | 22.5 |
| | | hover, dropped | 3 | 3 | 1 | 4 |
| `graph-5k` (5 000 nodes, 6 500 links) | canvas | hover, dropped | 125 | 342 | ECharts 173 | ECharts 920 |
| `world-choropleth` (177 countries) | SVG | zoom | 57.9 | 47.3 | ECharts `map` 58.3 | 56.9 |
| | | pan | 57.6 | 57.2 | 58.4 | 49.3 |
| | | hover, dropped | 8 | 0 | 5 | 5 |
| `map-points-100k` | canvas | zoom | 13.6 | 3.9 | ECharts geo scatter 59.3 | 54.8 |
| | | pan | 13.0 | 3.2 | 59.4 | 35.5 |
| | | hover, dropped | 23 | 17 | 6 | 0 |
| `scatter-3d` (1 500 points) | WebGL | orbit | 56.4 | 52.4 | ECharts GL 59.6 | 59.6 |
| | | zoom | 57.0 | 41.8 | 59.3 | 58.2 |
| `surface-3d` (24 × 24) | WebGL | orbit | 58.1 | 56.8 | ECharts GL 59.6 | 59.5 |
| | | zoom | 57.7 | 48.1 | 55.4 | 49.3 |

First render, unthrottled. Fragiola is slower on the small scenes, because the React tree mounts
before the first paint:

| scenario | Fragiola | baseline |
| --- | --- | --- |
| `heatmap` | 364 ms | ECharts 178 ms |
| `world-choropleth` | 335 ms | ECharts 115 ms |
| `scatter-3d` | 393 ms | ECharts GL 175 ms |
| `map-points-100k` | 1 200 ms | ECharts 277 ms |
| `candles-1m` | 329 ms | ECharts 7 184 ms, uPlot 289 ms |

**Reading.** Where a family runs on the core's precomputed views, it matches or beats the
baselines, most of all under CPU pressure:

- `candles-1m` holds 56–58 fps at 4× CPU, against ECharts' 3.5–9;
- the heatmap pan at 4× runs at 52.9 fps, against 22.5;
- the choropleth pan at 4× runs at 57.2 fps, against 49.3.

The cases that are worse, each with a named cause:

- **`map-points-100k`: 4–14 fps, against 35–59.** A frame spends about 55 ms in script and 26 ms
  in paint, unthrottled. On each viewport step the geo layout builds 100 000 mark objects and
  their hit grid, and the generic marks painter traces 100 000 arcs. Nothing here uses the
  scatter pipeline Epic C built (Float32 pixel arrays, a data-space hit index, circle stamps, the
  zoom preview). **Fix:** draw a `geo-point` series through that pipeline over the projected
  plane, and keep mark objects for the hovered, focused and selected points only. That is
  production work, recorded in [production-scope.md](production-scope.md) (type 85).
- **The 3D zoom at 4× (41.8 and 48.1 fps, against 58.2 and 49.3), and the scatter orbit at 4×
  (52.4 against 59.6).** Each camera step projects every point on the CPU to keep the marks, the
  hover index and the focus overlay exact (decision 49). ECharts GL changes only a uniform.
  **Fix:** project lazily, after the gesture or on a hover, and let the GPU alone draw the steps.
- **The choropleth zoom at 4× (47.3 against 56.9).** Each zoom step turns 177 countries' rings
  into pixels and path strings again, and React re-renders their paths. The simplification is
  cached for each power-of-two zoom level, so it is not the cost. **Fix:** during the gesture,
  scale the plot's SVG group with a transform, and rebuild the exact paths once at the end. The
  marks painter could also draw the regions on the canvas while the gesture lasts.
- **`graph-5k`, both sides drop frames during hover.** The sweep runs while the simulation is
  still cooling, so every frame repaints 5 000 nodes and 6 500 links. Fragiola drops fewer frames
  (125 against 173 at 1×, 342 against 920 at 4×). A run before the force layout was rewritten
  (decision 55) dropped 142 against ECharts' 118 at 1×; the two runs differ in the simulation, so
  read them as one point each. **Fix, for both:** stop repainting the links while the simulation
  moves only a little.

**Software WebGL.** The 3D rows are SwiftShader on both sides, like Epic C's WebGL rows, and
the scenes are small on purpose (decision 49).

## Which renderer when

From these runs, on this machine. The library never switches renderers by itself: the app picks
one per chart (AGENTS.md rule 1), and the docs would carry this table.

| data | renderer | why (numbers above) |
| --- | --- | --- |
| lines up to ~1 M points | **SVG** (`Chart`) | 55–58 fps zoom and pan unthrottled, 31–42 at 4×; every mark is DOM, styled and accessible |
| lines past ~1 M points, or a slow device | **canvas** (`ChartCanvas`) | `line-10m` pan 4× 35.8 fps (SVG 17.8); `line-1m-canvas` pan 4× 52.0 (SVG 43.3) |
| scatter up to ~1 M points | **canvas** | 52–58 fps zoom and pan unthrottled at 300 k and 1 M; 37–56 at 4× |
| scatter at 1 M and more, the main thread busy elsewhere | **worker** (`ChartWorkerCanvas`) | the page keeps 56–58 fps at 5 M, its points refresh ~21–24 times a second; hover and keys stay on the page |
| scatter at 5 M and more on a hardware GPU | **WebGL** (`ChartWebgl`), to measure | a zoom is uniforms (about 1 ms of chart work a frame at 10 M), but this machine has no GPU: unmeasured |

## Caveats

- **Software WebGL.** Every WebGL row (Fragiola's and ECharts GL's) is SwiftShader. They compare
  with each other, not with a real GPU.
- **Fewer repeats** at 5 M and 10 M (one run): a 10 % or 5-frame margin stands in for the spread.
- **The worker's fps is the page's**, not its points'; its throttled runs do not slow it.
- **ECharts' progressive frames are partial** during gestures at 5 M and 10 M.
- **Preview frames are approximate** during a gesture: position-exact, but a downsampled line's
  ink may stand up to 4 device pixels off the exact frame's on steep runs until the refine
  (decision 31; the alignment test bounds it).
- **`line-10m` drag pan at 4×** counts as better on fps (35.8 against ECharts' 28.3), but its
  frame p95 is 147 ms against 39.7: the canvas presents more frames, a few of them long (an exact
  repaint after the preview).
- **Older data files:** `line-1m-area.json` and `perf-placeholder.json` come from Epic B's
  harness and were not re-run; nothing in Q7 reads them.
- **ECharts GL's first render** at 5 M and 10 M varies widely (5.2–8.7 s at 10 M); its median is
  what the table compares.
