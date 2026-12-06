// Q8, the 3D family: a scatter of three clusters in a cube, drawn by WebGL (`ChartScene`), seen
// by the orbit camera (model state: drag or Shift and an arrow to turn, the wheel or + / - to
// zoom, 0 to go home; undo and the URL keep it). The points are also the layout's marks,
// projected on the CPU: hover, selection, focus and the walk (arrows along a cluster, Up and Down
// across clusters) work as on any chart. A point hidden behind others is still reached and
// announced; the data table lists them all.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type HoverTarget,
} from "@poc/chart-react";
import {
    ChartScene,
    createSceneLayout,
    type ScenePainter,
} from "@poc/chart-react/webgl";
import { clusters3d } from "@poc/datasets";
import { useCallback, useMemo, useRef } from "react";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { HistoryControls } from "../../kit/history-controls.tsx";
import {
    cameraSentence,
    formatNumber,
    overlayMark,
    SceneAxes,
} from "../../kit/scene-parts.tsx";
import { usePalette } from "../../kit/use-palette.ts";

const PER_CLUSTER = Number(
    new URLSearchParams(location.search).get("points") ?? 500,
);
const CLUSTERS = [
    { id: "a", name: "Cluster A" },
    { id: "b", name: "Cluster B" },
    { id: "c", name: "Cluster C" },
] as const;
const POINTS = clusters3d({ perCluster: PER_CLUSTER, seed: 33 });

function sceneData(): ChartData {
    const data = createChartData();
    CLUSTERS.forEach((cluster, index) => {
        const points = POINTS[index];
        if (!points) return;
        data.set(
            cluster.id,
            { x: points.x, y: points.y, fields: { z: points.z } },
            { sorted: false },
        );
    });
    return data;
}

const nameOf = (seriesId: string) =>
    CLUSTERS.find((cluster) => cluster.id === seriesId)?.name ?? seriesId;
const zOf = (seriesId: string, index: number) =>
    POINTS[CLUSTERS.findIndex((cluster) => cluster.id === seriesId)]?.z[
        index
    ] ?? Number.NaN;

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${nameOf(announcement.seriesId)}, x ${formatNumber(announcement.x)}, y ${formatNumber(announcement.y)}, z ${formatNumber(announcement.fields?.z ?? Number.NaN)}. Point ${announcement.index + 1} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "camera":
            return cameraSentence(
                announcement.yaw,
                announcement.pitch,
                announcement.distance,
            );
        case "clear":
            return "Left the chart.";
        default:
            return "";
    }
};

const tooltip = (target: HoverTarget) => (
    <>
        <span className="font-medium">{nameOf(target.seriesId)}</span> x{" "}
        {formatNumber(target.x)}, y {formatNumber(target.y)}, z{" "}
        {formatNumber(zOf(target.seriesId, target.index))}
    </>
);

export default function Scatter3d() {
    const layout = useMemo(() => createSceneLayout(), []);
    const data = useMemo(sceneData, []);
    const palette = usePalette();
    const sceneStyle = useMemo(
        () => ({
            color: (seriesId: string) =>
                palette.series[
                    CLUSTERS.findIndex((cluster) => cluster.id === seriesId)
                ] ?? palette.contrast,
            tones: palette.sequential,
            pointSize: 6,
        }),
        [palette],
    );
    const painterRef = useRef<ScenePainter | null>(null);
    const painter = useCallback(() => {
        const current = painterRef.current;
        return current
            ? { get: () => current.stats(), run: () => current.repaint() }
            : null;
    }, []);
    return (
        <FamilyChart
            id="scatter-3d"
            title="3D scatter, three clusters"
            summary={`${(PER_CLUSTER * 3).toLocaleString("en")} points in three clusters, in a cube you can turn. Points behind others are reached by the keyboard and listed in the table.`}
            label="3D scatter of three clusters"
            roledescription="3D scatter plot"
            document={{
                version: 1,
                axes: [],
                series: CLUSTERS.map((cluster) => ({
                    id: cluster.id,
                    kind: "scatter-3d" as const,
                })),
            }}
            data={data}
            layout={layout}
            format={voice}
            tooltip={tooltip}
            height="h-[480px]"
            controls={<HistoryControls url />}
            table={{
                caption: "Every point",
                columns: ["Cluster", "Point", "x", "y", "z"],
                rows: CLUSTERS.flatMap((cluster, c) =>
                    Array.from({ length: PER_CLUSTER }, (_, i) => [
                        cluster.name,
                        i + 1,
                        formatNumber(POINTS[c]?.x[i] ?? 0),
                        formatNumber(POINTS[c]?.y[i] ?? 0),
                        formatNumber(POINTS[c]?.z[i] ?? 0),
                    ]),
                ),
            }}
            underlay={
                <ChartScene
                    layout={layout}
                    sceneStyle={sceneStyle}
                    painterRef={painterRef}
                />
            }
        >
            <SceneAxes titles={["x", "y", "z"]} />
            <Chart.Marks selected>{overlayMark}</Chart.Marks>
            <Chart.Marks hovered>{overlayMark}</Chart.Marks>
            <ExposeChart painter={painter} />
        </FamilyChart>
    );
}
