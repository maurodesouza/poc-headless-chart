// Q8, the geographic family: a world choropleth of GDP per person on a log colour scale, from
// Natural Earth's countries (the app's GeoJSON; the library ships none). The projection is the
// app's choice (Equal Earth, Mercator, plate carrée). The wheel and a drag zoom and pan both axes
// of the projection's plane through viewport commands, so undo and the URL keep the view; the
// arrows go to the nearest country in a compass direction, PageDown and PageUp follow the names.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type Guide,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import { createGeoLayout, type ProjectionKind } from "@poc/chart-react/geo";
import { useMemo, useState } from "react";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { HistoryControls } from "../../kit/history-controls.tsx";
import {
    BY_NAME,
    COUNTRIES,
    COUNTRY_TABLE,
    DOLLARS,
    FEATURES,
    regionData,
    SEQ_FILLS,
    stepOf,
} from "../../kit/world.ts";

const PROJECTIONS: readonly { id: ProjectionKind; name: string }[] = [
    { id: "equal-earth", name: "Equal Earth" },
    { id: "mercator", name: "Mercator" },
    { id: "equirectangular", name: "Plate carrée" },
];

const nameOf = (index: number) => COUNTRIES[index]?.properties.name ?? "";
const valueText = (value: number) =>
    Number.isFinite(value) ? DOLLARS.format(value) : "no data";

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${nameOf(announcement.index)}, ${valueText(announcement.y)} per person. ${announcement.position} of ${announcement.count} by name${announcement.selected ? ", selected" : ""}.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.added ? `${nameOf(announcement.added.index)} selected` : "Selected"}, ${announcement.size} in all.`;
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
        <span className="font-medium">{nameOf(target.index)}</span>{" "}
        {valueText(target.y)}
    </>
);

const countryMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className={`${Number.isFinite(mark.value) ? SEQ_FILLS[stepOf(mark.tone)] : "fill-soft"} stroke-base [stroke-width:0.5] data-hovered:stroke-contrast data-hovered:stroke-2 data-selected:stroke-accent data-selected:stroke-2`}
    />
);
const sphere = (guide: Guide) => (
    <Chart.Guide guide={guide} className="fill-soft stroke-line" />
);
const graticule = (guide: Guide) => (
    <Chart.Guide
        guide={guide}
        className="fill-none stroke-line [stroke-width:0.5]"
    />
);

export default function WorldChoropleth() {
    const [projection, setProjection] = useState<ProjectionKind>("equal-earth");
    const layout = useMemo(
        () =>
            createGeoLayout({
                features: FEATURES,
                projection,
                order: BY_NAME,
                curve: "log",
            }),
        [projection],
    );
    const data = useMemo(regionData, []);
    return (
        <div className="grid gap-4">
            <label className="flex items-center gap-2 text-sm">
                Projection
                <select
                    data-testid="projection"
                    value={projection}
                    onChange={(event) =>
                        setProjection(event.target.value as ProjectionKind)
                    }
                    className="rounded border border-line bg-base px-2 py-1"
                >
                    {PROJECTIONS.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                            {entry.name}
                        </option>
                    ))}
                </select>
            </label>
            <FamilyChart
                key={projection}
                id="choropleth"
                title="GDP per person, 177 countries"
                summary="Each country coloured by its GDP per person on a log scale, darker is richer. Natural Earth 1:110m countries."
                label="World map of GDP per person"
                roledescription="choropleth map"
                document={{
                    version: 1,
                    axes: [
                        { id: "x", dimension: "x", scale: "linear" },
                        { id: "y", dimension: "y", scale: "linear" },
                    ],
                    series: [{ id: "countries", kind: "region" }],
                }}
                data={data}
                layout={layout}
                format={voice}
                tooltip={tooltip}
                height="h-[480px]"
                controls={<HistoryControls url />}
                table={COUNTRY_TABLE}
            >
                <Chart.Guides kind="sphere">{sphere}</Chart.Guides>
                <Chart.Guides kind="graticule">{graticule}</Chart.Guides>
                <Chart.Marks>{countryMark}</Chart.Marks>
                <ExposeChart />
            </FamilyChart>
        </div>
    );
}
