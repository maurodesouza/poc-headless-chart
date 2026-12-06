# Report: how ECharts and zrender keep every series type fast

Issue #37, the first Issue of Epic G (#40). Every later Issue of Epics G and H is designed from
this page. It surveys how ECharts 6.1.0, its renderer zrender 6.1.0 and ECharts GL 2.1.0 keep each
series type fast, maps each technique to the families of [`catalogue.md`](catalogue.md), and
says where Fragiola stands.

**Rule 6 applies.** The sources were read to understand behaviour. This page describes that
behaviour in our own words and quotes no code. Option names (`large`, `progressiveThreshold`, …)
are ECharts' public API; file paths are given as references only.

## Sources read

The packages pinned in `baseline/` (no clone was needed):

| package | files |
| --- | --- |
| ECharts 6.1.0 | `echarts/lib/core/echarts.js`, `core/Scheduler.js`, `core/task.js`, `model/globalDefault.js`, `util/model.js`, `data/DataStore.js`, `processor/dataSample.js` |
| | `chart/helper/LargeSymbolDraw.js`, `chart/helper/LargeLineDraw.js`, `chart/bar/BarView.js`, `layout/barGrid.js`, `chart/candlestick/CandlestickView.js`, `chart/candlestick/CandlestickSeries.js` |
| | `chart/scatter/ScatterSeries.js`, `chart/scatter/ScatterView.js`, `chart/lines/LinesSeries.js`, `chart/lines/LinesView.js`, `chart/line/LineSeries.js`, `chart/line/LineView.js`, `chart/line/poly.js` |
| | `chart/heatmap/HeatmapView.js`, `chart/treemap/TreemapSeries.js`, `chart/treemap/TreemapView.js`, `chart/graph/GraphView.js`, `chart/graph/GraphSeries.js`, `chart/graph/forceHelper.js`, `chart/graph/forceLayout.js` |
| | `component/dataZoom/AxisProxy.js`, `component/dataZoom/DataZoomModel.js`, `component/dataZoom/dataZoomAction.js`, `component/helper/MapDraw.js`, `component/helper/roamHelper.js`, `component/geo/install.js`, `coord/View.js` |
| | `label/LabelManager.js`, `label/labelLayoutHelper.js` |
| zrender 6.1.0 | `zrender/lib/canvas/Painter.js`, `canvas/Layer.js`, `canvas/graphic.js`, `graphic/Displayable.js`, `graphic/Path.js`, `core/PathProxy.js` |
| ECharts GL 2.1.0 | `echarts-gl/lib/chart/scatterGL/*`, `chart/scatter3D/*`, `chart/common/PointsBuilder.js`, `chart/common/PointsMesh.js`, `chart/common/GLViewHelper.js`, `chart/graphGL/*`, `chart/linesGL/LinesGLSeries.js`, `core/LayerGL.js`, `util/ProgressiveQuickSort.js` |

Fragiola's side: [`performance.md`](performance.md), [`decisions.md`](../decisions.md) (rows
31–77), `AGENTS.md`, and `packages/core/src/{canvas,webgl,hit,marks,density,geo,layout}`.

## Summary

- **ECharts has no one fast path.** Each series type picks from a toolbox: one path for many
  shapes (`large`), chunks over frames (`progressive`), a layer of its own, a hover layer, and
  sampling. The thresholds are per series type, and most are small (hundreds to tens of
  thousands of items).
- **Two kinds of pan and zoom.** Series on a `view` coordinate system (graph, tree, sankey,
  map, geo) pan and zoom by changing a group's transform: no layout. Cartesian `dataZoom` does
  the opposite: it filters the data to the window and runs the layout, the sampling and the
  render again on every throttled step.
- **ECharts GL** uploads pixel positions to the GPU and turns a geo roam into a camera change.
  A cartesian zoom re-projects every point on the CPU, then uploads again in chunks.
  `scatter3D` projects every point to screen space on the CPU after each camera move, for
  picking.
- **Fragiola already beats ECharts** on the cartesian scatter, line and candles (density grid
  and pyramid, crisp gesture steps, the scatter index, uniforms-only WebGL zoom, OHLC per pixel
  column, the worker painter). It is behind on the families of Epic D, which re-run their layout
  and rebuild `Mark` objects on every viewport step.
