# Screen reader pass

> **Status: pending, needs a person.** This environment cannot drive NVDA or VoiceOver, so
> nothing below has been heard yet. The automated suite (`e2e/src/a11y/`) already checks the
> roles, names, live region text and keyboard paths these announcements are built from, axe
> included. This pass is about what a screen reader actually says. Q4's verdict
> (`docs/reports/accessibility.md`) stays **provisional** until it is done.

## Setup

1. `pnpm install`, then `pnpm playground` (Vite on its dev port), or a production build:
   `pnpm --filter playground build && pnpm --filter playground preview --port 5310`.
2. One of:
   - **Windows**: NVDA (latest) with Firefox, then with Chrome.
   - **macOS**: VoiceOver (Cmd+F5) with Safari.
3. Open `/a11y-line` (SVG) and `/a11y-scatter` (canvas). Run the whole list on both: the DOM the
   screen reader reads is the same, the marks under it are not.
4. Record the screen reader, browser and versions in the results table, then one row per step:
   `as expected`, or what was said instead.

Wording differs between screen readers. What matters is the role, the name, the description and
the sentence from the live region, not the exact words around them.

## Checklist

### Reaching the chart

1. From the summary paragraph, press Tab once. Expected: the chart's name ("Daily values, Lisbon
   and Porto, 2025" / "Six clusters of points"), its role description ("line chart" / "scatter
   plot") and its description (the summary paragraph, through `aria-describedby`).
2. **NVDA:** note whether NVDA switched to focus mode by itself on the plot (a `group` with
   `tabindex`). If it did not, the arrows move NVDA's browse cursor instead of the chart: press
   NVDA+Space and note it. This decides whether the plot should be `role="application"`
   (decision 21; an app can pass `role="application"` to `Chart.Plot` to try it).
3. **VoiceOver:** note whether the arrows reach the chart without VO keys (they should: the plot
   has the focus, and VoiceOver passes plain arrows to it unless Quick Nav is on; turn Quick Nav
   off with Left+Right arrows together if needed).

### Walking the points

4. ArrowRight. Expected, once: "Lisbon, Jan 1, 2025: <value>. Point 1 of 365." (scatter: "North
   cluster, <x>: <y>. Point 1 of <count>."). Only the live region's sentence, said politely
   after any current speech, not interrupted.
5. ArrowRight several times slowly. Expected: each point read once, the date or x growing.
6. Hold ArrowRight for two seconds. Expected: not every point read; the first, then the last
   one when the key is released (the live region is throttled to one sentence per 300 ms).
7. ArrowDown, ArrowUp. Expected: the other series ("Porto" / "East cluster"), at the nearest x.
8. Home, End, PageDown, PageUp. Expected: the first and last points, then jumps of a tenth of
   the view, each read with its position.
9. The same sentence twice (End, then End again). Expected: read again the second time.

### Selecting, zooming, leaving

10. Enter. Expected: "Selected Lisbon, <day>. 1 selected." Shift+Enter on another point: "…2
    selected." Then Enter alone: back to one.
11. `+` three times, then `-` until the whole range shows. Expected: "Showing <day> to <day>."
    for each zoom, then "Showing everything."
12. Escape. Expected: "Left the points." The focus ring disappears; the focus stays on the plot.
13. Tab onward. Expected: the legend's toggle buttons ("Lisbon, toggle button, pressed"), then
    the keymap help ("Keyboard: Tab to the chart, then", collapsed).

### The alternatives

14. Open the keymap help (Enter on its summary). Expected: a description list of keys and
    actions, read in order.
15. Activate "Show data table". Expected: "expanded"; Tab reaches the table region, named by its
    caption ("Lisbon, every point"). With the table navigation keys (NVDA Ctrl+Alt+arrows, VO
    Ctrl+Option+arrows) the reader announces the column headers ("Day", "Value") and a row
    count of 366 (365 rows and the header), although only a few dozen rows exist in the DOM.
16. Scroll the table with the reader's table navigation to row 200. Expected: the row is read
    with its real row number (`aria-rowindex`), not its place among the rendered rows.

### Canvas only (`/a11y-scatter`)

17. Steps 4–12 again. Expected: the same kind of sentences. Nothing is read from the canvas
    itself (it is `aria-hidden`); everything comes from the plot, the live region and the table.

## Results

| screen reader | browser | version | step | result |
| --- | --- | --- | --- | --- |
| NVDA | Firefox | | | pending |
| NVDA | Chrome | | | pending |
| VoiceOver | Safari | | | pending |
