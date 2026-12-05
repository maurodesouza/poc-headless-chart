# Decisions

What was decided while building the POC, and why. Newest last. A decision that changes a
non-negotiable rule (AGENTS.md) is the maintainer's, never recorded here alone.

| # | date | decision | reason |
| --- | --- | --- | --- |
| 1 | 2026-12-05 | **Min-max per pixel bucket is the default downsampler**; LTTB stays as an option (`downsampleLttb`). | The bench (`docs/reports/data/core-bench.json`) puts them in the same order of cost (3 × 1 M, full range: min-max ~23 ms, LTTB ~17 ms; a 10 % zoom: ~2.8 ms against ~2.1 ms). The visual comparison decides: on a 20 001-point slice drawn on 800 px, min-max covers exactly the raw line's pixels (envelope error 0 px), LTTB misses by ~1.8 px per column on average (`docs/reports/data/downsample-comparison.svg`), and LTTB can drop an extreme (tested). A chart of a million points is read for its peaks: min-max keeps them. |
| 2 | 2026-12-05 | **The spatial index is a uniform grid**, built lazily on the first query; no quadtree. | 300 k points: the grid builds in ~5.5 ms and answers a query in ~8 µs (10 000 queries ~82 ms): far below a frame, for one hover query per frame. A quadtree was not built: the grid already meets the need, and the Epic's rule is "a grid unless a quadtree is clearly faster". |
| 3 | 2026-12-05 | **Time ticks follow a zone's wall clock through `Intl`**, with the zone code adapted from Calendar (`src/time-zone/`, origin headers). Scales take `"UTC"`, an IANA name, or `"local"`; the core API names stay as the Issue lists them, plus `timeTickInterval`, `timeIntervalBounds`, `visibleRange`, `projectPoints` and `inlineRange`. | Calendar already solved offsets per instant, DST gaps and overlaps (`"compatible"`) with no date library; writing it again would be duplication. The extra functions are the pieces the engine needs separately (the interval for formatting, the visible index range, the projected points a canvas reuses). |
