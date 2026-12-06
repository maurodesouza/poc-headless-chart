// Q8 baselines: the hierarchy family in ECharts 6 (treemap and sunburst, the same folder tree as
// the playground's hierarchy-gallery), with ECharts' own drill (click a node) and tooltips.
// Configured from ECharts' documented options; nothing here is copied into packages/*.
import { folderTree } from "@poc/datasets";
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

interface Node {
    name: string;
    value?: number;
    children?: Node[];
}

function nested(): Node[] {
    const rows = folderTree({ seed: 7, depth: 3, breadth: 6 });
    const byId = new Map<string, Node>();
    const roots: Node[] = [];
    for (const row of rows) {
        const node: Node = {
            name: row.name,
            ...(row.value !== undefined ? { value: row.value } : {}),
        };
        byId.set(row.id, node);
        const parent =
            row.parentId === null ? undefined : byId.get(row.parentId);
        if (!parent) roots.push(node);
        else if (parent.children) parent.children.push(node);
        else parent.children = [node];
    }
    return roots;
}

export function hierarchyEcharts(
    root: HTMLElement,
    type: "treemap" | "sunburst",
): void {
    const container = chartFrame(root, `ECharts: ${type}`);
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: {},
        series: [
            type === "treemap"
                ? {
                      type: "treemap",
                      data: nested(),
                      leafDepth: undefined,
                      roam: false,
                  }
                : { type: "sunburst", data: nested(), radius: [0, "90%"] },
        ],
    });
}
