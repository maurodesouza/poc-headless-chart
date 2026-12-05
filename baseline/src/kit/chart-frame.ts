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