- **What to adopt:** the view transform for every family (no layout on a step), batched paths
  per look on typed buffers, a size-aware level of detail per shape kind, a time-budgeted
  progressive first paint for every family, and a hover layer that never repaints the marks.

## The techniques

Each technique says what it does, which ECharts series types use it, why it is fast, its
thresholds, and Fragiola's status: **done**, **partial**, **missing**, or **beats** (Fragiola
already does better).

### 1. Roam and dataZoom: transform or re-layout

**What it does.** Two different things share the words pan and zoom.

- **Roam on a `view` coordinate system** (graph, tree, sankey, map, geo). The view holds a
  centre and a zoom. A roam action updates them and copies the resulting matrix onto one group
  that holds every shape. Nothing is laid out again. The graph also rescales its symbols by a
  damped factor (`nodeScaleRatio`, 0.6) and re-runs only the label layout on a zoom (not on a
  pan). Map strokes keep their width under the transform (stroke not scaled).
- **Treemap roam is not a transform.** A pan or zoom of a treemap dispatches a move or render
  action that runs the squarified layout again with a new root rectangle.
- **Series placed on a geo** (scatter, lines, heatmap, effect scatter on `geo`). The geo
  component's roam uses the "update transform" path. The regions move with the group
  transform, but scatter and lines re-project every point through the new view and refresh
  their one big path. If progressive drawing has not finished, they fall back to a full update.
- **Cartesian `dataZoom`** (line, bar, scatter, candlestick, …). The default `filterMode` is
  `filter`: each step selects the data indices in the new window (one pass over the axis
  values; a fast path for one dimension with no prior filter), sets the axis extent, then runs
  the sampling, the layout of every remaining point, the visual encoding and the render. Steps
  are throttled: 100 ms when update animations are on, else 20 ms (`throttle`).

**Why fast.** A transform costs one matrix per frame, whatever the number of shapes. The
`dataZoom` path is not fast by design. It stays usable because filtering cuts the points in
view, and because the sampling and `large` paths keep the rest cheap.

