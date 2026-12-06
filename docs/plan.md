# POC plan

Decided on 2026-12-05 (Epics #5 and #10; Q7 added by Epic C, #17; Q8 by Epic D, #23; Q7 at 5 M and
10 M revisited by Epic E, #30). Status at the end of this page.

## The question

Can a chart library for Fragiola (`@fragiola/charts`) be **headless**, handle **large data**, be
**accessible** and expose its **interaction state through the Fragiola model API**, all at once?

If yes, Fragiola can offer what Highcharts and AG Charts Enterprise sell, for free, in the shape
of every other Fragiola library: a framework-free core, thin adapters, styling by the app.

## Questions

| # | Question | Epic |
| --- | --- | --- |
| Q1 | Does **downsampling + SVG** handle volume (1 M points × 3 series, continuous zoom and pan, rendered by the framework)? | A (#5) |
| Q2 | Is a **headless canvas** usable (300 k scatter points styled from the theme's CSS custom properties, dark mode switch, hover and selection through the core's hit-testing)? | B (#10) |
| Q3 | Does the **hybrid layering** hold (canvas marks under SVG/DOM axes, tooltip, crosshair, focus, aligned during zoom and at high DPR)? | B (#10) |
| Q4 | Does **accessibility** really work (keyboard across series and points, screen reader announcements, also on the canvas chart)? | B (#10) |
| Q5 | Is **interaction state through the model API** worth it (synced charts, URL state, undo, untrusted JSON driving the chart, data kept outside the model)? | B (#10) |
| Q6 | Is the **headless API pleasant** (the same chart built with Tailwind classes and `data-*`, composed from parts)? | A (#5) |
| Q7 | Does the Fragiola architecture **match or beat ECharts (canvas and GL) and uPlot** on first render, zoom, pan and hover, unthrottled and at 4× CPU, from 300 k to 10 M points? | C (#17), E (#30) |
| Q8 | Can one framework-free core (coordinate systems, layouts, transforms, geo, 3D) with renderer-agnostic views, the headless primitive contract, the model API and the accessibility pattern cover **the whole competitor catalogue** (ECharts, Highcharts, AG Charts, Recharts, Nivo, Vega-Lite, Plotly, amCharts, ApexCharts), maps and 3D included? | D (#23) |

## Hypotheses

1. **The core can compute everything but pixels.** Scales, ticks, downsampled geometry,
   hit-testing and interaction state live in a framework-free core; SVG and canvas are two
   renderers of the same view (AGENTS.md rule 1).
2. **Downsampling makes SVG viable at volume.** Min-max per pixel keeps a line's visual envelope
   with at most four points per pixel column, so a million points become a few thousand path
   vertices, whatever the zoom.
3. **The framework can render every frame.** A zoom frame re-renders a few long `path` strings
   and the axes; React's commit fits the frame alongside the core's work.
4. **Data outside the model.** Series values stay in typed arrays keyed by series id; the model
   holds descriptors and interaction state as immutable JSON (Q5 weighs the cost).
5. **The primitive contract fits a chart.** Every part can be styled through `className`,
   `data-*` and children functions, with no reach into the engine and no cosmetic inline style.

## Scenarios

| scenario | where | question |
| --- | --- | --- |
| `line-1m` | playground; ECharts and uPlot in `baseline/` | Q1: 3 series × 1 M points on a time axis, wheel zoom, drag pan, crosshair and tooltip |
| `line-1m-area` | playground | Q1: the same as areas |
| `bars-composition` | playground | Q6: grouped and stacked bars from the small set, every part styled through Tailwind and `data-*`, dark theme switch |
| `custom-render` | playground | Q6: the line chart re-composed (custom ticks, a `render` override on the tooltip, a dashed series by state) |
| `scatter-300k`, `line-1m-canvas` | playground; ECharts and uPlot in `baseline/` (scatter) | Q2: 300 k points on a headless canvas in token mode; lines on canvas in token and paint function modes |
| `hybrid-alignment` | playground | Q3: one series on a canvas and in SVG over it, pixel-compared |
| `a11y-line`, `a11y-scatter` | playground | Q4: keyboard, live region, focus indicator and data table on SVG and canvas |
| `synced-charts`, `url-state`, `undo`, `ai-driven`, `cross-filter`, `live-feed` | playground | Q5: interaction state through the model API |
| `scatter-1m`, `scatter-1m-worker` | playground; ECharts, ECharts GL and uPlot in `baseline/` | Q7: 1 M clustered points on the canvas, in a worker and with WebGL (`?renderer=`) |
| `scatter-5m`, `scatter-10m` | playground; ECharts GL and ECharts (canvas) in `baseline/` | Q7: 5 M and 10 M points with WebGL (and the canvas and worker painters for "which renderer when") |
| `line-10m` | playground; ECharts and uPlot in `baseline/` | Q7: 10 walks × 1 M points in SVG and on the canvas (`?renderer=`) |

## Measurements

Taken by `pnpm perf` (`e2e/src/perf/`) into `docs/reports/data/<scenario>.json`, on the
maintainer's machine, each case **unthrottled** and with **4× CPU throttling** (CDP
`Emulation.setCPUThrottlingRate`, a mid-range laptop proxy), repeated (`PERF_REPEATS`, default 3):

- time to first render (navigation start to the chart's first paint);
- **presented frames** during a 5 s continuous wheel zoom, a 5 s drag pan and a pointer sweep
  (input sent at 60 Hz, never waiting for the page): read from a Chromium trace (`DrawFrame` on
  the page's compositor, `PipelineReporter` for dropped frames, Epic C), as fps, the time
  between presented frames (p50, p95, p99, max), dropped frames and missed vsyncs, with each
  frame's split (script, GC, style and layout, paint and commit, raster, display compositor);
  the trace reader is unit-tested on a recorded trace;
- long tasks (count and total);
- JS heap (CDP `Performance.getMetrics`);
- DOM and SVG node counts;
- for the Fragiola renderer, the core's share of each chart frame (view: downsample + path)
  against the whole render up to commit.

`pnpm bench` reports the core's own costs (`docs/reports/data/core-bench.json`): scale creation,
ticks, downsampling a full and a zoomed range, path building, index build, 10 000 hit queries.

**These numbers are reports, never CI gates and never a reason to stop work.** Machines differ:
a number only compares with another taken on the same machine in the same run, so the renderer
is always measured beside its baselines.

## Verdict rules

The references below are used only for the reports' verdicts.

- **Q1 yes** when all of these hold:
  - `line-1m` keeps about 60 fps (p95 frame ≤ ~17 ms) unthrottled and about 30 fps (p95 ≤
    ~33 ms) at 4× CPU during continuous zoom and pan;
  - first render stays in the same order of magnitude as uPlot and ECharts on the same data.

  The report separates the core's time from React's commit, so a "no" says which one failed.
- **Q6 yes** when every scenario is styled only through `className`, `data-*` and children
  functions, with no reach into `engine.adapter`, no DOM query and no cosmetic inline style, and
  the awkward points listed are API changes, not architecture changes.
- **Q2 yes** when `scatter-300k` on the canvas keeps about 60 fps unthrottled and about 30 fps at
  4× CPU during zoom and pan, in the same order as the uPlot and ECharts baselines on the same
  data; hover and selection work through the core's hit-testing; and a theme switch repaints from
  the CSS custom properties with no reload. The report splits core, paint and React.
- **Q3 yes** when the SVG and canvas strokes of the same series stay within one device pixel of
  each other (`hybrid-alignment`, Chebyshev distance of the ink) at rest and zoomed, at DPR 1 and
  2, and the canvas paints in the same frame as the SVG overlays.
- **Q4 yes** when every keyboard path works on SVG and on canvas (e2e), axe finds no violation,
  every announcement is the app's text (contract test), and the manual screen reader pass
  (`docs/reports/screen-readers.md`) hears what the checklist expects. Until that pass is done the
  verdict is **provisional**.
- **Q7** compares, for each scenario, interaction and throttling, **the best Fragiola renderer
  with the best baseline**, by presented fps for zoom and pan, and by dropped frames for hover
  (a pointer sweep: a chart whose crosshair snaps to data points has nothing new to show for many
  moves and presents no frame for them, so its fps undercounts; a dropped frame is an update the
  browser could not present in time). **Yes** when no case is
  worse beyond measurement noise (the spread of the `PERF_REPEATS` runs: worse means the
  Fragiola runs' best is worse than the baseline runs' worst); **partly** when the cases that remain
  worse each have a named cause and a known fix; **no** otherwise. First render is compared the
  same way, by its median. A scenario measured once counts as worse only past 10 % of the fps
  (5 dropped frames for hover); a baseline that presents no hover frame is left out of the hover
  comparison; the worker painter counts by its points' refresh rate and only unthrottled
  (decision 40).
- **Q8 yes** when every family of the inventory (`docs/reports/catalogue.md`) is either
  **proven** by a built representative that keeps the non-negotiable rules (AGENTS.md: core
  framework-free with zero dependencies, the primitive contract with no library text, the model
  API for interaction state with data outside it, keyboard and axe on every renderer) or
  **covered** by a proven family (it shares its core needs); **partly** when a family is
  **open** (a need no proof covers), with what it needs; **no** when a family breaks a
  non-negotiable rule. A family whose keyboard model does not hold counts as proven only with the
  data table as its stated accessible path.
- **Q5 yes** when the synced, URL, undo, AI-driven, cross-filter and live-feed scenarios are each
  built through `run`/`subscribe`/`dispatch` and middleware only, with no reach into the engine
  and no extra state store, and the model's cost per gesture step stays a small share of a frame.

A "no" on Q1 or Q6 does not stop the POC: Epic A finishes and writes the verdict honestly, and
Epic B's report weighs it.

## Phases

| Epic | content | status |
| --- | --- | --- |
| A (#5) | foundation; the core's math, model and engine; the React adapter with the SVG renderer; Q1 and Q6 (`docs/reports/svg.md`) | done: Q1 yes, Q6 yes |
| B (#10) | canvas, hybrid layers, accessibility, synced charts and URL state; Q2–Q5; the final report (`docs/reports/final.md`) | done: Q2 yes (one gap), Q3 yes, Q4 yes (provisional: screen reader pass pending), Q5 yes; recommendation: go, with changes |
| C (#17) | trace-based harness, stress scenarios, the canvas frame pipeline, WebGL and worker painters, Q7 (`docs/reports/performance.md`) | done: Q7 partly (better or equal on zoom and pan up to 1 M points and on every line case but two small ones; worse at 5 M and 10 M, where the CPU canvas loses zoom and pan to ECharts' progressive canvas and the hit test drops hover frames, and on hover at 300 k and 1 M unthrottled; each case with a named cause; WebGL unmeasured on a real GPU) |
| D (#23) | the competitor catalogue (`docs/reports/catalogue.md`); coordinate systems and layouts in the core; one representative per family (polar, hierarchy, flow, network, statistical, financial, matrix, geographic, 3D); Q8 and the full catalogue plan (`docs/reports/production-scope.md`) | done: Q8 partly (108 types in 11 families; ten families proven, 3D with the data table as its reading path; no rule broken; three open needs, animation, text measurement and raster images, hold five types: 20, 93, 102, 103, 106) |
| E (#30) | 5 M and 10 M points after the maintainer's real-GPU finding: `pnpm perf:gpu` and the renderer in every report, load metrics on both sides, CPU profiles, the deferred hit index, chunked WebGL uploads, the canvas' progressive exact frames and density pyramid, the ring-search hit test; the new 5 M / 10 M verdict (`docs/reports/performance.md`) | done: at 5 M and 10 M the CPU paths are better than or equal to ECharts' canvas on zoom, pan, hover and load, at 1× and 4×; WebGL against ECharts GL on a GPU open (the driver needs a reboot; `pnpm perf:gpu` is ready) |

## Status

| Issue | content | status |
| --- | --- | --- |
| #1 | foundation: monorepo, rules, plan, playground shell, datasets, perf harness, CI | done |
| #2 | core math: scales, ticks, downsampling, geometry, hit-testing | done |
| #3 | core model and engine: data store, model API, gestures, view | done |
| #4 | React adapter (SVG), Q1 and Q6 scenarios, baseline, `docs/reports/svg.md` | done |
| #6 | canvas renderer (token and paint modes), hybrid layers, Q2 and Q3, `docs/reports/canvas.md` | done |
| #7 | keyboard, announcements, live region, focus indicator, data table, Q4, `docs/reports/accessibility.md`, `docs/reports/screen-readers.md` | done (manual screen reader pass pending a person) |
| #8 | model API scenarios, overhead, data outside the model, Q5, `docs/reports/model-api.md` | done |
| #9 | `pnpm size`, `docs/reports/final.md`, `docs/reports/production-scope.md`, close-out | done |
| #13 | harness on presented frames from a Chromium trace, the causes of the canvas' lost frames, `scatter-1m` and `line-10m` | done |
| #14 | the canvas frame pipeline: data-space hit index, lazy view geometry, zoom preview, level of detail, circle stamps, lines filled as their ink | done |
| #15 | WebGL painter (`/webgl`), worker painter (`/worker`), `scatter-5m`, `scatter-10m`, `scatter-1m-worker`, ECharts GL baseline | done |
| #16 | Q7 verdict, size, final report, production scope, close-out | done |
| #18 | the catalogue, `ChartLayout`, coordinate systems, marks and guides; the polar family (`/polar`) | done |
| #19 | hierarchy, flow and network (`/layout`): treemap, sunburst, icicle, sankey, a 5 000-node force graph; the marks canvas | done |
| #20 | statistical, financial and matrix (`/stats`): histogram, box plot, violin, 1 M candles with volume, heatmap, calendar | done |
| #21 | geographic (`/geo`) and 3D (`/webgl`): choropleth, 100 000 map points, globe, 3D scatter and surface; the orbit camera | done |
| #22 | Q8 verdict, the full catalogue plan, size per family entry, final report, close-out | done |
| #26 | `pnpm perf:gpu`, the renderer in every perf JSON, load metrics on both sides, `pnpm perf:profile`, the named causes | done (no GPU reachable: CPU-side evidence) |
| #27 | the first frame before the hit index, hover "not ready" until then, the data sets made in a worker in both apps | done |
| #28 | no per-point CPU work on WebGL zoom and pan, chunked uploads, the canvas' progressive exact frames and pyramid gesture frames, the ring-search hit test, the playground's renderer by size and GPU | done |
| #29 | the final runs, the 5 M / 10 M verdict, the reports and the close-out | done |
