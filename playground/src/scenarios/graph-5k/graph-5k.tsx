// Q8, the network family at scale: 5 000 nodes in communities, placed by the force simulation
// (`createGraphLayout`, Barnes-Hut) that steps in a worker until it cools (its positions taken on
// the engine's frames), painted on
// a canvas (`ChartMarksCanvas`) with the hovered, selected and focused nodes in SVG over it.
// Drag a node to pin it (`node.pin`, one undoable commit); the inline arrows walk the nodes,
// ArrowDown goes on to a neighbour, ArrowUp back. The text is the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type HoverTarget,
    type Mark,
    useChart,
} from "@poc/chart-react";
import {
    ChartMarksCanvas,
    type MarkStyle,
    type MarksPainter,
} from "@poc/chart-react/canvas";
import { createGraphLayout, graphData } from "@poc/chart-react/layout";
import { forceWorkerSimulation } from "@poc/chart-react/worker";
import { communityGraph } from "@poc/datasets";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { usePalette } from "../../kit/use-palette.ts";

const SIZE = Number(new URLSearchParams(location.search).get("nodes") ?? 5000);
const GROUPS = 8;
const GRAPH = communityGraph({
    nodes: SIZE,
    groups: GROUPS,
    density: 1.3,
    seed: 11,
});

function networkData(): ChartData {
    const result = graphData(GRAPH.nodes, GRAPH.links);
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("nodes", result.value.nodes);
    data.set("links", result.value.links);
    return data;
}

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus": {
            const node = GRAPH.nodes[announcement.index];
            return `Node ${node?.id ?? ""}, community ${(node?.group ?? 0) + 1}, ${announcement.fields?.degree ?? 0} links${announcement.fields?.pinned ? ", pinned" : ""}. ${announcement.position} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
        }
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

const tooltip = (target: HoverTarget) => {
    const node = GRAPH.nodes[target.index];
    return (
        <>
            <span className="font-medium">{node?.id}</span> community{" "}
            {(node?.group ?? 0) + 1}
        </>
    );
};

const overlayMark = (mark: Mark) => (
    <Chart.Mark mark={mark} className="fill-none stroke-contrast stroke-2" />
);

function UnpinButton() {
    const { model } = useChart();
    return (
        <button
            type="button"
            data-testid="unpin"
            onClick={() => model.run("node.unpin", {})}
            className="self-start rounded border border-line px-2 py-1 text-xs hover:bg-soft"
        >
            Unpin every node
        </button>
    );
}

export default function Graph5k() {
    // the simulation steps in a worker: the main thread only draws its positions (Epic H)
    const worker = useMemo(
        () =>
            new Worker(new URL("../../kit/force-worker.ts", import.meta.url), {
                type: "module",
            }),
        [],
    );
    // stopped on unmount, not on StrictMode's second mount (the same worker serves it)
    const mounts = useRef(0);
    useEffect(() => {
        mounts.current += 1;
        return () => {
            const at = ++mounts.current;
            setTimeout(() => {
                if (mounts.current === at) worker.terminate();
            }, 0);
        };
    }, [worker]);
    const layout = useMemo(
        () =>
            createGraphLayout({
                radius: 2,
                idealLength: 14,
                simulation: forceWorkerSimulation(worker),
            }),
        [worker],
    );
    const data = useMemo(networkData, []);
    const palette = usePalette();
    const painterRef = useRef<MarksPainter | null>(null);
    // the harness reads `paint-stats` and runs `repaint`, as on the series painters
    const painter = useCallback(() => {
        const current = painterRef.current;
        return current
            ? {
                  get: () => current.stats(),
                  run: () => current.repaint(),
              }
            : null;
    }, []);
    const markStyle = useMemo(() => {
        const link: MarkStyle = {
            stroke: palette.line,
            lineWidth: 0.5,
            opacity: 0.6,
        };
        const groups: MarkStyle[] = Array.from(
            { length: GROUPS },
            (_, group) => ({
                fill:
                    palette.series[group % palette.series.length] ??
                    palette.contrast,
            }),
        );
        return (mark: Mark): MarkStyle | null =>
            mark.part === "link"
                ? link
                : (groups[GRAPH.nodes[mark.index]?.group ?? 0] ?? null);
    }, [palette]);
    return (
        <div className="grid gap-4">
            <FamilyChart
                id="graph"
                title={`Network, ${SIZE.toLocaleString("en")} nodes`}
                summary={`${SIZE.toLocaleString("en")} people in ${GROUPS} communities and ${GRAPH.links.length.toLocaleString("en")} links, laid out by a force simulation.`}
                label="Network of people"
                roledescription="network graph"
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
                height="h-[560px]"
                controls={<UnpinButton />}
                table={{
                    caption: "Communities",
                    columns: ["Community", "People"],
                    rows: Array.from({ length: GROUPS }, (_, group) => [
                        group + 1,
                        GRAPH.nodes.filter((node) => node.group === group)
                            .length,
                    ]),
                }}
                underlay={
                    <ChartMarksCanvas
                        markStyle={markStyle}
                        painterRef={painterRef}
                    />
                }
            >
                <Chart.Marks selected>{overlayMark}</Chart.Marks>
                <Chart.Marks hovered>{overlayMark}</Chart.Marks>
                <ExposeChart painter={painter} />
            </FamilyChart>
        </div>
    );
}
