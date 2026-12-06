// The page around a baseline chart: a title and a container the size of the playground's chart
// (992 × 420 at the harness's 1280 px viewport), marked `data-testid="chart"` for the harness.
export function chartFrame(root: HTMLElement, title: string): HTMLElement {
    const heading = document.createElement("h1");
    heading.textContent = title;
    heading.style.font = "600 18px system-ui";
    const container = document.createElement("div");
    container.dataset.testid = "chart";
    container.style.width = "992px";
    container.style.height = "420px";
    root.append(heading, container);
    return container;
}

/**
 * A gallery's page: one container per chart (`data-testid="chart-<id>"`, the playground's card
 * ids), each about a playground card's plot (480 × 300 by default), in a two-column grid.
 */
export function galleryFrame(
    root: HTMLElement,
    title: string,
    ids: readonly string[],
    size: { width?: number; height?: number } = {},
): HTMLElement[] {
    const heading = document.createElement("h1");
    heading.textContent = title;
    heading.style.font = "600 18px system-ui";
    const grid = document.createElement("div");
    grid.style.display = "grid";
    grid.style.gridTemplateColumns = "repeat(2, max-content)";
    grid.style.gap = "16px";
    const containers = ids.map((id) => {
        const container = document.createElement("div");
        container.dataset.testid = `chart-${id}`;
        container.style.width = `${size.width ?? 480}px`;
        container.style.height = `${size.height ?? 300}px`;
        grid.append(container);
        return container;
    });
    root.append(heading, grid);
    return containers;
}

/** Marks the first render once every one of `count` charts has finished its first frame. */
export function allFinished(count: number, done: () => void): () => void {
    let left = count;
    return () => {
        left -= 1;
        if (left === 0) done();
    };
}
