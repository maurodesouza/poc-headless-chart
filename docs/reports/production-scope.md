# From the POC to `@fragiola/charts` v1

The work between this POC and a first release, in rough order, with a weight (S: days, M: a week
or two, L: several weeks) and what is reused. "Reused" means the POC's code moves over with its
tests and is hardened; "rewritten" means the POC proved the idea but the code is not the
library's. Nothing here is started: creating the repository is the maintainer's decision
([final.md](final.md)).

| # | work | weight | from the POC |
| --- | --- | --- | --- |
| 1 | Repository from the Fragiola template: `packages/core`, `packages/react`, docs site, examples, CI, release | M | the layout, guard, layout and contract tests are reused as they are |
| 2 | Core math: add log scale, curves (monotone, step), stack offsets, week ticks, `Intl` formatting helpers as an opt-in subpath | M | scales, ticks, time zones (from Calendar), min-max with its block index, LTTB, geometry, hit-testing: reused |
| 3 | Data store: `append` (incremental extent, order check, block index), typed series ids | S | reused, extended (model-api.md, decision 13) |
| 4 | Model API: review the command set (brush on two axes, `hover-at-value`, maybe `restore-commands`), JSON Schema of the document published | M | reused: the bus, middleware, events, `dispatch`, the schema validator |
| 5 | Engine: split optional parts (brush, keyboard, announcements) so the core shakes; touch gestures tested on devices; the view keeps the segment entering the plot from a point outside it (WebGL draws it, the SVG and canvas do not) | M | reused, restructured (the canvas zoom spikes were profiled and fixed in Epic C, the hit index deferred to idle time with `is("hit-ready")` in Epic E: [performance.md](performance.md)) |
| 6 | Canvas entry: bars as raster paths, heatmap; the token reader per theme; DPR handling; the preview's resampled ink (re-stamp the last columns instead of stretching them); the big-scatter path for round and translucent points (Epic E's covers opaque squares of one size) | M | painter, frame pipeline (preview, level of detail, circle masks, lines filled as their ink, Epic E's progressive exact frames and density pyramid), backing store, token convention: reused |
| 6b | WebGL entry: lines with round joins that still align at rest, area and bar programs, picking stays in the core; tested on real GPUs (the POC measured software WebGL only; `pnpm perf:gpu` is ready for it, decision 61); the worker painter for lines | M | WebGL painter (values once in chunks, uniforms per frame, hi/lo precision, context loss), worker painter and its fallback: reused |
| 6a | The render pipeline (Epics G and H): mark buffers per family in a layout space of its own, the viewport as a transform, one spatial index, marks on demand, the canvas and WebGL marks painters; harden the per-family layout keys and run the perf matrix against ECharts on real GPUs | M | reused: every family is on it, and the matrix (`e2e/src/perf/matrix.perf.ts`, `scripts/perf-matrix.ts`) found 230 of 233 rows not worse in software |
| 6c | Renderer guidance in the docs: which painter per volume and mark, from [performance.md](performance.md#which-renderer-when); the library never switches by itself | S | the report's table |
| 7 | React adapter: the Q6 changes (`Chart.AxisTicks`, tooltip offset, `data-series-index`), docs leading with stable children | M | 25 parts and 7 hooks reused; `use-render` and `merge-props` stay adapted from Dockable |
| 8 | Accessibility: run the screen reader pass, settle `group` vs `application`, keymap docs, data table sorting | S–M | keyboard model, records, live region, focus indicator, data table: reused |
| 9 | Docs site: concepts (core, view, renderers, layers, tokens, model API), recipes in Tailwind, the a11y guide, an AI / automation guide from `get("commands")` | L | the playground scenarios become examples |
| 10 | Tests: keep the POC's unit, contract, alignment and a11y e2e; add visual regression for recipes; the perf harness (presented frames from a Chromium trace, no Playwright trace in the perf projects, decision 109) as a local report, plus `pnpm perf:gpu` on machines with a GPU (the renderer is recorded in every report, decision 61) and `pnpm perf:profile` for causes | M | reused |
| 11 | Second adapter (Vue or Svelte), after v1 | L | the core needs nothing new: it is framework-free |

Rough total for v1 (rows 1–10, with 6b and 6c): three months for one person, most of it docs, recipes
and hardening rather than new architecture.

## The full catalogue (Epic D, Q8)

`@fragiola/charts` is to offer **every chart type the competitors offer**: the 108 types of
[catalogue.md](catalogue.md), in 11 families. Every type is placed below. The families come in
delivery order, and within each family the types come in its order.

**Weights.** Each weight assumes AI-assisted implementation once the family's entry exists:

- **S** (mechanical): a placement, a transform or an option over what the family already
  proves, with tests. About a day each.
- **M** (needs design): a new algorithm, a coordinate system or a program. Each needs decisions
  before code. About a week each.
- **L**: a heavy algorithm or a new subsystem. Several weeks.

Totals: **72 S, 33 M, 3 L**. 31 of the 108 types are built in the POC.

**Entries.** A family ships as an opt-in subpath, so an app that draws lines never bundles a map
([final.md](final.md#size-a-report-not-a-budget): 6–14 KB gzipped per family entry). The
transforms and scales an app also calls for its own tables stay in the main entry (decision 45).

**Order.** Cartesian first, as v1 above. Then the families that reuse the most and that apps ask
for most, from the competitors' common set:

1. statistical, financial and matrix (cartesian axes and the store's shapes);
2. polar;
3. hierarchy, flow and network;
4. geographic;
5. 3D, after the WebGL painter is measured on real GPUs;
6. the "other" types.

**Shared work before the families** (each counted once):

| work | weight | needed by |
| --- | --- | --- |
| animation: a host clock and view interpolation between commits, never model state | M | 20, 103, and transitions everywhere |
| text measurement: an app-injected `measure` | S | 102, and label collision avoidance in any family |
| raster images: an image part placed by the viewport, plus tile math | M | 93, 106 |
| the `ChartLayout` API hardened and documented: a family's checklist (marks, guides, keymap, records, gestures, commands, entry, contract chart) | M | every family |
| per-family docs: concepts, a recipe per type, the keyboard model | M per family | every family |

Rough total for the catalogue after v1, by the weights above:

| part | count | time |
| --- | --- | --- |
| S types | 72 | about 72 days, 14 weeks |
| M types | 33 | about 33 weeks |
| L types | 3 | about 9 weeks |
| shared work | | about 10 weeks, plus a week or two of docs per family |

That is about **fifteen months for one person** (roughly 66 weeks), less where families run in
parallel. Most of the M time is design.

### 1. Cartesian

Entry: main entry (`@fragiola/charts`); `/canvas`, `/webgl`, `/worker` for volume. Reuses Epics A–C: scales, ticks, downsampling, the engine, the SVG, canvas, WebGL and worker painters.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 1 | line | S | built |
| 2 | spline (smoothed line) | S | a monotone curve in the path builder |
| 3 | step line | S | a step curve |
| 4 | area (stacked, 100 %) | S | built; stack offsets |
| 5 | range area (band) | S | an area between two fields |
| 6 | streamgraph | S | a wiggle stack offset |
| 7 | bump and slope | S | a rank transform, line marks |
| 8 | horizon graph | M | banded areas folded per band: design of the folding |
| 9 | bar and column (grouped, stacked, 100 %, horizontal) | S | built (grouped, stacked); horizontal swaps the axes |
| 10 | range (floating) bar, column range | S | a bar between two fields |
| 11 | waterfall | S | a running-sum transform, range bars |
| 12 | pareto | S | bars and a cumulative line on two axes |
| 13 | variwide and marimekko | M | bars whose width is a value: a band scale with variable widths |
| 14 | pictorial bar (isotype) | M | repeated symbols clipped to a bar: the app's symbol, placed by the core |
| 15 | bullet | S | bars, a target mark and bands as guides |
| 16 | dumbbell | S | two points and a rule per category |
| 17 | lollipop | S | a rule and a point |
| 18 | scatter | S | built, 300 k to 10 M |
| 19 | bubble | S | a size field and a sqrt scale (the map points' radius) |
| 20 | effect scatter (animated ripple) | M | **open need: animation** |
| 21 | error bars and error band | S | rules and a band from two fields |
| 22 | strip plot, dot plot, beeswarm | M | a beeswarm needs a collision placement (design) |
| 23 | combination (mixed series, dual axes) | S | built (series of kinds on shared or second axes) |
| 24 | timeline, Gantt, x-range | M | range bars on a band axis; dependencies are links (design) |
| 25 | sparkline | S | a chart with no axes |
| 26 | scatter at GPU volume | S | built (`/webgl`); measure on real GPUs |

### 2. Statistical

Entry: `/stats`. Reuses #20: binning, quartiles, density, the box and violin marks.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 57 | histogram | S | built |
| 58 | box plot | S | built |
| 59 | violin | S | built |
| 60 | density (KDE) and bell curve | S | the density transform as a line or area |
| 61 | 2D histogram, hexbin, 2D density | M | 2D binning (square and hexagonal) to cells; the heatmap draws them |
| 62 | contour | M | a marching-squares transform to paths |
| 63 | regression, loess, quantile, Q-Q | M | transforms (least squares, loess); each a line |
| 64 | scatterplot matrix (SPLOM) | M | synced charts in a grid (Q5's sync), brushing across cells |
| 65 | parallel coordinates | M | a coordinate system of n vertical axes; the keyboard per axis |
| 66 | raincloud | S | violin, box and strip together |
| 67 | control chart | S | a line with limit guides from a transform |
| 68 | ternary | M | a barycentric coordinate system, like `createPolar` |

### 3. Financial

Entry: `/stats`. Reuses #20: OHLC store shape, `downsampleOhlc`, the volume pane, the index axis.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 69 | candlestick | S | built, 1 M bars |
| 70 | OHLC and HLC | S | built in the core (OHLC, unit-tested); HLC drops the open |
| 71 | hollow candlestick, Heikin-Ashi | S | a style rule; a transform |
| 72 | Renko, point and figure, Kagi | M | transforms that change the index axis (bricks, columns) |
| 73 | volume pane and synced panes | S | built (volume); panes are synced charts |
| 74 | technical indicators (~47) | M | each a pure transform (moving averages, bands, oscillators): mechanical one by one, many of them |
| 75 | flags and events | S | marks anchored on the x axis |
| 76 | order book depth | S | two step areas |
| 77 | volume by price (profile) | S | a horizontal histogram over the price axis |

### 4. Matrix

Entry: `/stats`. Reuses #20: two band axes, the calendar placement.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 78 | heatmap | S | built |
| 79 | calendar heatmap | S | built |
| 80 | tile map and hex tiles | S | cells placed from a grid of codes |
| 81 | waffle, pictogram, unit, parliament | M | unit placements (grid, arcs of seats): one layout each |
| 82 | punch card, lasagna | S | a heatmap with sized points; a heatmap by row |
| 83 | matrix (correlation, adjacency) | S | a heatmap with a symmetric order |

### 5. Polar and radial

Entry: `/polar`. Reuses #18: the polar coordinate system, arcs, the sector hit test.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 27 | pie | S | built |
| 28 | donut | S | built, with the centre slot |
| 29 | nested donut | S | built in the core (nested rings, unit-tested); a playground example to add |
| 30 | semi-circle pie, variable-radius pie, pie of pie | S | angle range and radius options; pie of pie is two charts and a guide |
| 31 | radar (line and area) | S | built |
| 32 | polar area, rose | S | built (rose) |
| 33 | radial bar and radial column | S | built (polar bars) |
| 34 | gauge (angular and solid) | S | built (bands, needle) |
| 35 | linear gauge | S | a cartesian bullet |
| 36 | polar scatter and polar line | S | points and lines on `createPolar` |
| 37 | wind rose | S | stacked polar bars |
| 38 | radial heatmap | S | cells on polar coordinates |
| 39 | Smith chart | M | its own coordinate system (impedance circles) |

### 6. Hierarchy

Entry: `/layout`. Reuses #19: `hierarchyData`, squarified and partition layouts, drill, the tree keyboard.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 40 | treemap | S | built |
| 41 | sunburst | S | built |
| 42 | icicle (partition) | S | built |
| 43 | circle packing | M | a packing layout (design) |
| 44 | tree and dendrogram | M | a tidy-tree layout, links as marks |
| 45 | organization chart | M | the tree layout with the app's DOM cards on its anchors |
| 46 | voronoi treemap | L | a weighted voronoi placement (heavy algorithm, design) |
| 47 | flame graph | S | an icicle on a time axis |

### 7. Flow

Entry: `/layout`. Reuses #19: nodes and links, Kahn layering, ribbons.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 48 | sankey | S | built |
| 49 | chord, dependency wheel | M | ribbons on a circle (polar placement of the nodes) |
| 50 | arc diagram | S | nodes on a line, arcs as links |
| 51 | parallel sets | M | stacked columns per dimension, ribbons between them |

### 8. Network

Entry: `/layout`; `/canvas` at volume. Reuses #19: the force simulation on the host's frames, pins, neighbour keys.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 52 | force-directed network graph | S | built, 5 000 nodes |
| 53 | circular and fixed-position graph | S | placements without a simulation |
| 54 | large graph on the GPU | M | the WebGL points painter plus a lines program |
| 55 | Venn and Euler | M | circle placement from set sizes (design) |
| 56 | packed bubble | S | the force layout with a collision force |

### 9. Geographic

Entry: `/geo`; `/canvas` for points. Reuses #21: projections, GeoJSON paths, the point-in-polygon index, the camera.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 84 | choropleth | S | built |
| 85 | bubble and point map | S | built (100 000 points) |
| 86 | flow and line map (great circles) | S | great circles sampled like the graticule |
| 87 | globe (orthographic) | S | built |
| 88 | geo heatmap, density map | M | a density transform on the plane, painted on the canvas |
| 89 | drill-down map | M | the hierarchy's drill over the app's region levels |
| 90 | pies (or charts) on a map | S | a polar layout per `featureAnchors` |
| 91 | vector field, wind barbs | M | an arrow mark per grid cell |
| 92 | dot-density (pixel) map | S | the points painter with points sampled inside regions |
| 93 | raster tile map | L | **open need: raster images** (tiles per zoom level), plus the Web Mercator tile math |

### 10. 3D

Entry: `/webgl`. Reuses #21: the orbit camera, the scene layout and painter.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 94 | 3D scatter | S | built |
| 95 | 3D surface | S | built |
| 96 | 3D bar and column | M | a box program, the bars as instances |
| 97 | 3D line | S | a lines program |
| 98 | mesh, isosurface, volume, cone, streamtube | L | marching cubes, volume ray marching, glyph programs: design each |
| 99 | 3D pie, funnel, pyramid, cylinder | M | extruded flat marks under the camera |
| 100 | 3D map and extruded polygons | M | geo rings triangulated and extruded into the scene |

### 11. Other

Entry: main entry or the closest family's. Reuses the layout and coordinate mechanisms; nothing family-specific built.

| # | type | weight | what is left |
| --- | --- | --- | --- |
| 101 | funnel and pyramid | S | a stacked layout (`/layout`) |
| 102 | word cloud | M | **open need: text measurement** (the app's `measure`), a spiral placement |
| 103 | liquid fill | M | **open need: animation**, a wave path |
| 104 | quadrant | S | a scatter with guides |
| 105 | indicator (KPI) and table | S | the app's DOM; the data table exists |
| 106 | image (pixel) plot | M | **open need: raster images**, one image over two axes |
| 107 | carpet plots | M | a coordinate system of two curvilinear axes |
| 108 | text and annotation marks | S | anchors from the core, text from the app |


## Rewritten, not reused

- The playground's kit (undo, URL state, interaction restore): app code, which becomes
  documentation examples, not package code.
- The baseline app and its probes: a comparison tool, not a deliverable.
- The perf harness' probe hooks (`window.__poc*`): replaced by a documented stats key on the
  engine if the library keeps one.
