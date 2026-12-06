// Q8, points on a map at volume: 100 000 places (`?points=`) over Natural Earth's land, sized by
// their weight, painted on a canvas (`ChartMarksCanvas`) under the SVG land, hover, selection and
// focus. The map zooms and pans through viewport commands; the layout keeps each point's plane
// position until its data changes, so a zoom only scales and culls. The land is drawn in an SVG
// under the canvas; the hovered, selected and focused places in the plot's SVG over it.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type Guide,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import {
    ChartMarksCanvas,
    type MarkStyle,
    type MarksPainter,
} from "@poc/chart-react/canvas";
import { createGeoLayout } from "@poc/chart-react/geo";
import { geoPoints } from "@poc/datasets";
import { useCallback, useMemo, useRef } from "react";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { usePalette } from "../../kit/use-palette.ts";
import { FEATURES } from "../../kit/world.ts";

const COUNT = Number(
    new URLSearchParams(location.search).get("points") ?? 100_000,
);
const POINTS = geoPoints({ count: COUNT, seed: 21 });
const COORD = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const VALUE = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function pointsData(): ChartData {
    const data = createChartData();
    data.set(
        "places",
        {
            x: POINTS.x,
            y: POINTS.y,
            fields: { size: POINTS.size, value: POINTS.value },
        },
        { sorted: false },
    );
    return data;
}

const place = (longitude: number, latitude: number) =>
    `${COORD.format(Math.abs(latitude))}° ${latitude >= 0 ? "N" : "S"}, ${COORD.format(Math.abs(longitude))}° ${longitude >= 0 ? "E" : "W"}`;

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `Place ${announcement.index + 1} at ${place(announcement.x, announcement.y)}, score ${VALUE.format(POINTS.value[announcement.index] ?? 0)}.${announcement.selected ? " Selected." : ""}`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "viewport":
            return announcement.domain ? "Zoomed." : "Whole world shown.";
        case "clear":
            return "Left the map.";
        default:
            return "";
    }
};

const tooltip = (target: HoverTarget) => (
    <>
        <span className="font-medium">Place {target.index + 1}</span>{" "}
        {place(target.x, target.y)}
    </>
);

const land = (guide: Guide) => (
    <Chart.Guide
        guide={guide}
        className="fill-soft stroke-line [stroke-width:0.5]"
    />
);
const overlayMark = (mark: Mark) => (
    <Chart.Mark mark={mark} className="fill-none stroke-contrast stroke-2" />
);

export default function MapPoints100k() {
    const layout = useMemo(
        () =>
            createGeoLayout({
                features: FEATURES,
                projection: "equal-earth",
                maxRadius: 6,
                graticule: 0,
            }),
        [],
    );
    const data = useMemo(pointsData, []);
    const palette = usePalette();
    const painterRef = useRef<MarksPainter | null>(null);
    const painter = useCallback(() => {
        const current = painterRef.current;
        return current
            ? { get: () => current.stats(), run: () => current.repaint() }
            : null;
    }, []);
    const markStyle = useMemo(() => {
        const look: MarkStyle = {
            fill: palette.series[0] ?? palette.contrast,
            opacity: 0.55,
        };
        return (): MarkStyle | null => look;
    }, [palette]);
    return (
        <FamilyChart
            id="map-points"
            title={`${COUNT.toLocaleString("en")} places on a map`}
            summary={`${COUNT.toLocaleString("en")} places clustered where people live, sized by weight. Zoom with the wheel or + and -, drag to pan.`}
            label="Map of places"
            roledescription="point map"
            document={{
                version: 1,
                axes: [
                    { id: "x", dimension: "x", scale: "linear" },
                    { id: "y", dimension: "y", scale: "linear" },
                ],
                series: [{ id: "places", kind: "geo-point" }],
            }}
            data={data}
            layout={layout}
            format={voice}
            tooltip={tooltip}
            height="h-[480px]"
            table={{
                caption: "The first 200 places",
                columns: ["Place", "Latitude", "Longitude", "Score"],
                rows: Array.from({ length: Math.min(200, COUNT) }, (_, i) => [
                    i + 1,
                    COORD.format(POINTS.y[i] as number),
                    COORD.format(POINTS.x[i] as number),
                    VALUE.format(POINTS.value[i] as number),
                ]),
            }}
            underlay={
                <>
                    {/* the land under the points' canvas: its own SVG, decoration only */}
                    <svg
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 size-full"
                    >
                        <Chart.Guides kind="land">{land}</Chart.Guides>
                    </svg>
                    <ChartMarksCanvas
                        markStyle={markStyle}
                        painterRef={painterRef}
                    />
                </>
            }
        >
            <Chart.Marks selected>{overlayMark}</Chart.Marks>
            <Chart.Marks hovered>{overlayMark}</Chart.Marks>
            <ExposeChart painter={painter} />
        </FamilyChart>
    );
}
