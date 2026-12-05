// The baseline app (private): the Q1 scenario in ECharts and uPlot, for comparison only (AGENTS.md
// rule 6), at `/<library>/<scenario>`.
import { lineEcharts } from "./echarts/line-1m.ts";
import { lineUplot } from "./uplot/line-1m.ts";

const PAGES: Record<string, (root: HTMLElement) => void> = {
    "/echarts/line-1m": lineEcharts,
    "/uplot/line-1m": lineUplot,
};

const root = document.getElementById("root");
if (root) {
    const page = PAGES[location.pathname];
    if (page) {
        page(root);
    } else {
        const heading = document.createElement("h1");
        heading.textContent = "Baseline";
        const list = document.createElement("ul");
        for (const path of Object.keys(PAGES)) {
            const item = document.createElement("li");
            const link = document.createElement("a");
            link.href = path;
            link.textContent = path;
            item.append(link);
            list.append(item);
        }
        root.append(heading, list);
    }
}