**Fragiola.** **Partial / beats on the cartesian side.**
- Cartesian WebGL zoom and pan are uniforms only (decision 36, tested): **beats** both ECharts
  (re-layout) and ECharts GL (CPU re-projection, the profile in
  [performance.md](performance.md#the-causes-at-5-m-and-10-m)).
- The canvas previews the last exact frame moved (decision 31) and draws crisp sampled steps
  for big scatters (decisions 71–75).
- **Missing for the families.** The choropleth rebuilds its rings and paths on every zoom step,
  and `map-points-100k` builds 100 000 marks and their grid per step (4–14 fps against 35–59).
  Network, hierarchy and flow have no roam yet.

### 2. `large` mode and batched paths

**What it does.** Above `largeThreshold`, a series draws all its items as one or a few path
elements built from a flat Float32 array of pixel positions, instead of one element per item.

- **Scatter** (`LargeSymbolDraw`): one path of all symbols, one style for the whole series (no
  per-item style). Symbols under 4 px are drawn as one filled rectangle each, straight on the
  context, skipping path building. Shadows are turned off at that size.
- **Lines** (`LargeLineDraw`): one path of every segment or polyline, one style.
- **Bar** (`BarView` large path): one path of rectangles from triples (position, base, length);
  the minimum bar width falls to 0.5 px. Stacking is not supported in large mode.
- **Candlestick** (`CandlestickView` large path): `large` is on by default. Each candle is
  reduced to a single vertical line (high to low), and the candles go into three paths: rising,
  falling and unchanged. No body, no per-item style.

| series | `large` default | `largeThreshold` |
| --- | --- | --- |
| scatter | off | 2 000 |
| lines | off | 2 000 |
| bar | off | 400 |
| candlestick | **on** | 600 |

**Why fast.** One element means one style set, one fill call, no per-item object, no per-item
state. The renderer's own cost per item is a `moveTo`/`lineTo` or one rectangle fill.

**Fragiola.** **Done, and beats for scatter and candles.** Dense square points aggregate per
device pixel, round points stamp a mask (decision 32); lines fill the stroke's ink per half
pixel column (decision 33); candles are aggregated per pixel column (`downsampleOhlc`), not drawn
one line per bar. The marks painter batches consecutive marks of the same look into one path of
up to 256 marks (`createMarksPainter`), but still from `Mark` objects, not from a typed buffer:
**partial** for the families.

### 3. Progressive and incremental rendering, and the scheduler

**What it does.** ECharts runs each series as a pipeline of tasks: data processing, layout,
visual encoding, render. A task has a `reset` (run once when the task is dirty, which drops the
previous result) and an optional per-chunk `progress`. Some stages have an `overallReset` that
runs once over all series (for example a stack or a shared layout); those cannot be chunked.

- A series is progressive when the painter is canvas, its count is at least
  `progressiveThreshold`, and its view can render increments. The chunk size is `progressive`.
- **Order of a chunk.** By default a chunk is the next range of indices. With
  `progressiveChunkMode: 'mod'` (bar, candlestick) a chunk takes every k-th item, so the first
  chunk already spans the whole axis, as a sparse picture that fills in.
- **Time budget.** On each animation frame, ECharts processes chunks while about 1 ms is left of
  its own budget (at least one chunk per frame). zrender then paints the new elements of an
  incremental layer for at most about 15 ms, and continues on the next frame.
- **Layers.** Each progressive series gets its own incremental canvas layer (see 4), so earlier
  chunks are never redrawn.
- **Dirty.** A change that touches a stage marks its task dirty, and dirt flows downstream. A
  view-only change (an `updateTransform`) skips the data stages.

| series | `progressive` (chunk) | `progressiveThreshold` | chunk mode |
| --- | --- | --- | --- |
| default (all series) | 400 | 3 000 | sequential |
| scatter | 400, or 5 000 when `large` | 3 000, or 10 000 when `large` | sequential |
| lines | 400, or 10 000 when `large` | 3 000, or 20 000 when `large` | sequential |
| bar | 3 000 | 3 000 | `mod` |
| candlestick | 3 000 | 10 000 | `mod` |
| parallel | 300 | 3 000 | sequential |
| heatmap, custom | 400 | 3 000 | sequential |
| line, pie, treemap, pictorial bar, effect scatter | 0 (off) | — | — |
| scatterGL, scatter3D (GL) | 100 000 | 100 000 | sequential |
| linesGL (GL) | 10 000 | 50 000 | sequential |
| polygons3D (GL) | 1 000 | 1 000 | sequential |

**Why fast.** It is not faster in total; it keeps every frame short, so the page stays
responsive and the first items show early. The `mod` order gives a full-range preview at once.

**Fragiola.** **Done for the big scatter, beats it in result; missing elsewhere.** The canvas
paints the exact frame of a big scatter a chunk at a time within 8 ms a frame (decision 64,
default from 2 M points) and shows it complete, byte-equal to a direct paint: no partial frame
is ever shown. WebGL uploads 256 k points a chunk within 8 ms (decision 59). The families paint
all their marks in one go; nothing chunks a heatmap or a 100 k-point map.

### 4. zlevel, layer separation, the hover layer and the incremental layer

**What it does.** zrender draws on one canvas per `zlevel`. A layer is repainted only when one
of its elements is dirty.

- **Incremental layers.** A progressive series gets a layer of its own (its own zlevel key when
  its count passes `progressiveThreshold`), never cleared between chunks.
- **The hover layer** is one more canvas above all others (zlevel 100 000). When the chart holds
  more than `hoverLayerThreshold` elements (default 3 000; the line series sets it to infinity),
  emphasis is not applied in place: the hovered element is drawn again, with its emphasis
  style, on the hover layer, and the main layers stay untouched. Elements of an incremental
  layer always use the hover layer for emphasis.
- A hover repaint clears the hover layer and redraws only the elements flagged as hovered.

**Why fast.** Hover costs one or a few shapes, not the whole chart. A progressive series never
redraws the chunks already painted.

**Fragiola.** **Done, by design.** Hover, focus and selection are DOM marks in the SVG overlay
over every painter (decision 19); the painted layer is never repainted for hover. `Chart.Marks`
takes `hovered` and `selected` so the overlay holds only those marks (decision 46). One cost
remains: the hybrid page composites a painted layer under an SVG overlay, which is cause A of
[performance.md](performance.md#q7) (hover at 300 k and 1 M, compositor time). The known fix,
untested: draw the crosshair into the painter's own overlay canvas.

### 5. Dirty rectangles and partial repaint

**What it does.** With the `useDirtyRect` init option (off by default), zrender compares each
element's painted rectangle in this frame and the last. It merges the changed rectangles, at
most 5 per layer, then clears and repaints only inside them, clipped. It is not used on
incremental layers.

**Applies to.** Any canvas chart with small changes over a big static picture: a tooltip
pointer, an animated symbol, a highlight without the hover layer.

**Why fast.** The cost is the changed area, not the chart. It loses when the changes are spread
out, because merging then covers most of the canvas.

**Fragiola.** **Missing, and not needed.** Every change Fragiola paints is either a whole view
(zoom, pan, data, theme) or an overlay change in the DOM. Adopt only for an overlay canvas
(crosshair, hover ring) if the overlay moves off the DOM.

### 6. Sampling and other levels of detail

**What it does.**
- **Sampling** (`sampling` option) on **line and bar** only, on a cartesian grid only, past
  10 items. The rate is the items per device pixel of the base axis, rounded; it runs when that
  rate is above 1. Modes: `lttb`, `minmax`, `average`, `sum`, `max`, `min`, `nearest`, or a
  function. The default is `none`. It runs again on every `dataZoom` step, on the filtered data.
- **Vertex skipping in lines.** The polyline builder drops a vertex closer than about 0.7 px to
  the previous kept one.
- **Segment skipping at paint time.** zrender's path replay skips segments shorter than a
  threshold in device pixels, measured at the element's current scale: 2 px for line series,
  1 px for map and geo regions. Since the threshold follows the group transform, a zoomed-in
  map gets its detail back with no new geometry.
- **Treemap.** Nodes smaller than `visibleMin` (10 px² by default) are not drawn;
  `childrenVisibleMin` and `leafDepth` cut deeper levels.
- **Pie and sunburst.** `minAngle` and `minShowLabelAngle` bound tiny sectors and their labels.
- **Line symbols.** `showAllSymbol: 'auto'` hides symbols on a category axis when they would
  crowd.
- **Large symbols** fall to rectangles under 4 px (technique 2).
- **ECharts GL** has no point level of detail; it relies on the GPU.

**Why fast.** The work follows the pixels, not the data.

**Fragiola.** **Beats on the cartesian side.** Min-max and LTTB downsampling in the core, ink
fill per half pixel column, OHLC per pixel column, the density grid and the density pyramid
(decision 65), and crisp sampled gesture steps with a stable per-point level (decisions 71–72).
Geo rings are simplified per power-of-two zoom level to half a pixel, and regions outside the
plot are left out (decision 47). **Missing:** a size-based level of detail for the other shape
kinds (a sector, a cell or a ribbon below a pixel), see [the last section](#levels-of-detail-per-shape-kind).

### 7. Hit-testing large series

**What it does.**
- **zrender hit-testing** walks the elements from the top, checks each one's bounding box, then
  its exact shape.
- **Large scatter.** The one big path checks its bounding box, then scans every point from the
  last drawn to the first, treating each as a rectangle of at least 4 × 4 px. The found index is
  cached for the tooltip. It is linear in the points, on every pointer move.
- **Large lines.** A linear scan of the segments, with a stroke-distance test.
- **Large bar.** A linear scan of the rectangles, throttled to one scan per 30 ms of pointer
  moves.
- **Large candlestick.** No item hit test; the tooltip comes from the axis pointer (nearest by
  x).
- **ECharts GL** `scatter3D`: after each camera move, every point is projected to screen space
  on the CPU into a Float32 array; picking scans that array in depth order. Other GL meshes use
  ray picking on the CPU. No GPU picking pass in the series read here. `graphGL` hover uses the
  same mesh picking.

**Why fast.** It is not: it is linear per move. It works because a big series is often shown
with `trigger: 'axis'`, and because progressive drawing and the hover layer keep the frame
small.

**Fragiola.** **Beats.** A data-space grid built once per series in idle slices
(`createScatterIndex`, decision 57), queried ring by ring outward from the pointer (decision
70), no hit test during a zoom (decision 58): p95 0.2 ms a move at 10 M points. For marks, a
uniform pixel grid over their bounds (`create-layout-view.ts`) and exact tests per shape
(`mark-hit.ts`). **Partial:** the mark grid is rebuilt with the marks on every viewport step;
the 3D hover projects every point into a grid on each camera step (decision 49).

### 8. Label culling and layout

**What it does.** The label manager collects every series label with its rectangle and a
priority (the host shape's area by default). `labelLayout.hideOverlap` sorts by priority and
keeps a label only if it does not touch one already kept: a bounding-box test first, an
oriented-box test only when the boxes meet. Hidden labels come back on emphasis.
`moveOverlap: 'shiftX' | 'shiftY'` slides labels along one axis instead. The label layout runs
after the series render, and alone on a graph zoom. Axis labels have their own interval logic.

**Why fast.** A greedy pass with a cheap test first; labels never shown are never drawn.

**Fragiola.** **Missing, by contract.** The core has no text (rule 2); labels are the app's DOM
on the core's anchors (`useChartLayout`). The core can still help: hand out anchors with a
priority and a "fits" flag from the mark's size (a sector's arc length, a cell's area) and only
for marks in view. Adopt as a culling helper, not as text layout.

### 9. Geo and map pan and zoom

**What it does.** At render time the regions are projected once and fitted into the view's
box, as region paths in that raw space. Roam then sets the transform group's matrix. Stroke
widths stay constant, and segment skipping at paint time follows the current scale (1 px). The
`map` series and `geo` component share this. The roam action is a "transform update". The
regions never rebuild, but series placed on the geo (scatter, lines) re-project every point.
Each step repaints the whole layer, all paths replayed.

**Why fast.** No projection, no simplification, no path building on a step: only replay.

**Fragiola.** **Missing (the Epic D worse cases).** The choropleth re-projects and rebuilds path
strings each step (47.3 against 56.9 fps at 4×), and `map-points-100k` rebuilds marks per step.
Fragiola's simplification per zoom level is better than ECharts' detail at depth. Adopt:
project once into a plane, pan and zoom as a transform of that plane, swap the simplified level
only when the zoom crosses a power of two, and draw points through the scatter pipeline (#43).

### 10. Graph and force at size

**What it does.**
- **Force layout** (`forceHelper.js`): repulsion over **all pairs** (quadratic), edges as
  springs, gravity to the centre. Friction starts at 0.6 and decays by 0.992 a step; the layout
  stops below 0.01, about 500 steps. With `layoutAnimation` a step runs every 16 ms on a timer,
  and each step re-places every symbol and edge element.
- **Rendering.** One element per node and per edge (no `large` for graph). Hover adjacency
  (`focus: 'adjacency'`) uses the normal emphasis states; above 3 000 elements, emphasis goes to
  the hover layer.
- **Edges at volume** go through the `lines` series with `large` (one path), not through graph.
- **graphGL** (ECharts GL): ForceAtlas2 on the GPU. Positions live in float textures, a step is
  a shader pass, and positions are read back to the CPU every max(2 × steps, 20) steps for the
  edges and labels (`steps` 1 per frame, `maxSteps` 1 000). The CPU variant runs in a worker.

**Why fast.** graphGL takes the layout off the main thread (GPU or worker). The canvas graph is
not fast at size; it relies on the layout stopping.

**Fragiola.** **Beats on the layout; partial on the paint.** Fruchterman-Reingold with a
Barnes-Hut sum, n log n a step, deterministic (decision 55), stepped on the host's frames.
`graph-5k` hover drops fewer frames than ECharts (125 against 173 at 1×). **Missing:** links
batched into one buffer, links not repainted while the layout moves little, and the simulation
in a worker (#42).

### 11. ECharts GL: scatterGL, 3D and progressive GL loading

**What it does.**
- **Buffers.** `scatterGL` and `scatter3D` lay out pixel or world positions into a Float32
  array, then copy them into a point mesh's attributes. With `large`, size and colour are
  uniforms (one per series); otherwise each point carries a size and a colour. Symbols are
  sprites from a signed-distance texture.
- **Camera as uniforms.** A geo roam under `scatterGL` only moves an orthographic camera (its
  position and scale), and a symbol size factor follows the zoom (`zoomScale`). A 3D orbit
  changes the camera matrices.
- **Cartesian zoom of scatterGL** goes through the normal `dataZoom` path: every point is laid
  out again on the CPU and uploaded again.
- **Progressive loading.** Above 100 000 points, chunks of 100 000 points each become their own
  mesh, added one per frame, then a refresh. `linesGL`: 10 000 per chunk past 50 000.
- **Transparency.** Translucent 3D points are depth-sorted with a quicksort spread across
  frames.
- **Refinement at rest.** When the camera rests, the GL layer accumulates frames
  (anti-aliasing, ambient occlusion) over the next frames: a refine-when-idle pass.
- **Picking.** On the CPU (technique 7), no framebuffer read.

**Why fast.** The GPU draws millions of sprites per frame; a roam on a view coordinate system
is a uniform. It is not fast when the CPU projects every point (cartesian zoom, the 3D picking
array).

**Fragiola.** **Beats for the 2D painter, partial for the scene.** Values are uploaded once per
series as split floats less an origin; a zoom or pan is uniforms only, with zero reads of the
values (decisions 36, 59). Chunked upload as above. The 3D scene keeps the camera matrix as the
one uniform a turn changes, but the layout projects every point into marks and a hover index on
each camera step (decision 49; the 3D zoom at 4× is worse). Adopt: project lazily, after the
gesture or on hover (#43).

### 12. Smaller habits

zrender skips elements marked `culling` when they fall outside the view, batches consecutive
paths of one simple style when `autoBatch` is set (ECharts sets it on axis and split lines
only), rebuilds a path only when its shape changed, and leaves `silent` elements out of
hit-testing. Fragiola's marks painter batches by look for every family (done) and the geo
layout culls out-of-plot regions (done); the families still rebuild their paths on every view.

## Techniques at a glance

| technique | ECharts applies to | why fast | thresholds | Fragiola | adopt? |
| --- | --- | --- | --- | --- | --- |
| roam as a group transform | graph, tree, sankey, map, geo | one matrix a step, no layout | — | missing for families; WebGL cartesian zoom is uniforms | **yes**, for every family (Epic G view transforms) |
| dataZoom re-layout | every cartesian series | filter cuts the points in view | throttle 100 ms (animated) / 20 ms | beats (no re-layout of stored values) | no |
| `large` batched paths | scatter, lines, bar, candlestick | one element, one style, Float32 positions | `largeThreshold` 2 000 / 2 000 / 400 / 600 | done (scatter, line, candles); partial for marks | **yes**: typed mark buffers per look |
| progressive chunks | scatter, lines, bar, candlestick, heatmap, parallel, custom, GL series | short frames | default 400 / 3 000; see the table | done for big scatter and WebGL upload | **yes**, for every family's first paint |
| `mod` chunk order | bar, candlestick | full-range preview in chunk 1 | `progressiveChunkMode` | stable sample by hash (beats) | keep ours |
| incremental layer | any progressive series | old chunks never redrawn | > `progressiveThreshold` | exact frame shown complete | no (we never show partial frames) |
| hover layer | every canvas chart | hover redraws one shape | `hoverLayerThreshold` 3 000 | done (SVG overlay) | **yes**: keep overlay-only hover; crosshair in the painter's overlay |
| dirty rectangles | opt-in, any canvas chart | repaint only the changed area | ≤ 5 rects per layer | missing | no (only for an overlay canvas) |
| sampling | line, bar (cartesian) | work follows pixels | runs when items per device pixel > 1 | beats (min-max ink, LTTB, OHLC, pyramid) | keep ours |
| vertex and segment skipping | line, map, geo | fewer path commands | 0.7 px vertex; 2 px line, 1 px map segment | partial (geo simplify per level) | **yes**: per shape kind |
| treemap `visibleMin` | treemap | tiny nodes not drawn | 10 px² | missing | **yes**: size LOD for rects and arcs |
| large hit test | scatter, lines, bar | none (linear) | 4 px minimum box; 30 ms throttle (bar) | beats (data-space index) | one spatial index for all marks |
| label `hideOverlap` | every series with labels | greedy, box test first | priority = host area | missing (no text in core) | anchors with priority and fits flag |
| geo transform | map, geo | replay only | 1 px segment skip | missing | **yes** (#43) |
| force layout | graph | — (quadratic, timer) | friction 0.6, ×0.992, stop < 0.01 | beats (Barnes-Hut) | worker, links batched (#42) |
| GPU layout | graphGL | off main thread | `maxSteps` 1 000, read back every 20 | missing | worker first, GPU later |
| GL buffers + camera uniforms | scatterGL, scatter3D, linesGL | GPU draws, uniforms on roam | progressive 100 000 | beats (2D); partial (3D projects per step) | **yes**: GPU-only camera steps |
| GL refine at rest | GL components | quality when idle | — | blend of exact frame (decision 74) | keep ours |

## Per family

One line per family of [`catalogue.md`](catalogue.md#families-and-what-each-needs-from-the-core):

- **cartesian (1–26):** batched buffers (done), sampling and pixel aggregation (done), view
  transform on WebGL (done) and on canvas steps (done), scatter index (done), hover overlay
  (done); still to bring onto the pipeline: bars and range bars as rect buffers with a size LOD,
  error bars and dumbbells as batched polylines.
- **polar (27–39):** arc buffers batched per look, a size LOD for sectors under a pixel of arc
  (ECharts' `minAngle` idea), label anchors with a fits flag, sector hit test (done), hover
  overlay; small counts, so no progressive pass.
- **hierarchy (40–47):** rect and arc buffers, a `visibleMin`-style size cut, progressive first
  paint for big trees, view transform for pan and zoom (ECharts re-lays out its treemap; we
  should not), label culling by size, one spatial index.
- **flow (48–51):** ribbon buffers batched per look, a ribbon LOD (thin links as a line,
  sub-pixel links merged or skipped), view transform for pan and zoom, hover overlay.
- **network (52–56):** point and link buffers, links in one batched path (ECharts' `lines`
  `large` idea), the layout in a worker with positions streamed to the painter (graphGL's idea),
  links not repainted while the layout barely moves, view transform for roam, scatter index for
  nodes.
- **statistical (57–68):** rect buffers (histogram, 2D bins), box and violin as batched paths,
  pixel aggregation for strip and beeswarm plots at volume, view transform for zoom; contour and
  density as polylines with vertex skipping.
- **financial (69–77):** OHLC per pixel column (done, beats ECharts' one line per candle),
  candle buffers with a body/wick LOD, the volume pane as rect buffers, view transform and
  scatter-style index by x (done: nearest by x).
- **matrix (78–83):** cell buffers (rects) batched per colour, a size LOD (cells under a pixel
  aggregated like the density grid), progressive first paint past a few thousand cells (ECharts
  chunks heatmaps by 400 past 3 000), view transform for pan.
- **geographic (84–93):** project once into a plane, pan and zoom as a transform of it, the
  simplified level swapped per power of two (done), out-of-view regions culled (done), points
  through the scatter pipeline (missing: `map-points-100k`), flow lines as batched polylines,
  point-in-polygon index on the true geometry (done).
- **3D (94–100):** values uploaded once, the camera as the only uniform a step changes (done in
  the painter), CPU projection only after the gesture or on hover (missing), chunked upload
  (done for 2D), depth sorting only for translucent points.
- **other (101–108):** each small: batched paths per look and the hover overlay; the image plot
  needs a raster level of detail (mip levels), and annotations stay in the DOM.

## What Fragiola adopts (Epics G and H)

**Adopt** (Epic G builds the pipeline with them; Epic H moves the families onto it):

1. **Typed mark buffers per shape kind**, drawn as batched paths per look. This is ECharts'
   `large` idea for every family, with per-item style kept through looks. `Mark` objects are
   made on demand for the hovered, focused and selected items, the keyboard and the data table
   (#38).
2. **The viewport as a transform.** A pan or zoom step multiplies a matrix; no layout runs.
   ECharts does this for `view` systems only. Fragiola does it for every family, the cartesian
   one included (#38, #39, #43).
3. **One spatial index** over the buffers, in data or plane space, built in idle time, queried
   through the transform (generalizes `createScatterIndex`; ECharts has none).
4. **Progressive first paint for every family** with a time budget per frame (8 ms, as
   decisions 59 and 64), shown complete. Thresholds are counted in drawn primitives, not by
   series type.
5. **Overlay-only hover.** Keep the SVG overlay. Draw the crosshair in the painter's overlay
   canvas to cut cause A.
6. **A level of detail per shape kind** (next section), at least as aggressive as ECharts'.
7. **Layout off the main thread** for the force graph (graphGL's worker idea), positions
   streamed to the painter (#42).
8. **GPU-only camera steps** for 3D and globe, projecting on the CPU after the gesture (#43).
9. **Label anchors with a priority and a fits flag**, for the app's labels. The core stays
   text-free.

**Already beaten** (keep, and extend to the families where it applies):

- **Density grid and density pyramid** (decisions 32, 65) against `large` scatter's
  point-by-point paint.
- **Crisp gesture steps** (decisions 71–75): real points at true size, a stable sample by
  hash, never an upscaled bitmap. ECharts presents partial progressive frames instead.
- **The scatter index** (decisions 57, 70) against linear hit scans.
- **Uniforms-only WebGL zoom** (decision 36) against ECharts GL's CPU re-projection.
- **The worker painter** (decision 37): ECharts has none.
- **OHLC per pixel column** against one line per candle.
- **Barnes-Hut force layout** against an all-pairs repulsion.
- **An exact frame shown complete**, never a partial progressive one.

**Not adopted:** dirty rectangles (Fragiola repaints whole views or only the DOM overlay),
the incremental layer (we never show partial frames), and the cartesian `dataZoom` re-layout.

## Levels of detail per shape kind

The rule: a primitive's cost must follow the pixels it covers, and a level of detail never
draws a pixel the exact frame leaves dark (the Epic F rule). "Never worse than ECharts" means
each row does at least what ECharts does for that shape.

| shape kind | ECharts | Fragiola recommendation |
| --- | --- | --- |
| point / circle | `large`: one path; symbols under 4 px drawn as rectangles; no aggregation; GL: sprites | Done: per-pixel density grid for opaque squares, a coverage mask for discs, the pyramid and a stable sample on steps. Extend to every point family (map points, network nodes, strip plots). Under 1 px, aggregate per device pixel. |
| rect | `large` bar: one path, min width 0.5 px; heatmap: one rect per cell; treemap: hidden under `visibleMin` 10 px² | One buffer per look. Under one device pixel in width, merge rects per pixel column (min/max extent, like min-max lines). Under a pixel in area, aggregate into the density grid with the cell's colour. Never draw a rect under 0.5 px as its own path. |
| arc | one sector element each; `minAngle` and `minShowLabelAngle` bound tiny ones | Sectors under about half a pixel of outer arc length are merged into their neighbour of the same look, or drawn as one radial line. Rings of a sunburst deeper than a pixel of thickness are skipped. Label anchors only for sectors that fit. |
| polygon rings | paths in a transformed group; segments under 1 px skipped at paint time | Done: simplified per power-of-two zoom level to half a pixel, regions outside the plot culled. Add: the plane as a transform (no re-projection), and a polygon under a pixel drawn as a point. |
| polyline | line: vertices within ~0.7 px dropped, segments under 2 px skipped, optional sampling (`lttb`, `minmax`, …) | Done for cartesian lines: min-max per column, ink fill per half pixel column. For other polylines (links, contours, flow lines): drop vertices within half a pixel, and batch every polyline of one look into one path. |
| ribbon | sankey links: one element each, no LOD | A ribbon thinner than a pixel drawn as its centre curve with a hairline; a ribbon whose ends both fall within a pixel skipped; curves flattened to a few segments by their pixel length. |
| candle | `large` on by default from 600: a single high-low line per candle, three paths (rise, fall, flat), `mod` progressive chunks | Done: OHLC per pixel column keeps every high and low. Draw the body only when a candle is at least about 3 px wide; below that, a wick line per column, two looks (rise, fall). |
| box | one element group per box; no large mode | Batched per look. Under about 3 px wide, draw the whisker line and a median tick only; under a pixel, merge per pixel column like candles. |

## Thresholds found

The option defaults are in the tables of techniques 2 and 3. The values that are not options:
a scheduler budget of about 1 ms a frame for chunk processing; about 15 ms a frame of paint on
an incremental layer; the hover layer at zlevel 100 000; at most 5 dirty rectangles per layer;
large symbols under 4 px drawn as rectangles, with a hit box of at least 4 × 4 px; the large
bar hit scan throttled to 30 ms; line vertices dropped under about 0.7 px; segments skipped
under 2 px (line) and 1 px (map, geo); `dataZoom` throttled to 100 ms (20 ms without update
animation); graph force friction 0.6, ×0.992 a step, stopping under 0.01 (about 500 steps of
16 ms); graphGL positions read back every max(2 × steps, 20) steps, at most 1 000 steps.
