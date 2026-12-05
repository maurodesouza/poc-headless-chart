# Report: interaction state through the model API (Q5)

Epic B (#10), Issue #8. Verdict by the rule of [`docs/plan.md`](../plan.md#verdict-rules).
**The numbers are reports, never gates** (AGENTS.md rule 8).

- **Q5 — yes.** Six app scenarios (synced charts, URL state, undo, tool calls, a cross-filter, a
  live feed) are each built from `run`, `subscribe`, `dispatch`, `get` and one middleware, with no
  reach into `engine.adapter`, no extra state store and no package change but two small ones
  (below). The model API costs **~0.02 ms per gesture step unthrottled and ~0.1 ms at 4× CPU**
  (command, middleware chain, commit, event to three listeners): about 0.1–0.6 % of a 16.7 ms
  frame. The data kept outside the model holds up, with one cost named: replacing a
  million-point series is O(n) per call, so a live feed wants an append path (a v1 API change).

## The scenarios

All are app code in `playground/src/` (the packages ship no undo, no URL sync, no sync policy:
Fragiola's rule that app policy stays in the app). Lines are code lines (no comments or blanks).

| scenario | what the app does | API used | app code |
| --- | --- | --- | --- |
| `synced-charts` | three charts on one time axis share zoom and crosshair | `subscribe` → `run` on the others with `{ transient, meta: { sync } }`; the hover through `engine.run("hover-at")` | 231 (with three charts' markup) |
| `url-state` | viewport, hidden series and selection in the URL; reload, back and forward | `subscribe` (finished commits) → `pushState`; load and `popstate` → one `batch` through `dispatch` | 71 + a 50-line codec |
| `undo` | undo and redo of viewport, brush and selection; a gesture is one step | `subscribe` (`before` / `after`, `transient`), one `batch` through `dispatch` tagged `{ source: "undo" }` | 66 + a 71-line `undo.ts` |
| `ai-driven` | untrusted JSON tool calls; refusals shown with code and path; a veto | `get("commands")` (names, descriptions, JSON Schemas) as tools, `dispatch`, a `use` middleware | 228 (most of it the panel) |
| `cross-filter` | a brush filters a plain HTML table and a bar chart | `subscribe` → the bar chart's data store; the table reads `get` / `subscribe` by shape only | 160 + 51 |
| `live-feed` | 1 M points growing by 100 every 100 ms, oldest dropped in blocks | the data store's `set` with `subarray` views; a remap `batch` tagged `{ source: "feed" }` | 286 (with its stats) |

Shared kit: `interaction.ts` (95 lines: the commands that take a state to a saved viewport,
brush, selection and hidden set) and the scenarios' common chart (130 lines of markup).

E2E (`e2e/src/behaviour/model-api.test.ts`): zooming one synced chart zooms the others, with
their copies transient while the source's steps are, and the crosshair shows on all three; the
controlled variant too; the URL survives a reload and back/forward; an untrusted URL is refused
with its code; undo and redo restore the viewport, brush and selection with a gesture as one
step; tool calls apply, and malformed or refused ones show `vetoed at /seriesId`,
`invalid_payload at /domain`, `unknown_command`, and the app's own `invalid_json`; a brush
filters the table and the bars to the same months; the live feed keeps the selection and the
keyboard focus on their points across a drop, with the live region quiet for the remap.

## What was easy

- **Sync through `subscribe` and `run`.** Nine lines: copy the viewport commit to the others with
  the same `transient` flag and a `meta` tag that stops the echo. A transient zoom stays transient
  on the others, so their own listeners (an undo stack, a URL writer) see one step per gesture.
- **Undo from the event stream.** `before` / `after` and `transient` are all an undo stack needs:
  keep the state from before the first transient step, push it on the gesture's last commit if
  the viewport, brush or selection moved. Restoring is one `batch` (atomic, one event).
- **Tool calls.** `get("commands")` already is a tool list (name, description, payload and result
  JSON Schemas). `dispatch` validates the envelope and the payload and never throws; refusals
  carry a code and a JSON Pointer the panel shows as is. The veto ("never hide the last visible
  series") is a nine-line middleware: the permission boundary is where the guidelines put it.
- **Integration by shape.** The cross-filter's table never imports the chart library: it takes
  "something with `get("chart-state")` and `subscribe`". The bar chart is a second chart whose
  data store the app rewrites from the brush.

## What needed a workaround or a decision

- **A shared controlled viewport works, but is the worse way.** `viewport` + `onViewportChange`
  on each root (state in React) re-renders the three roots per gesture step, and the copies
  reach the other models as *finished* commits (the controlled prop applies values, not events),
  so the transient flag is lost. Kept as a toggle in the scenario; `subscribe` + `run` is the
  recommended pattern (decision 26).
- **The crosshair is engine state, not model state.** The hover is synced through
  `engine.run("hover-at")` with the source's pixel position, which assumes the charts share a
  layout (same width and insets). A hover by data value (`hover-at-value`, a new key) would remove
  that assumption; recorded as an API change, not built.
- **Indexes go stale when data is replaced** (decision 25). The selection and the focused point
  are `{ seriesId, index }`, and the model cannot see the data. Appending keeps every index valid;
  dropping the oldest points shifts them. The app knows by how much, so it remaps (or drops)
  through one `batch`; the library only ignores indexes past a series' end when it reads them
  (parts, the focus, announcements). Remapping by x inside the library was rejected: it guesses
  the app's identity of a point.
- **The app's own commits were announced.** The remap is a selection change, so the live region
  said it every drop. Announcements now carry the commit's `meta` (decision 22), and the app's
  formatter returns nothing for `{ source: "feed" }`.
- **Undo needs a restore helper.** Going from one state to another is several commands (zoom or
  reset each axis, set or clear the brush, set the selection, show or hide series):
  `interaction.ts` builds them. It is app code here; a `get("restore-commands", target)` key could
  be the library's if more apps need it.

## Overhead

Measured in the page on `line-1m` (3 × 1 M points) with every listener the chart has (the
engine, the React root's callbacks, the frame probe): 2 000 transient `viewport.zoom` steps in a
loop, the mean per step ([`data/model-api.json`](data/model-api.json)). React reads the view as
soon as the engine signals it, so each step also computes the view; that share (the engine's
`view-stats`) is taken out.

| per step | 1× | 4× |
| --- | --- | --- |
| `check` (validation, middleware, reducer; no commit) | 0.005 ms | 0.014 ms |
| `run`, transient, three listeners: model API only | ~0.02 ms | ~0.10 ms |
| `dispatch` of the same step as JSON: model API only | ~0.02 ms | ~0.08 ms |
| `run` with one more pass-through middleware: model API only | ~0.02 ms | ~0.08 ms |
| the view the step causes (downsampling 3 M points' visible range) | 2.98 ms | 12.6 ms |

The model is noise beside the view: the frame budget goes to the core's downsampling and React's
commit (svg.md), never to the command bus.

## Data outside the model

Hypothesis 4 holds: a million `Float64Array` points never enter the model, so a command never
clones, freezes or validates them, and `chart-json` stays a small descriptor document. Its costs,
seen in Epic B:

- **Indexes are not identities** (above): the app remaps when it replaces data.
- **Replacing is O(n).** Each `data.set` of the 1 M-point feed checks that x ascends, scans the
  extent, and invalidates the series' min-max block index, then the engine recomputes the view.
  Per 100 ms tick: `data.set` with the view React pulls in the same call took 11–29 ms (p50, two
  runs) unthrottled and ~36 ms at 4×, of which the view is 5–12 ms (21 ms at 4×). Fine at 10 Hz,
  wasteful for an append of 100 points. **v1 change:** `data.append(seriesId, x, y)` that extends
  the extent, the order check and the block index incrementally.
- **A saved chart is two things**: `chart-json` and the data. The URL scenario saves only
  interaction state, which is the common case; a full save needs the app's data beside it.

## Verdict

Yes: every Q5 scenario is a short piece of app code over the five verbs, the overhead is not
measurable against a frame, and the gaps found are new keys (`hover-at-value`, an append path,
perhaps `restore-commands`), not new mechanisms.
