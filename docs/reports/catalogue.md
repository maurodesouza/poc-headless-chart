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
| polar | #18 | pie, donut (centre slot), nested rings, radar, gauge (bands, needle), polar bars, rose |
| hierarchy, flow, network | #19 | treemap, sunburst with drill-down, sankey, a 5 000-node force graph |
| statistical, financial, matrix | #20 | histogram, box plot, violin, candlestick and OHLC with volume at 1 M bars, heatmap, calendar heatmap |
| geographic, 3D | #21 | choropleth, map points (100 k), globe, 3D scatter, 3D surface |

## The Q8 verdict

Written by #22 from what #18–#21 built: see the sections below once they are filled.
