# Accessibility (Q4)

> **Q4: yes, provisional.** Every keyboard path works on SVG and on canvas, axe finds no
> violation on the a11y scenarios, and every sentence a screen reader hears is the app's (a
> contract test). What no automated test can say is how NVDA and VoiceOver actually voice it: the
> manual pass (`docs/reports/screen-readers.md`) is pending a person, and the verdict stays
> provisional until it is done. Its one open risk is NVDA's browse mode on a `group` plot
> (below).

The rule (`docs/plan.md`, "Verdict rules"): keyboard paths on both renderers in e2e, axe clean,
the app's text only, and the manual pass hearing what the checklist expects.

## What was built

**The keyboard model is in the core** (`packages/core/src/keyboard/`, no framework):

- The plot is the chart's **one tab stop** (`tabIndex=0`, `role="group"`); the app names it
  (`aria-label`), gives it a role description (`aria-roledescription="line chart"`) and points
  `aria-describedby` at its own summary. No point has an element, so there is no roving tabindex
  and no `aria-activedescendant`: the focused point is model state (`point.focus`), and the
  focus indicator and the live region show it.
- Keys, as data (`engine.get("keymap")`, `KeymapEntry { key, shift?, action }`): Left/Right the
  previous and next point, Up/Down the other series at the nearest x, Home/End the first and
  last point in view, PageUp/PageDown a tenth of the view, `+`/`-` zoom around the focused
  point, Shift+Left/Right pan, Enter/Space select (with Shift: add), Escape clears the brush,
  then the focus. In a right-to-left page Left and Right swap (the x axis is mirrored). The
  playground's keymap help is built from the same entries, so it cannot drift.
- Points are walked **in x order** even when a series is stored unsorted (the 300 k scatter): a
  permutation sorted by x is built once per stored series (a `Uint32Array`, cached); gaps (NaN)
  are skipped; a series switch lands on the nearest x; focusing a point outside a zoomed view
  pans to it; a hidden series is never focused.
- Keyboard commands carry `meta: { source: "keyboard" }`, so an app (or the announcer) can tell
  them from a pointer's.

**Announcements are records, never text.** Each commit that moves the focus, changes the
selection, or (from the keyboard) zooms, pans or clears becomes a `ChartAnnouncement`:
`focus { seriesId, index, x, y, position, count, selected }`, `selection { size, added? }`,
`viewport { axisId, domain }`, `clear { what }`. Transient gesture steps announce nothing. The
engine exposes the last one (`get("announcement")`, change `"announcement"`).

**The React parts** (`@poc/chart-react`):

- `Chart.LiveRegion format={…}`: a `role="status"`, `aria-live="polite"`, `aria-atomic` `div`
  holding the app's sentence. Throttled (300 ms, leading and trailing) so a held key says the
  first and the last point, not fifty. A repeated sentence is said again (a trailing no-break
  space toggles; the only character the library adds, and not a word).
- `Chart.FocusIndicator`: a `circle` on the focused point while the plot has the keyboard focus
  (`:focus-visible`, or a key after a click), with `data-focused`, `data-series-id`,
  `data-index`; the ring's look is the app's.
- `Chart.DataTable`: the series as a `table`, **virtualised**: only the rows in view are in the
  DOM; `aria-rowcount` and `aria-rowindex` give the real size and places; header and cells are
  the app's children; one series per table (the app picks it); it reads the chart's store, or
  one beside the chart (`data`).
- `Chart.Plot` gains `data-focused` and `data-focus-visible` for the app's ring.

**Reduced motion:** the charts have no animated transitions (a zoom or pan is applied in the next
frame, never tweened), so there is nothing for `prefers-reduced-motion` to skip; recorded
(decision 24) rather than adding a host read with no effect.

## Evidence

- Core unit tests (`packages/core/tests/keyboard/`): every key, RTL mirroring, x order on an
  unsorted series, gaps, hidden series, the page jump, bringing a point into view, zoom and pan
  around the focus, Escape's order, the announcement records and that transient steps and
  pointer zooms are not announced.
