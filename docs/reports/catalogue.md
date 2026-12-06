# The competitor catalogue (Q8)

Epic D (#23). The maintainer's direction: `@fragiola/charts` must offer **every chart type the
competitors offer**, maps and 3D included. This page lists that catalogue, groups it into the
**architectural families** each type needs from the core, and (once #18–#21 are built) answers
Q8:

> **Q8:** can one framework-free core (coordinate systems, layouts, transforms, geo, 3D) with
> renderer-agnostic views, the headless primitive contract, the model API and the accessibility
> pattern cover the whole competitor catalogue?

## Sources

Read from each library's public documentation and examples (December 2026), names only: no code,
types or docs text was copied (AGENTS.md rule 6).

| key | library | read |
| --- | --- | --- |
| EC | Apache ECharts 6 + ECharts GL 2 | the option reference's series list (`echarts.apache.org/en/option.html#series`, through its `llms.txt` index), the examples gallery's categories, ECharts GL's series |
| HC | Highcharts, with Stock, Maps and Gantt | `api.highcharts.com/{highcharts,highstock,highmaps,gantt}/series` |
| AG | AG Charts Community and Enterprise (E) | `ag-grid.com/charts/gallery/` and the series pages |
| RC | Recharts 3 | `recharts.github.io/en-US/api` |
| NV | Nivo | `nivo.rocks/components/` (31 components) |
| VL | Vega-Lite 6 | `vega.github.io/vega-lite/docs/mark.html`, the examples gallery |
| PL | Plotly.js | `plotly.com/javascript/reference/index/` (trace types) |
| AM | amCharts 5 | `amcharts.com/demos/` (16 categories, ~300 demos), `amcharts.com/docs/v5/charts/` |
| AX | ApexCharts | `apexcharts.com/docs/options/chart/type/`, the demos |

**Legend:** ✓ a named chart or series type; ~ documented as a composition, an option or an
official extension, not a type of its own; blank: not offered. "E" marks AG Charts Enterprise.
Where two libraries name one idea differently (Highcharts' `solidgauge`, AG's `radial-bar`,
ApexCharts' `radialBar`), the row uses the common name.

## Inventory

**108 types in 11 families.** Each row is one type an app would ask for by name; variants that
differ only by an option (stacked, 100 %, horizontal, smoothed) are noted in the row, not split.

### Cartesian (two axes)

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | line | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 2 | spline (smoothed line) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 3 | step line | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 4 | area (stacked, 100 %) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 5 | range area (band) | ~ | ✓ | ✓ E | ✓ | | ✓ | ~ | ✓ | ✓ |
| 6 | streamgraph (theme river) | ✓ | ✓ | | ~ | ✓ | ✓ | | ✓ | ✓ |
| 7 | bump and slope | ~ | ~ | | | ✓ | ✓ | | ~ | ✓ |
| 8 | horizon graph | | | | | | ✓ | | | |
| 9 | bar and column (grouped, stacked, 100 %, horizontal) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 10 | range (floating) bar, column range | ~ | ✓ | ✓ E | ✓ | | ✓ | ~ | ✓ | ✓ |
| 11 | waterfall | ~ | ✓ | ✓ E | ~ | | ✓ | ✓ | ✓ | ✓ |
| 12 | pareto | ~ | ✓ | | | | ~ | ~ | ✓ | |
| 13 | variwide and marimekko | | ✓ | | | ✓ | ~ | ~ | ✓ | |
| 14 | pictorial bar (isotype) | ✓ | ✓ | | | | ✓ | | ✓ | |
| 15 | bullet | | ✓ | | | ✓ | ✓ | ✓ | ✓ | ~ |
| 16 | dumbbell | | ✓ | | | | ~ | ~ | ✓ | ✓ |
| 17 | lollipop | | ✓ | | | | ~ | | ✓ | ~ |
| 18 | scatter | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 19 | bubble | ✓ | ✓ | ✓ | ✓ | ~ | ✓ | ✓ | ✓ | ✓ |
| 20 | effect scatter (animated ripple) | ✓ | | | | | | | | |
| 21 | error bars and error band | ~ | ✓ | ✓ | ✓ | | ✓ | ✓ | ✓ | |
| 22 | strip plot, dot plot, beeswarm | | ~ | | | ✓ | ✓ | ~ | ✓ | ✓ |
| 23 | combination (mixed series, dual axes) | ✓ | ✓ | ✓ | ✓ | ~ | ✓ | ✓ | ✓ | ✓ |
| 24 | timeline, Gantt, x-range | ~ | ✓ | | | | ✓ | ~ | ✓ | ✓ |
| 25 | sparkline | ~ | ~ | ✓ | ~ | | | | ✓ | ✓ |
| 26 | scatter at GPU volume (scatterGL, scattergl) | ✓ | ~ | | | | | ✓ | | |

### Polar and radial

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 27 | pie | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 28 | donut | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 29 | nested donut (multi-level pie) | ✓ | ~ | ~ | ✓ | | ~ | ~ | ✓ | |
| 30 | semi-circle pie, variable-radius pie, pie of pie | ~ | ✓ | ✓ E | ~ | | | | ✓ | |
| 31 | radar (line and area) | ✓ | ✓ | ✓ E | ✓ | ✓ | ~ | ✓ | ✓ | ✓ |
| 32 | polar area, rose (Nightingale) | ✓ | ✓ | ✓ E | | ✓ | ~ | ✓ | ✓ | ✓ |
| 33 | radial bar and radial column | ✓ | ✓ | ✓ E | ✓ | ✓ | | ✓ | ✓ | ✓ |
| 34 | gauge (angular and solid) | ✓ | ✓ | ✓ E | ~ | | | ✓ | ✓ | ✓ |
| 35 | linear gauge | | ~ | ✓ E | | | | ✓ | ~ | |
| 36 | polar scatter and polar line | ✓ | ✓ | | | | | ✓ | ✓ | |
| 37 | wind rose (stacked polar bars) | ~ | ~ | | | | | ✓ | ~ | |
| 38 | radial heatmap | ~ | | | | | | | ✓ | |
| 39 | Smith chart | | | | | | | ✓ | | |

### Hierarchy

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 40 | treemap | ✓ | ✓ | ✓ E | ✓ | ✓ | | ✓ | ✓ | ✓ |
| 41 | sunburst | ✓ | ✓ | ✓ E | ✓ | ✓ | | ✓ | ✓ | ✓ |
| 42 | icicle (partition) | | ~ | | | ✓ | | ✓ | ✓ | ✓ |
| 43 | circle packing | ~ | ~ | | | ✓ | | | ✓ | |
| 44 | tree and dendrogram | ✓ | ✓ | | | ✓ | | | ✓ | |
| 45 | organization chart | | ✓ | ✓ E | | | | | ~ | |
| 46 | voronoi treemap | | | | | | | | ✓ | |
| 47 | flame graph | | | | | | | | ✓ | ~ |

### Flow

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 48 | sankey | ✓ | ✓ | ✓ E | ✓ | ✓ | | ✓ | ✓ | |
| 49 | chord, dependency wheel | ✓ | ✓ | ✓ E | | ✓ | | | ✓ | |
| 50 | arc diagram | | ✓ | | | | | | ✓ | |
| 51 | parallel sets (parallel categories, alluvial) | | | | | | | ✓ | ~ | |

### Network

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 52 | force-directed network graph | ✓ | ✓ | | | ✓ | | | ✓ | |
| 53 | circular and fixed-position graph | ✓ | ~ | | | | | | ~ | |
| 54 | large graph on the GPU (graphGL) | ✓ | | | | | | | | |
| 55 | Venn and Euler | | ✓ | | | | | | ✓ | |
| 56 | packed bubble | | ✓ | | | | | | ~ | |

### Statistical

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 57 | histogram | ~ | ✓ | ✓ E | ~ | | ✓ | ✓ | ~ | ✓ |
| 58 | box plot | ✓ | ✓ | ✓ E | | ✓ | ✓ | ✓ | ✓ | ✓ |
| 59 | violin | ~ | ~ | | | | ~ | ✓ | ✓ | ✓ |
| 60 | density (KDE) and bell curve | | ✓ | | | | ✓ | ~ | | |
| 61 | 2D histogram, hexbin, 2D density | ~ | | | | | ✓ | ✓ | | ~ |
| 62 | contour | ~ | ✓ | | | | ~ | ✓ | | |
| 63 | regression, loess, quantile, Q-Q | ~ | ~ | | | | ✓ | ~ | ~ | |
| 64 | scatterplot matrix (SPLOM) | ~ | | | | | ✓ | ✓ | | |
| 65 | parallel coordinates | ✓ | ✓ | | | ✓ | ✓ | ✓ | | |
| 66 | raincloud | | | | | | | | | ✓ |
| 67 | control chart | | | | | | | | ✓ | |
| 68 | ternary | | | | | | ~ | ✓ | | |

### Financial

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 69 | candlestick | ✓ | ✓ | ✓ E | | | ~ | ✓ | ✓ | ✓ |
| 70 | OHLC and HLC | ~ | ✓ | ✓ E | | | | ✓ | ✓ | |
| 71 | hollow candlestick, Heikin-Ashi | | ✓ | | | | | | ~ | |
| 72 | Renko, point and figure, Kagi | | ✓ | | | | | | | |
| 73 | volume pane and synced panes | ~ | ✓ | ~ | | | | ~ | ✓ | ~ |
| 74 | technical indicators (≈ 47 in Highcharts Stock) | ~ | ✓ | | | | | | ✓ | |
| 75 | flags and events | ~ | ✓ | | | | | | ~ | ~ |
| 76 | order book depth | | | | | | | | ✓ | |
| 77 | volume by price (profile) | | ✓ | | | | | | ✓ | |

### Matrix

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 78 | heatmap | ✓ | ✓ | ✓ E | | ✓ | ✓ | ✓ | ✓ | ✓ |
| 79 | calendar heatmap | ✓ | ~ | | | ✓ | ~ | ~ | ~ | ~ |
| 80 | tile map and hex tiles | | ✓ | | | | | | ✓ | ~ |
| 81 | waffle, pictogram, unit, parliament (item) | | ✓ | | | ✓ | ~ | | ✓ | ✓ |
| 82 | punch card, lasagna | | | | | | ✓ | | | |
| 83 | matrix (correlation, adjacency) | ✓ | ~ | | | | ~ | ~ | | |

### Geographic

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 84 | choropleth | ✓ | ✓ | ✓ E | | ✓ | ✓ | ✓ | ✓ | |
| 85 | bubble and point map | ✓ | ✓ | ✓ E | | ~ | ✓ | ✓ | ✓ | |
| 86 | flow and line map (great circles) | ✓ | ✓ | ✓ E | | | ✓ | ✓ | ✓ | |
| 87 | globe (orthographic) | ✓ | ✓ | | | ✓ | ✓ | ✓ | ✓ | |
| 88 | geo heatmap, density map | ~ | ✓ | | | | | ✓ | | |
| 89 | drill-down map | ~ | ~ | | | | | | ✓ | |
| 90 | pies (or charts) on a map | ~ | ✓ | | | | | | ✓ | |
| 91 | vector field, wind barbs | ✓ | ✓ | | | | ✓ | | | |
| 92 | dot-density (pixel) map | | | | | | | | ✓ | |
| 93 | raster tile map (web map tiles) | | ✓ | | | | | ✓ | | |

### 3D

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 94 | 3D scatter | ✓ | ✓ | | | | | ✓ | | |
| 95 | 3D surface | ✓ | | | | | | ✓ | | |
| 96 | 3D bar and column | ✓ | ~ | | | | | | | |
| 97 | 3D line | ✓ | | | | | | ✓ | | |
| 98 | mesh, isosurface, volume, cone, streamtube | | | | | | | ✓ | | |
| 99 | 3D pie, funnel, pyramid, cylinder | | ✓ | | | | | | | |
| 100 | 3D map and extruded polygons | ✓ | | | | | | | | |

### Other

| # | type | EC | HC | AG | RC | NV | VL | PL | AM | AX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 101 | funnel and pyramid (cone funnel) | ✓ | ✓ | ✓ E | ✓ | ✓ | ~ | ✓ | ✓ | ✓ |
| 102 | word cloud | ~ | ✓ | | | | | | ✓ | |
| 103 | liquid fill | ~ | | | | | | | | |
| 104 | quadrant | | | ✓ E | | | | | ~ | |
| 105 | indicator (KPI number) and table | | | | | | | ✓ | | |
| 106 | image (pixel) plot | | | | | | | ✓ | | |
| 107 | carpet plots | | | | | | | ✓ | | |
| 108 | text and annotation marks | ✓ | ~ | ✓ | ✓ | ~ | ✓ | ✓ | ✓ | ✓ |

## Families and what each needs from the core

A family is a set of types that need **the same new things** from the core. A type that only
repeats what its family needs is placed in the plan, not built; the POC builds one
representative per family.

| family | types | coordinates or layout | data shape | renderer | interaction | accessibility pattern |
| --- | --- | --- | --- | --- | --- | --- |
| cartesian | 1–26 | two axes (linear, time, band; log in #20) | x/y typed arrays | SVG, canvas, WebGL, worker | zoom, pan, brush, crosshair | arrows by x order, series by Down/Up (Epics A–C) |
| polar | 27–39 | **polar coordinate system**: angle and radius scales, arcs | one value per category, per series | SVG (arcs) | hover and click by **sector hit test**, explode a slice | arrows by slice, series by Down/Up; share in the record |
| hierarchy | 40–47 | **layout** over a tree: squarified, partition | `{ id, parentId, value }` rows | SVG; canvas for large trees | **drill down/up** as model state | **tree keyboard**: children, parent, siblings; the path in the record |
| flow | 48–51 | **layout**: node columns, ordering, link ribbons; cycles refused | nodes and links (source, target, value) | SVG | link and node selection | nodes, then their links; a link's source and target |
| network | 52–56 | **incremental layout**: a force simulation stepped on the host's frames | nodes and links | canvas (thousands of nodes), DOM overlay | **pin and drag nodes** (transient commands) | nodes by degree, **neighbours by arrows**, back |
| statistical | 57–68 | cartesian axes + **transforms**: binning, quartiles, density | raw values per group | SVG | as cartesian | records with `{ q1, median, q3 }` |
| financial | 69–77 | cartesian axes, a **gap-skipping time axis**, panes | **multi-value records**: open, high, low, close, volume | SVG at volume (OHLC aggregation per pixel column) | zoom, pan, crosshair at 1 M bars | records with `{ open, high, low, close }` |
| matrix | 78–83 | two band axes, or a **calendar placement** | x/y/value | SVG, canvas at volume | as cartesian | cells by row and column |
| geographic | 84–93 | **projections**, GeoJSON to paths (holes, antimeridian), a **point-in-polygon index** | regions (the app's GeoJSON) + values; points by lon/lat | SVG regions, canvas points | zoom and pan of both axes, region focus and selection | regions by name order, records with id and value |
| 3D | 94–100 | **a camera** (orbit) and a 3D projection; axes projected to an overlay | x/y/z points, a value grid | **WebGL** | orbit, zoom, pan as **model state**; picking | points by x order, camera by Shift+arrows; **the data table is the reading path** |
| other | 101–108 | each its own small layout (stage stack, word placement) or a coordinate system (parallel, ternary, carpet, Smith) | per type | SVG | as cartesian | per type |

The representatives the POC builds:

| family | built in | representatives |
| --- | --- | --- |
| polar | #18 | pie, donut (centre slot), nested rings (in the core, unit-tested), radar, gauge (bands, needle), polar bars, rose |
| hierarchy, flow, network | #19 | treemap, sunburst and icicle with drill-down, sankey, a 5 000-node force graph |
| statistical, financial, matrix | #20 | histogram, box plot, violin, candlestick with volume at 1 M bars (OHLC in the core, unit-tested), heatmap, calendar heatmap |
| geographic, 3D | #21 | choropleth, map points (100 k), globe, 3D scatter, 3D surface |

## The Q8 verdict

**Q8: partly.** Ten of the eleven families are **proven**: a representative of each was built on
the one engine, and it keeps every non-negotiable rule. The rest of their types are **covered**,
because they need nothing those representatives do not already prove. Two things remain:

- **Other** (101–108) is covered for five of its eight types. The other three each need one
  small thing no proof covers: animation, text measurement and raster images (see [open needs](#open-needs)).
- **Two types in proven families** need the same things: the effect scatter (20) needs animation,
  and the raster tile map (93) needs raster images.

No family breaks a rule, so the answer is not "no". The rule in `docs/plan.md` gives "partly" when
any need is still open. Each open need is named below with what it requires.

**3D is proven, but only with the data table as its stated accessible path.** The keyboard walks
every point and reports its x, y and z. It turns, zooms and resets the camera, and announces each
change. axe passes. What the keyboard cannot convey is depth: which point is in front of which,
and the shape of a surface. A point hidden behind another is reached by the walk, but nobody can
see it. So the reading path for a 3D chart is its data table. The keyboard and the announcements
are for orientation.

### Per family

| family | verdict | built (Issue) | why |
| --- | --- | --- | --- |
| cartesian (1–26) | **proven**, with 20 open (animation) | Epics A–C: line, area, bars, scatter from 300 k to 10 M points, on SVG, canvas, WebGL and a worker | Already answered by Q1–Q7. Bullet, dumbbell, lollipop, range bars, waterfall and error bars are marks on two axes; the box plot and candles (#20) proved the multi-value marks. The Gantt is a band axis with range bars. The effect scatter's ripple is an animation, which the POC has no system for (open). |
| polar (27–39) | **proven** | #18: pie, donut with a centre slot, nested rings (in the core, unit-tested), radar, gauge with bands and a needle, polar bars, rose | A polar coordinate system and arcs from the core; a sector hit test; the explode, focus and selection go through the model; the arrows walk the slices with their share in the record. The semi-circle pie, the variable radius and the wind rose are options of the same layout; the linear gauge is cartesian. The radial heatmap is the heatmap on polar coordinates. The Smith chart is a coordinate system like `createPolar` (design, not new architecture). |
| hierarchy (40–47) | **proven** | #19: treemap, sunburst and icicle with drill-down | `hierarchyData` refuses cycles; the squarified and partition layouts; the tree keyboard (siblings, child, parent) with the path in every record; the drill is undoable model state that untrusted JSON can also drive. Circle packing, tree, dendrogram and the organization chart are further layouts over the same rows. The voronoi treemap and the flame graph are a placement algorithm (design) and a partition with a time axis. |
| flow (48–51) | **proven** | #19: sankey | Nodes and links, Kahn layering with cycles refused, ribbons as marks; the keyboard goes along the columns, then along the links. The chord, arc diagram and parallel sets are other placements of the same nodes and links (ribbons on a circle, arcs on a line, stacked columns). |
| network (52–56) | **proven** | #19: force-directed graph of 5 000 nodes on the canvas | A deterministic Barnes-Hut simulation, stepped on the host's frames until it cools. A dragged node is pinned in transient steps and one commit. The keyboard goes from a node to its neighbours and back. The circular and fixed-position graphs, packed bubbles and Venn diagrams are other layouts over the same entry; a GPU graph is the WebGL points painter plus lines. |
| statistical (57–68) | **proven** | #20: histogram, box plot with outliers, violin | Transforms in the core (binning, quartiles, density); the box and the violin as multi-value marks with their quartiles in the record. Density, 2D histogram, regression and Q-Q are more transforms. Contour is a marching-squares transform to paths. A SPLOM is the synced charts of Q5. Parallel coordinates and ternary plots are coordinate systems like polar. |
| financial (69–77) | **proven** | #20: candlestick at 1 M bars with a volume pane and a gap-free index axis; OHLC bars in the core (unit-tested) | `downsampleOhlc` keeps every bar's high and low per pixel column at any zoom, and the record carries the four prices. Heikin-Ashi, Renko, Kagi, point-and-figure and the technical indicators are transforms on the same bars. Flags and events are marks; the order book and the volume profile are area and bar marks. |
| matrix (78–83) | **proven** | #20: heatmap, calendar heatmap | Two band axes or a calendar placement; the keyboard moves by row and by column. Tile maps, waffles, parliaments and punch cards are other placements of cells; a correlation matrix is a heatmap. |
| geographic (84–93) | **proven**, with 93 open (raster images) | #21: world choropleth (177 countries, three flat projections), 100 000 places on the canvas, an orthographic globe | Projections, GeoJSON to paths (holes, cut at the antimeridian, clipped at the horizon), simplified for each zoom level; a point-in-polygon grid index on the true geometry. Zoom and pan on two axes, so undo and the URL work unchanged. The globe's camera is model state. The compass keys and the app's name order. The flow map's great circles are sampled the way the graticule is. Geo heatmaps and dot-density maps are the points painter; a drill-down map is the hierarchy's drill over regions; pies on a map are a polar layout per anchor (`featureAnchors`). A raster tile map needs image tiles placed by the zoom (open). |
| 3D (94–100) | **proven, with the data table as the reading path** | #21: 3D scatter (1 500 points), lit 3D surface (24 × 24) on WebGL | An orbit camera as model state (undoable, in the URL, driven by commands). One matrix for both the GPU and the CPU, so hover and the focus indicator stand on the drawn pixel. Box guides and ticks for the app's labels. 3D bars and lines are more programs for the same scene. Mesh, isosurface and volume rendering are more programs and transforms (marching cubes; design). Highcharts' 3D pie and funnel are a camera over flat marks. A 3D map is geo rings extruded into the scene. |
| other (101–108) | **open** for 102, 103 and 106; the rest covered | none built | The funnel and pyramid are a stacked layout like the treemap's. A quadrant chart is a scatter with guides; the KPI indicator and annotations are the app's DOM over the chart's anchors. The carpet plot is a coordinate system. Open: the word cloud needs text measurement, the liquid fill needs animation, and the image plot needs raster images. |

### What the families changed in the architecture

Each addition is a decision in [`docs/decisions.md`](../decisions.md) (41–52). **No
non-negotiable rule changed:**

- the core still has zero runtime dependencies and no text (`guard.test.ts` covers the new
  folders);
- the contract tests style every family's scenario through `className` and `data-*` only, and
  the bare charts render no text of their own;
- every family's interaction state is a command on the model: drill, pin, explode, camera,
  viewport;
- every family reached by keyboard passes axe in e2e, on SVG, on the canvas (network, map points)
  and on WebGL (3D).

The additions:

1. **`ChartLayout`** (decision 41). A family plugs into the one engine as a layout. The layout
   places marks and guides, hit-tests them, owns its keymap, navigation and announcements, and
   answers gestures. The engine keeps one focus, live region, gesture and model wiring for every
   family. Without a layout, the cartesian hot paths are unchanged: `line-1m` and `scatter-300k`
   were re-measured after the refactor with no regression beyond the runs' spread. One case,
   the worker's wheel zoom at 1×, first came out at 47–50 fps; three more runs gave 57–58,
   Epic C's level ([performance.md](performance.md#the-cartesian-hot-path-after-the-refactor)).
2. **Coordinate systems** (`coord/`): `createCartesian` and `createPolar`, used by the families
   only.
3. **Marks and guides** (decision 42): one generic shape per mark (a path, a polygon, a point)
   with `fields` for the record. Four React parts draw every family (`Chart.Marks`, `Chart.Mark`,
   `Chart.Guides`, `Chart.Guide`). The canvas marks painter draws them at volume (decision 46).
4. **Transforms and scales** in the main entry (decision 45): binning, quartiles, density, OHLC
   downsampling, log and sequential scales.
5. **Opt-in entries** (decisions 43, 44, 47, 49): `/polar`, `/stats`, `/layout` and `/geo`, with
   3D inside `/webgl`. Import-graph tests keep them out of the main entry.
6. **The orbit camera** (decision 48): model state with `camera.*` commands, shared by the globe
   and the 3D scenes.
7. **New key actions** (decision 50): a compass (`go-north` and the other three directions) and
   `reset-view`.
8. **The data store took every family's shape** with no new store: bins, groups, candles with
   `fields`, regions as points (index i is feature i), and x/y/z.

### Open needs

| need | types | what it requires | rule at risk |
| --- | --- | --- | --- |
| animation | effect scatter (20), liquid fill (103); transitions for every family | A clock injected through the host, the same way the force simulation already steps. It interpolates a view between two commits. The model is untouched: an animation is never state. | none (the force layout already steps on the host's frames) |
| text measurement | word cloud (102) | A `measure(text, font)` function the app injects. The core cannot measure text, because it has no DOM and no text. | none: the app supplies the measure, as it supplies the labels |
| raster images | raster tile map (93), image plot (106) | An image part placed by the viewport: tiles chosen per zoom level, or one image stretched over two axes. The fetching is the app's. | none: the core computes the placement, and the app's `<img>` or canvas draws it |

### Numbers (reports only)

[performance.md](performance.md#epic-d-the-families) has the frames of the families at volume,
next to ECharts and ECharts GL. Size is in [final.md](final.md#size-a-report-not-a-budget): each
family is an opt-in entry of 6–14 KB gzipped, and the React stack with every family is 74 KB.
