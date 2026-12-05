// The one place the core writes a style (the guard test's only exception, AGENTS.md rule 2): the
// plot's `touch-action: none`, without which a browser takes touches for its own scroll and zoom
// and cancels the chart's pan and pinch. Only this property.

/** Keeps the browser's own touch panning and zooming off the plot (the engine runs them). */
export function writeTouchAction(element: Element): void {
    (element as HTMLElement).style.setProperty("touch-action", "none");
}

/** Removes what {@link writeTouchAction} wrote. */
export function clearTouchAction(element: Element): void {
    (element as HTMLElement).style.removeProperty("touch-action");
}