- Adapter tests (`packages/react/tests/a11y.test.tsx`): the tab stop and role, the focus
  indicator, the live region's role and attributes, the formatter's text and nothing else, the
  throttle (fake timers), the data table's windowing and row indexes.
- E2E (`e2e/src/a11y/keyboard.test.ts`), on the production build:
  - `a11y-line` (SVG): Tab reaches the plot; arrows, Down/Up, Home/End, PageDown, Enter,
    Shift+Enter, `+`/`-`, Escape, each checked on the focus indicator's `data-*`, the live
    region's text and the viewport (`data-zoomed`);
  - `a11y-scatter` (canvas, 300 k unsorted points): the arrows walk a cluster in increasing x,
    Down switches cluster, Enter selects, the focus ring is drawn over the canvas;
  - the throttle: twenty quick ArrowRight presses produce fewer than twenty sentences, the first
    and the last among them;
  - the data table: `aria-rowcount` 366 / 1 000 001 (`line-1m`) / tens of thousands
    (`a11y-scatter`) with fewer than 40 rows rendered, scrolled to the end with the last row's
    real index;
  - axe with the focus, the keymap help and the table open: no violation, both scenarios;
  - an accessibility-tree snapshot (`toMatchAriaSnapshot`): the named group and the status;
  - `line-1m` (3 × 1 M points): the keyboard reaches point 1 000 000 with End.
- Contract (`e2e/src/contract/primitives.test.ts`): on the bare chart, after arrows, Enter and
  `+`, the live region, focus indicator and data table hold **no text** (the formatter returns
  none), no name and no class, and every element has `data-chart-part`.

## What remains for the manual pass

- How NVDA treats a focusable `role="group"`: if it stays in browse mode, the arrows move its
  virtual cursor and never reach the chart until the user presses NVDA+Space. `role="application"`
  would force focus mode but hides everything inside from browse mode and is easy to misuse;
  `group` was chosen (decision 21) because every point is reachable from the live region and
  the table anyway, and the app can pass `role="application"` if the pass shows it is needed.
- Whether a polite live region with a 300 ms throttle feels responsive, or should be shorter.
- Whether the virtual table's row count and indexes are read as the real ones.

## Compared with ECharts and Highcharts

Read from their documentation (ECharts handbook "Accessibility", Highcharts "Accessibility
module" and API reference), not measured.

| | Fragiola POC | ECharts `aria` | Highcharts accessibility module |
| --- | --- | --- | --- |
| Turned on | parts the app composes | `aria.show: true` and `AriaComponent` | `modules/accessibility.js` (in every licence) |
| Text | **the app's only**: records + the app's formatter | generated from templates into the container's `aria-label`; overridable (`aria.general.*`, `aria.description`) | built-in English strings (`lang.accessibility`, e.g. "Interactive chart"), overridable; point text from formats (`accessibility.point.valueDescriptionFormat`, `descriptionFormatter`) |
| Keyboard between points | yes, in x order, both renderers | not documented | yes (`accessibility.keyboardNavigation`, series, points, legend, with a focus border) |
| Live announcements | focus, selection, keyboard zoom | none documented | `announceNewData` for data updates |
| Data table | virtualised `Chart.DataTable` | none in `aria` | "View as data table" (export-data module) |
| Non-colour cue | the app's (classes, `data-*`) | `aria.decal` patterns | pattern fills (separate module) |
| Canvas | everything accessible lives in the DOM layer over it | the label sits on the container, whatever the renderer | SVG renderer |

What the POC shows: a headless chart can match Highcharts' keyboard reach without a single
string of its own, and do it identically on a canvas, because the accessible layer is the DOM
over the marks, not the marks. What it does not have: sonification, a generated summary (the app
writes it), and Highcharts' years of screen reader testing; the manual pass is the first step.
