// Q8, the flow family: an energy sankey (sources, carriers, uses) placed by `createSankeyLayout`,
// drawn with `Chart.Marks` (links under nodes), walked by keyboard (Up/Down: a column, the inline
// arrows: columns, >: along a link, <: back along one). A cycle would be refused by the layout;
// the scenario shows its error. The names, sentences and table are the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type HoverTarget,
    type Mark,
    useChartLayout,
} from "@poc/chart-react";
import { createSankeyLayout, graphData } from "@poc/chart-react/layout";
import { useMemo } from "react";
import { FamilyChart, fillOf } from "../../kit/family-chart.tsx";

const NODES = [
    "Coal",
    "Gas",
    "Nuclear",
    "Wind",
    "Solar",
    "Electricity",
    "Heat",
    "Homes",
    "Industry",
    "Transport",
    "Losses",
];
const FLOWS: readonly [string, string, number][] = [
    ["Coal", "Electricity", 32],
    ["Coal", "Industry", 12],
    ["Gas", "Electricity", 28],
    ["Gas", "Heat", 22],
    ["Gas", "Industry", 9],
    ["Nuclear", "Electricity", 24],
    ["Wind", "Electricity", 18],
    ["Solar", "Electricity", 9],
    ["Solar", "Heat", 3],
    ["Electricity", "Homes", 34],
    ["Electricity", "Industry", 30],
    ["Electricity", "Transport", 8],
    ["Electricity", "Losses", 39],
    ["Heat", "Homes", 19],
    ["Heat", "Industry", 6],
];
const TWH = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const twh = (value: number) => `${TWH.format(value)} TWh`;

function flowData(): ChartData {
    const result = graphData(
        NODES.map((id) => ({ id })),
        FLOWS.map(([source, target, value]) => ({ source, target, value })),
    );
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("nodes", result.value.nodes);
    data.set("links", result.value.links);
    return data;
}

const nameOf = (seriesId: string, index: number) => {
    if (seriesId === "nodes") return NODES[index] ?? "";
    const flow = FLOWS[index];
    return flow ? `${flow[0]} to ${flow[1]}` : "";
};

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${nameOf(announcement.seriesId, announcement.index)}: ${twh(announcement.y)}. ${announcement.position} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "clear":
            return "Left the chart.";
        default:
            return "";
    }
};

const tooltip = (target: HoverTarget) => (
    <>
        <span className="font-medium">
            {nameOf(target.seriesId, target.index)}
        </span>{" "}
        {twh(target.y)}
    </>
);

const NODE_INDEX = new Map(NODES.map((name, index) => [name, index]));
const flowMark = (mark: Mark) =>
    mark.part === "link" ? (
        <Chart.Mark
            mark={mark}
            className={`${fillOf(NODE_INDEX.get(FLOWS[mark.index]?.[0] ?? "") ?? 0)} [fill-opacity:0.3] data-hovered:[fill-opacity:0.6] data-selected:[fill-opacity:0.7] data-focused:[fill-opacity:0.6]`}
        />
    ) : (
        <Chart.Mark
            mark={mark}
            className="fill-contrast data-hovered:fill-series-1 data-selected:fill-series-2"
        />
    );

function NodeLabels() {
    const layout = useChartLayout();
    if (!layout) return null;
    return (
        <g aria-hidden className="pointer-events-none">
            {layout.marks
                .filter(
                    (mark) =>
                        mark.part === "node" && mark.shape.type === "rect",
                )
                .map((mark) => {
                    const left = mark.x < layout.frame.cx;
                    return (
                        <text
                            key={mark.index}
                            x={mark.x + (left ? 10 : -10)}
                            y={mark.y}
                            dy="0.32em"
                            textAnchor={left ? "start" : "end"}
                            className="fill-contrast text-[11px]"
                        >
                            {NODES[mark.index]}
                        </text>
                    );
                })}
        </g>
    );
}

export default function Sankey() {
    const layout = useMemo(
        () => createSankeyLayout({ nodeWidth: 10, nodePadding: 12 }),
        [],
    );
    const data = useMemo(flowData, []);
    return (
        <div className="grid gap-4">
            <FamilyChart
                probe
                id="sankey"
                title="Sankey"
                summary="Energy flows from sources through carriers to uses, in TWh."
                label="Energy flows"
                roledescription="sankey diagram"
                document={{
                    version: 1,
                    axes: [],
                    series: [
                        { id: "nodes", kind: "node" },
                        { id: "links", kind: "link" },
                    ],
                }}
                data={data}
                layout={layout}
                format={voice}
                tooltip={tooltip}
                height="h-[420px]"
                insets={{ top: 8, bottom: 8, start: 8, end: 8 }}
                table={{
                    caption: "Energy flows",
                    columns: ["From", "To", "TWh"],
                    rows: FLOWS.map(([from, to, value]) => [from, to, value]),
                }}
            >
                <Chart.Marks>{flowMark}</Chart.Marks>
                <NodeLabels />
            </FamilyChart>
        </div>
    );
}
