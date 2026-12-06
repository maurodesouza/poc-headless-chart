# POC: headless chart

A proof of concept for a future Fragiola library, `@fragiola/charts`: can a chart library be
headless, handle a million points, be accessible and expose its interaction state through the
Fragiola model API, all at once?

- The question, the scenarios, the measurements and the verdict rules: [`docs/plan.md`](docs/plan.md).
- The rules, the layout and the toolchain: [`AGENTS.md`](AGENTS.md).
- **The answer: [`docs/reports/final.md`](docs/reports/final.md)** (go, with changes), with the
  per-question reports in [`docs/reports/`](docs/reports) and the road to a library in
  [`production-scope.md`](docs/reports/production-scope.md).
- **Frames at volume against ECharts, ECharts GL and uPlot, 300 k to 10 M points (Q7):
  [`performance.md`](docs/reports/performance.md)** (partly), with which renderer to pick when.

Nothing here is published: every workspace is private.

## Run it

Node 24 or later and pnpm 12 (the pinned version comes from `packageManager`).

```sh
pnpm install
pnpm playground     # the scenarios, on http://localhost:5310
pnpm test           # unit tests (core, adapter, datasets, repo guards)
pnpm e2e            # Playwright: behaviour and contract, against production builds
pnpm perf           # the performance harness: writes docs/reports/data/*.json (local only)
                    # narrow it with PERF_RENDERERS, PERF_INTERACTIONS, PERF_THROTTLING, PERF_REPEATS
pnpm bench          # the core's bench: writes docs/reports/data/core-bench.json
pnpm size           # the size report: writes docs/reports/data/size.json
```

`pnpm check`, `pnpm typecheck` and `pnpm build` are what CI runs besides the tests.

## Licence

MIT.
