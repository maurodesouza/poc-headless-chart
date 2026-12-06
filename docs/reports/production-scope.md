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
| 5 | Engine: split optional parts (brush, keyboard, announcements) so the core shakes; touch gestures tested on devices; the view keeps the segment entering the plot from a point outside it (WebGL draws it, the SVG and canvas do not) | M | reused, restructured (the canvas zoom spikes were profiled and fixed in Epic C: [performance.md](performance.md)) |
| 6 | Canvas entry: bars as raster paths, heatmap; the token reader per theme; DPR handling; the preview's resampled ink (re-stamp the last columns instead of stretching them) | M | painter, frame pipeline (preview, level of detail, circle masks, lines filled as their ink), backing store, token convention: reused |
| 6b | WebGL entry: lines with round joins that still align at rest, area and bar programs, picking stays in the core; tested on real GPUs (the POC measured software WebGL only); the worker painter for lines | M | WebGL painter (values once, uniforms per frame, hi/lo precision, context loss), worker painter and its fallback: reused |
| 6c | Renderer guidance in the docs: which painter per volume and mark, from [performance.md](performance.md#which-renderer-when); the library never switches by itself | S | the report's table |
| 7 | React adapter: the Q6 changes (`Chart.AxisTicks`, tooltip offset, `data-series-index`), docs leading with stable children | M | 25 parts and 7 hooks reused; `use-render` and `merge-props` stay adapted from Dockable |
| 8 | Accessibility: run the screen reader pass, settle `group` vs `application`, keymap docs, data table sorting | S–M | keyboard model, records, live region, focus indicator, data table: reused |
| 9 | Docs site: concepts (core, view, renderers, layers, tokens, model API), recipes in Tailwind, the a11y guide, an AI / automation guide from `get("commands")` | L | the playground scenarios become examples |
| 10 | Tests: keep the POC's unit, contract, alignment and a11y e2e; add visual regression for recipes; the perf harness (presented frames from a Chromium trace) as a local report, plus a run on a machine with a GPU | M | reused |
| 11 | Second adapter (Vue or Svelte), after v1 | L | the core needs nothing new: it is framework-free |

Rough total for v1 (rows 1–10, with 6b and 6c): three months for one person, most of it docs, recipes
and hardening rather than new architecture.

## Rewritten, not reused

- The playground's kit (undo, URL state, interaction restore): app code, which becomes
  documentation examples, not package code.
- The baseline app and its probes: a comparison tool, not a deliverable.
- The perf harness' probe hooks (`window.__poc*`): replaced by a documented stats key on the
  engine if the library keeps one.
