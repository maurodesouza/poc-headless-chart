# Zero dependencies: what the core's math cost

Epic A, Issue #2. The core (`@poc/chart`) has no runtime dependency (its guard test), so the
scales, ticks, downsampling, geometry and hit-testing that d3-scale, d3-array, d3-shape and
uPlot would give are written here. This note records what that took.

## Lines per module

Counted on 2026-12-05 (`src/<module>/*.ts`; "code" leaves out comments and blank lines).

| module | what it holds | lines | code | test lines |
| --- | --- | --- | --- | --- |
| `scale/` | linear (`map`, `invert`, `nice`, `clamp`), time (over instants, with its zone), band (inner/outer padding, align, `indexAt`, RTL) | 219 | 177 | 123 |
| `tick/` | 1-2-5 linear ticks; time ticks from 1 ms to centuries, calendar-aligned in a zone; the interval for formatting | 265 | 221 | 229 |
| `time-zone/` | offsets through `Intl.DateTimeFormat#formatToParts` (cached per zone and hour), wall clock ↔ instant (`"compatible"`), epoch days. **Adapted from Calendar** | 197 | 141 | (in `tick/`) |
| `downsample/` | min-max per bucket, LTTB, the visible index range (binary search) | 258 | 215 | 137 |
| `geometry/` | point projection (`Float32Array`), line and area path data with gaps, grouped and stacked bars, the RTL inline range | 193 | 154 | 112 |
| `hit/` | nearest by x (binary search, gaps skipped), a lazily built uniform grid for 2D nearest | 231 | 203 | 96 |
| **total** | | **1 363** | **1 111** | **697** |

About 1 100 lines of code for the math a chart needs. For scale: d3-scale alone is several
thousand lines, and pulls d3-array, d3-interpolate, d3-format and d3-time with it.

## What was hard

- **Time ticks across zones and DST.** The tick candidates are generated on the wall clock
  (midnights, month starts, hour multiples) and then mapped to instants with Temporal's
  `"compatible"` rule: a skipped wall clock lands past the gap, a repeated one at its first
  instant. That keeps ticks unique and ascending on a 23-hour and a 25-hour day, which the tests
  force in `America/New_York` (also through `"local"`, with `TZ` set in the core's Vitest
  config). The zone code itself was not hard *here*: Calendar had it, and it was adapted, not
  rewritten (the risk the Epic named).
- **Picking the interval.** "About `count` ticks" across seven units means a table of steps that
  divide their parent unit (so hour ticks stay aligned within the day) and a nearest-in-ratio
  choice; years switch to 1-2-5 steps.
- **Min-max with gaps.** A `NaN` must end a line, so the bucket is flushed on a gap and one `NaN`
  point is kept; the output may grow past four points per bucket only by gaps (it grows its
  arrays then, rarely).
- **Floating point in ticks.** `0.1 × 3` is not `0.3`: small steps divide by the step's inverse.

## What is still missing compared with d3-scale's scope

- Scales: log, pow/sqrt, symlog, ordinal (colours), point, quantize/quantile/threshold,
  sequential and diverging (colour ramps), `rangeRound`, interpolators, `copy`/`unknown`.
- Ticks: a tick **format** (`tickFormat`, `d3-format`, multi-scale time formats). The core
  returns values and the interval; formatting is the app's, with `Intl` (by design: no text in
  the core), so an app writes its own formatter — a candidate for a small `Intl` parts helper.
- Time: week ticks (they need a locale's first day of the week), UTC-vs-local variants per
  interval, `d3-time`'s interval arithmetic (`offset`, `range`, `every`, `count`).
- Shapes: curves (monotone, step, basis, cardinal), stacks with offsets (expand, wiggle),
  arcs and pies (out of scope here), symbols.
- Data: bisectors with accessors, binning (histograms), extent/quantile helpers.

None of these blocks Epic A's scenarios; most would come back as opt-in subpaths in a real
`@fragiola/charts`, written fresh.

## Completed in Epic B: the whole core

Counted again at the end of Epic B (2026-12-05, `packages/core/src/<module>/`; "code" leaves out
comments and blank lines). The math above is a third of the core; the rest is what no
dependency would have given anyway (the model API, the engine, the keyboard, the painter).

| module | what it holds | lines | code |
| --- | --- | --- | --- |
| math: `scale/`, `tick/`, `time-zone/`, `downsample/`, `geometry/`, `hit/` | as above, plus the min-max block index (decision 12) | 1 500 | 1 228 |
| `data/` | the data store: typed arrays per series, revisions, extents | 173 | 150 |
| `model/`, `commands/`, `schema/` | the model API: state, bus, middleware, events, 14 commands with JSON Schemas, a JSON Schema validator | 1 881 | 1 685 |
| `engine/` | measure, wheel / drag / pinch / brush / click gestures batched per frame, hover, view memoisation, structural style | 1 693 | 1 528 |
| `keyboard/` | the keymap (RTL), x order for unsorted series, key targets, announcement records | 481 | 403 |
| `canvas/` (opt-in entry) | the painter, tokens from CSS custom properties, backing store, raster fast path | 896 | 738 |
| **core total** | | **6 624** | **5 732** |

Tests: 3 683 lines in `packages/core/tests` (223 tests across the repo). The React adapter adds
2 477 lines (2 058 code) for 25 `Chart.*` parts, 7 hooks and `ChartCanvas`.

### What d3 would still not cover

Besides the scale, tick, shape and data gaps listed above, a production chart needs pieces no
d3 module gives either, and the POC does not have: log and band-on-band (grouped) axes, stacked
areas, a second y axis' tick alignment, annotations and reference lines, legends with overflow,
touch gestures tested on real devices, export (PNG, SVG, CSV), and number and date formatting
helpers on `Intl` (the app writes its own today).

### Effort to production scope

A rough order, with the POC's measured lines as the unit (`production-scope.md` lists the work):
the core's math grows by about half again (log and pow scales, curves, stacks, week ticks,
formatting helpers: ~600–900 lines), the engine and model mostly harden rather than grow
(append path, hover by value, tests on touch devices), and the canvas entry gains circles,
bars and heatmaps as raster paths (~300–500 lines). Written without dependencies, that is weeks,
not months, for one person who knows the POC; the cost the zero-deps rule adds over a d3 base is
concentrated in time ticks and scales, which this POC already paid.
