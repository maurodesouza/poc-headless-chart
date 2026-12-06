// Q8, the hierarchy family: a treemap, a sunburst and an icicle of one folder tree, placed by
// `createHierarchyLayout` (squarified and partition layouts), drawn with `Chart.Marks`, and walked
// as a tree by keyboard (arrows: siblings, Down: first child, Up: parent, +/-: drill in and out;
// a double click drills too). Drilling is the `hierarchy.drill` command. The names, sentences and
// tables are the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    type ChartDocument,
    createChartData,
    type HoverTarget,
    type Mark,
    useChart,
    useChartLayout,
} from "@poc/chart-react";
import { createHierarchyLayout, hierarchyData } from "@poc/chart-react/layout";
import { folderTree } from "@poc/datasets";
import { useMemo, useSyncExternalStore } from "react";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart, fillOf } from "../../kit/family-chart.tsx";

const SIZE = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const PERCENT = new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 1,
});
const ROWS = folderTree({ seed: 7, depth: 3, breadth: 6 });
const NAMES = ROWS.map((row) => row.name);
const megabytes = (value: number) => `${SIZE.format(value)} MB`;

function treeData(): { data: ChartData; ids: readonly string[] } {
    const result = hierarchyData(ROWS);
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("disk", result.value.values);
    return { data, ids: result.value.ids };
}

const doc = (kind: "treemap" | "sunburst" | "icicle"): ChartDocument => ({
    version: 1,
    axes: [],
    series: [{ id: "disk", kind }],
});

const pathOf = (path: readonly number[], index: number) =>
    [...path, index].map((at) => NAMES[at] ?? "").join(" / ");

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus": {
            const children = announcement.fields?.children ?? 0;
            const share = announcement.fields?.share;
            return `${pathOf(announcement.path ?? [], announcement.index)}: ${megabytes(announcement.y)}${share !== undefined ? `, ${PERCENT.format(share)}` : ""}${children > 0 ? `, ${children} items` : ""}. ${announcement.position} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
        }
        case "drill":
            return announcement.point
                ? `Showing ${pathOf(announcement.path, announcement.point.index)}.`
                : "Showing the whole disk.";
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
        <span className="font-medium">{NAMES[target.index] ?? ""}</span>{" "}
        {megabytes(target.y)}
    </>
);

/** A mark coloured by its top-level folder: the rank of its ancestor under the root. */
const INDEX_OF = new Map(ROWS.map((row, index) => [row.id, index]));
const TOP_LEVEL = ROWS.filter((row) => row.parentId === "root").map(
    (row) => row.id,
);
function topOf(index: number): number {
    let row = ROWS[index];
    while (row && row.parentId !== null && row.parentId !== "root") {
        row = ROWS[INDEX_OF.get(row.parentId) ?? -1];
    }
    return row ? Math.max(0, TOP_LEVEL.indexOf(row.id)) : 0;
}
const TOP = ROWS.map((_, index) => topOf(index));

const cellMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className={`${mark.index === 0 ? "fill-soft" : fillOf(TOP[mark.index] ?? 0)} stroke-base [fill-opacity:0.9] data-[depth=3]:[fill-opacity:0.75] data-[depth=4]:[fill-opacity:0.6] data-hovered:[fill-opacity:1] data-selected:stroke-contrast data-selected:stroke-2`}
    />
);

/** Names on the treemap's cells that are large enough (the app's text, placed from the marks). */
function CellLabels() {
    const layout = useChartLayout();
    return (
        <g aria-hidden className="pointer-events-none">
            {layout?.marks
                .filter(
                    (mark) =>
                        mark.shape.type === "rect" &&
                        mark.shape.width > 48 &&
                        mark.shape.height > 16 &&
                        (mark.fields?.share ?? 0) > 0,
                )
                .map((mark) =>
                    mark.shape.type === "rect" ? (
                        <text
                            key={mark.index}
                            x={mark.shape.x + 4}
                            y={mark.shape.y + 12}
                            className="fill-contrast text-[10px]"
                        >
                            {NAMES[mark.index]}
                        </text>
                    ) : null,
                )}
        </g>
    );
}

function DrillControls() {
    const { model } = useChart();
    const drill = useSyncExternalStore(model.subscribe, () =>
        model.get("drill"),
    );
    const parentIndex = drill
        ? ROWS.findIndex((row) => row.id === ROWS[drill.index]?.parentId)
        : -1;
    return (
        <div className="flex items-center gap-2 text-xs">
            <button
                type="button"
                data-testid="drill-up"
                disabled={!drill}
                onClick={() =>
                    model.run("hierarchy.drill", {
                        point:
                            parentIndex >= 0
                                ? { seriesId: "disk", index: parentIndex }
                                : null,
                    })
                }
                className="rounded border border-line px-2 py-1 hover:bg-soft disabled:opacity-50"
            >
                Up one level
            </button>
            <span data-testid="drill-path" className="text-muted">
                {drill ? NAMES[drill.index] : "disk"}
            </span>
        </div>
    );
}

export default function HierarchyGallery() {
    const charts = useMemo(
        () => ({
            treemap: {
                ...treeData(),
                layout: createHierarchyLayout({ padding: 2, paddingTop: 14 }),
            },
            sunburst: { ...treeData(), layout: createHierarchyLayout() },
            icicle: { ...treeData(), layout: createHierarchyLayout() },
        }),
        [],
    );
    const table = {
        caption: "Disk usage by folder",
        columns: ["Path", "Size"],
        rows: ROWS.filter((row) => row.value !== undefined).map((row) => [
            row.id.replace(/^root/, "disk"),
            megabytes(row.value ?? 0),
        ]),
    };
    return (
        <div className="grid gap-4 xl:grid-cols-3">
            {(["treemap", "sunburst", "icicle"] as const).map((kind) => (
                <FamilyChart
                    key={kind}
                    id={kind}
                    title={
                        kind === "treemap"
                            ? "Treemap"
                            : kind === "sunburst"
                              ? "Sunburst"
                              : "Icicle"
                    }
                    summary="Disk usage by folder; drill into a folder with + or a double click."
                    label="Disk usage"
                    roledescription={kind}
                    document={doc(kind)}
                    data={charts[kind].data}
                    layout={charts[kind].layout}
                    format={voice}
                    tooltip={tooltip}
                    table={table}
                    height="h-[340px]"
                    controls={<DrillControls />}
                >
                    <Chart.Marks>{cellMark}</Chart.Marks>
                    {kind === "treemap" ? (
                        <>
                            <CellLabels />
                            <ExposeChart />
                        </>
                    ) : null}
                </FamilyChart>
            ))}
        </div>
    );
}
