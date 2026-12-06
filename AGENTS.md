# POC: headless chart

A proof of concept for a future Fragiola library, `@fragiola/charts`. It answers one question:

> Can a chart library for Fragiola be **headless** (the app styles every mark), handle **large
> data** (a million points per series), be **accessible**, and expose its **interaction state
> through the Fragiola model API**, all at once? That would be a paid-grade product (Highcharts,
> AG Charts Enterprise) for free.

Epic D (#23) added the last one: can the same architecture cover **every chart type the
competitors offer**, maps and 3D included ([`docs/reports/catalogue.md`](docs/reports/catalogue.md))?

The eight sub-questions, the scenarios, the measurements and how each verdict is reached are in
[`docs/plan.md`](docs/plan.md). The results go in `docs/reports/`; the decisions taken on the way
in [`docs/decisions.md`](docs/decisions.md).

| workspace | name | contains | depends on |
| --- | --- | --- | --- |
| `packages/core` | `@poc/chart` | the renderer-agnostic core: scales (linear, time, band, log, sequential), ticks, downsampling, transforms (binning, quartiles, density, OHLC), geometry, hit-testing, the data store, the model (model API), the engine (measure, gestures, keyboard, view, and the `ChartLayout` a family plugs in); the render pipeline (Epic G: mark buffers, the viewport as a `ViewTransform`, one buffer index, marks made on demand); the opt-in families at `@poc/chart/polar`, `/stats` (statistical, financial, matrix), `/layout` (hierarchy, flow, network) and `/geo`; the opt-in painters at `/canvas` (with the marks painter), `/webgl` (with the 3D scene) and `/worker` | nothing at runtime |
| `packages/react` | `@poc/chart-react` | the React adapter: the `Chart.*` primitives rendering SVG over the core's view (with the keyboard parts: focus indicator, live region, data table), `Chart.Marks` and `Chart.Guides` for the families, and the part hooks; `ChartCanvas` and `ChartMarksCanvas`, `ChartWebgl`, `ChartMarksWebgl` and `ChartScene`, `ChartWorkerCanvas` at `@poc/chart-react/canvas`, `/webgl` and `/worker`; the families' entries re-exported at `/polar`, `/stats`, `/layout`, `/geo` | `@poc/chart`; peers `react`, `react-dom` |
| `packages/datasets` | `@poc/datasets` (private) | seeded synthetic data: random walks (1 M per series), clustered scatter (300 k to 10 M), small categorical sets, hierarchies and graphs, candles (1 M bars), 3D clusters and surfaces; Natural Earth's 1:110m countries (public domain, v5.1.2, simplified and encoded by `scripts/build-world-countries.ts`) | none |
| `playground` | private | the scenarios at `/<scenario>` (Vite, React, Tailwind with the palette roles, light and dark) | the three packages |
| `baseline` | private | the same scenarios in ECharts, ECharts GL and uPlot, for comparison only (the families' at volume too: ECharts' treemap, sunburst, sankey, graph, candlestick, heatmap and map, ECharts GL's `scatter3D` and `surface`); Recharts as a size subject only | `echarts`, `echarts-gl`, `uplot`, `recharts` (devDependencies) |
| `e2e` | private | Playwright: behaviour, contract, alignment and accessibility tests (CI), and the performance harness (`pnpm perf`, local only) | |

## Non-negotiable rules

Decided in planning (Epic #5). Changing one is a decision for the maintainer, not an
implementation detail.

1. **The core is renderer-agnostic and framework-free.** It computes scales, ticks, downsampled
   series, geometry, hit-testing and keyboard targets, and holds the interaction state. It never
   decides how a mark looks. SVG (Epic A), canvas (Epic B) and WebGL (Epic C) are three renderers
   of the same view (the worker painter is the canvas renderer run in a worker); none of them
   changes what the core computes, and the library never switches renderer by itself. A chart
   family is a `ChartLayout` the one engine runs (decision 41): its marks and guides are the
   same view for every renderer, and without a layout the cartesian hot paths are unchanged.
2. **The Fragiola core rules apply to `@poc/chart`**, enforced by
   `packages/core/tests/guard.test.ts`:
   - zero runtime dependencies;
   - no framework import;
   - no global `document`, `window`, `requestAnimationFrame`, `ResizeObserver` (only through an
     injected host or the root's `ownerDocument.defaultView`);
   - style written only in `src/engine/structural-style.ts`, and only the properties it pins;
   - no `any` in exported declarations;
   - no CSS class names, no text.
3. **The headless primitive contract in the React adapter** (Fragiola guidelines,
   `components/primitives.md`):
   - one namespace (`Chart.*`) and part hooks (`{ state, props }`);
   - `render`, never `asChild`;
   - `ref` as a prop; forwarded props, internal handlers first;
   - `className` and `style` as a value or a function of the state; inline style structural only;
   - state only through `data-*` and ARIA, booleans present or absent;
   - `data-chart-part` on every element the adapter renders;
   - no text and no accessible names of its own.
4. **The model API for interaction state** (Fragiola guidelines, `architecture/model-api.md`):
   - immutable JSON state, a versioned document (`version: 1`) with its JSON Schema;
   - commands through a bus (`<entity>.<verb>` keys), results never throw;
   - `run`, `can`, `check`, `get`, `is`; `use` (middleware), `subscribe` (events), `dispatch`
     (untrusted JSON);
   - `get("commands")` with every command's JSON Schemas;
   - the engine holds view state (size, hover, gesture), and changes the model only by commands.
5. **Data is not model state.** Series values live in typed arrays in a data store keyed by series
   id (`createChartData`); the model holds the descriptors only. This is the hypothesis of
   question 5, recorded in `docs/decisions.md` with its cost.
6. **No code from references.** ECharts, uPlot, d3, visx and Recharts may be read to understand
   behaviour; nothing is copied, adapted or translated (Fragiola guidelines,
   `core-and-adapters.md#upstream-references`). ECharts and uPlot (and Recharts, for the
   size report of Epic B, and ECharts GL for Epic C) are installed only in `baseline/`, a private comparison app, and never imported by `packages/*`
   (`tests/dependencies.test.ts`). Code reused from a Fragiola project carries
   `// Adapted from <project> (fragiola/<repo>, <path>), same author and licence.`
7. **Nothing is published.** Private workspaces only: no npm release, no docs site. The
   repository's visibility is the maintainer's.
8. **Performance numbers are reports.** `pnpm perf` and `pnpm bench` write JSON for the reports;
   no test asserts a time or a size, nothing in CI gates on them, and no work stops over them
   (Fragiola guidelines, `architecture/size-and-performance.md`). The verdict thresholds of
   `docs/plan.md` are only for the written reports.

## Source layout

From the Fragiola guidelines (`repository.md#source-layout`). `pnpm check` runs `check:layout`
(`scripts/check-layout.ts`, tested by `tests/check-layout.test.ts`), which fails on a tracked
name that is not kebab-case and on a non-entry file at the root of a package's `src/`.

- **Every file and folder name is kebab-case**, the kebab-case of its main export
  (`createLinearScale` → `create-linear-scale.ts`, `ChartLine` → `chart-line.tsx`). Tool
  suffixes stay (`.test.ts`, `.perf.ts`, `.config.ts`). The only exceptions are names a tool
  fixes (`README.md`, `AGENTS.md`, `LICENSE`, `index.html`, `package.json`).
- **A package's `src/` is never flat.** Its root holds only its entries (`index.ts`, `parts.ts`,
  `canvas.ts`, `webgl.ts`, `worker.ts`, `polar.ts`, `stats.ts`, `layout.ts`, `geo.ts`).

  | workspace | folders |
  | --- | --- |
  | `core` | one per domain: `scale/`, `tick/`, `time-zone/`, `downsample/`, `transform/`, `geometry/`, `hit/`, `data/`, `model/`, `commands/`, `schema/`, `engine/`, `keyboard/`, `density/` (the density grid and pyramid), `coord/` (cartesian and polar coordinate systems), `marks/` (marks, guides and their hit test), `polar/`, `stats/`, `layout/` (hierarchy, sankey, force), `geo/`, `camera/` (the orbit camera's commands), `canvas/`, `webgl/` (`webgl/scene/`: the 3D camera, layout and painter), `worker/` (the families and painters reached only from their entries) |
  | `react` | `components/`, `hooks/`, `utils/`, `canvas/`, `webgl/`, `worker/`; the namespace in `parts.ts` |
  | `datasets` | `random/`, `series/`, `scatter/`, `categories/`, `hierarchy/`, `graph/`, `finance/`, `geo/`, `scene/` |
  | `playground` | `app/` (shell), `scenarios/<scenario>/` (and the manifest `scenarios.ts`), `kit/` (router, theme, probes, and the app code scenarios share: undo, URL state, announcements), `theme/` |
  | `baseline` | `echarts/` (ECharts GL's page too), `uplot/`, `kit/` |
  | `e2e` | `behaviour/`, `contract/`, `alignment/` (canvas and WebGL against SVG, and every shape kind's painters against the direct paint, pixel by pixel), `a11y/`, `perf/` (the harness: presented frames read from a Chromium trace) |

- **One public function, component or hook per file**, with its types beside it. Functions used
  only together may share a file.
- **In the core, `tests/` mirrors `src/`**; `tests/guard.test.ts` covers the whole package.
- **No barrel files inside the folders.** Entries import each module directly.
- Imports inside the workspaces carry their `.ts` / `.tsx` extension, so Node runs the sources
  (`pnpm bench`) without a build.
- Internal helpers follow `utils-implementation`: one namespace object per domain
  (`src/utils/<domain>/<domain>.ts`), readable names.

## Toolchain

| tool | version |
| --- | --- |
| Node | >= 24 |
| pnpm | 12 (`packageManager` pinned) |
| TypeScript | 7 (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) |
| React | 19.3 |
| Vite | 8 |
| Tailwind CSS | 4.3 (playground only) |
| Vitest | 5 |
| Playwright | 1.65 (Chromium), `@axe-core/playwright` |
| Biome | 2.6 |
| ECharts 6, ECharts GL 2.1, uPlot 1.6, Recharts 3 | `baseline/` only (Recharts: the size report only) |

**Pin dependencies to exact versions published at least 7 days before install**
(`npm view <pkg> time`), and check the current version on the registry when installing.
`tests/ci-workflow.test.ts` fails on a range.

## Scripts

| script | does |
| --- | --- |
| `pnpm check` | Biome lint and format check, then `check:layout` |
| `pnpm check:fix` | Biome with fixes |
| `pnpm typecheck` | the root's TypeScript (scripts, tests), then every workspace's `typecheck` |
| `pnpm test` | Vitest: the repo's own tests and every package's |
| `pnpm build` | the playground and the baseline (production builds) |
| `pnpm bench` | the core's bench (`scripts/bench.ts`) → `docs/reports/data/core-bench.json`; a report |
| `pnpm size` | the size report (`scripts/size.ts`): the entries and the baselines bundled the same way → `docs/reports/data/size.json`; a report |
| `pnpm e2e` | the Playwright suite (`e2e/`, project `e2e`: behaviour and contract), against production builds |
| `pnpm perf` | the performance harness (`e2e/`, project `perf`) → `docs/reports/data/<scenario>.json`; local only, a report (`PERF_REPEATS`, default 3; `PERF_THROTTLING`, `PERF_RENDERERS` and `PERF_INTERACTIONS` narrow a run, which then writes `<scenario>.partial.json`, untracked) |
| `pnpm perf:gpu` | the same harness in headed Google Chrome on the machine's GPU (project `perf-gpu`; a probe stops it on a software renderer, `PERF_GPU_ALLOW_SOFTWARE=1` overrides) → `docs/reports/data/gpu/<scenario>.json` (`.software.json` when not a GPU); every perf JSON records the WebGL `renderer` and `gpu` (decision 61); local only, a report |
| `pnpm perf:profile` | a V8 CPU profile of load, wheel zoom and drag pan per renderer, against unminified builds (`vite build --mode profile`) → `docs/reports/data/profile/<scenario>.json` (`PERF_PROFILE_SCENARIOS`, default `scatter-5m,scatter-10m`); local only, a report |
| `pnpm playground` | the playground's dev server on 5310 |

## CI

`.github/workflows/ci.yml` runs on pull requests and on a manual run:

- **Checks**: `pnpm check`, `typecheck`, `test`, `build`, and `pnpm size` as a smoke check (it
  must write its JSON; no value is asserted).
- **E2E**: `pnpm e2e` in `mcr.microsoft.com/playwright:v<version>-noble`, `<version>` being the
  exact pinned `@playwright/test`. No `playwright install`. `tests/ci-workflow.test.ts` ties the
  tag to the pin.
- `pnpm perf`, `pnpm perf:gpu`, `pnpm perf:profile` and `pnpm bench` never run in CI.

Pushing a change under `.github/workflows/` needs a token with the `workflow` scope, or a push
over SSH (this repository's `origin` uses SSH).

## Conventions

- Biome: 4-space indent, double quotes, LF, organized imports.
- Commits: gitmoji-conventional (`✨ feat(core): ...`, `🐛 fix(react): ...`, `✅ test(e2e): ...`,
  `🔧 chore: ...`, `📝 docs(reports): ...`), a short bullet body.
- Branches `<type>/epic-<n>-<short-description>`; worktrees under `.worktrees/`.
- Code, docs, issues, pull requests and commit messages in English.
- Every rule a reviewer would otherwise have to remember is a test (guard, layout, contract,
  manifest, CI image).
- A scenario added to the playground is added to its manifest
  (`playground/src/scenarios/scenarios.ts`) in the same change;
  `tests/playground-manifest.test.ts` enforces it.
- `/tmp` on the maintainer's machine is a small tmpfs: large installs, clones and caches go under
  `~/.cache`.
