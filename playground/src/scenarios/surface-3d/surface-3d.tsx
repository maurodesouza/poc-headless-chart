// Q8, the 3D family: a surface (a grid of heights) drawn by WebGL as lit triangles on the theme's
// sequential ramp, under the orbit camera. Its vertices are the layout's marks: the arrows walk
// a row, Up and Down change row, and each vertex is announced with its row, column and height.
// The data table is the grid itself.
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
import { surfaceAt, surfaceGrid } from "@poc/datasets";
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

const SIDE = Number(new URLSearchParams(location.search).get("side") ?? 24);
const AT = (i: number) => surfaceAt(SIDE, i);
const GRID = surfaceGrid(SIDE);

function surfaceData(): ChartData {
    const data = createChartData();
    data.set(
        "terrain",
        { x: GRID.x, y: GRID.y, fields: { z: GRID.z } },
        { sorted: false },
    );
    return data;
}

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `Row ${(announcement.fields?.row ?? 0) + 1}, column ${(announcement.fields?.column ?? 0) + 1}: height ${formatNumber(announcement.y)} at x ${formatNumber(announcement.x)}, z ${formatNumber(announcement.fields?.z ?? Number.NaN)}${announcement.selected ? ", selected" : ""}.`;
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
        <span className="font-medium">Height {formatNumber(target.y)}</span> at
        x {formatNumber(target.x)}, z {formatNumber(GRID.z[target.index] ?? 0)}
    </>
);

export default function Surface3d() {
    const layout = useMemo(() => createSceneLayout(), []);
    const data = useMemo(surfaceData, []);
    const palette = usePalette();
    const sceneStyle = useMemo(
        () => ({
            color: () => palette.contrast,
            tones: palette.sequential,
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
            id="surface-3d"
            title="3D surface"
            summary={`A ${SIDE} by ${SIDE} grid of heights, a hill beside waves, coloured by height. Turn it with a drag or Shift and an arrow.`}
            label="3D surface of heights"
            roledescription="3D surface"
            document={{
                version: 1,
                axes: [],
                series: [{ id: "terrain", kind: "surface" }],
            }}
            data={data}
            layout={layout}
            format={voice}
            tooltip={tooltip}
            height="h-[480px]"
            controls={<HistoryControls url />}
            table={{
                caption: "Heights by row (z) and column (x)",
                columns: [
                    "z \\ x",
                    ...Array.from({ length: SIDE }, (_, c) =>
                        formatNumber(AT(c)),
                    ),
                ],
                rows: Array.from({ length: SIDE }, (_, row) => [
                    formatNumber(AT(row)),
                    ...Array.from({ length: SIDE }, (_, c) =>
                        formatNumber(GRID.y[row * SIDE + c] ?? 0),
                    ),
                ]),
            }}
            underlay={
                <ChartScene
                    layout={layout}
                    sceneStyle={sceneStyle}
                    painterRef={painterRef}
                />
            }
        >
            <SceneAxes titles={["x", "height", "z"]} />
            <Chart.Marks selected>{overlayMark}</Chart.Marks>
            <Chart.Marks hovered>{overlayMark}</Chart.Marks>
            <ExposeChart painter={painter} />
        </FamilyChart>
    );
}
