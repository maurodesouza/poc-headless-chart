// Q8, the geographic family on a globe: the orthographic projection clips each country to the
// near hemisphere; the orbit camera is model state (`camera.*`): a drag turns the globe in
// transient steps and commits once, the wheel and + / - zoom, 0 goes home, and undo and the URL
// keep the camera through the app kit. The keyboard focus brings a country on the far side round.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type Guide,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import { createGeoLayout } from "@poc/chart-react/geo";
import { useMemo } from "react";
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

const DEGREES = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const nameOf = (index: number) => COUNTRIES[index]?.properties.name ?? "";
const valueText = (value: number) =>
    Number.isFinite(value) ? DOLLARS.format(value) : "no data";
const degrees = (radians: number) => DEGREES.format((radians * 180) / Math.PI);

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${nameOf(announcement.index)}, ${valueText(announcement.y)} per person. ${announcement.position} of ${announcement.count} by name${announcement.selected ? ", selected" : ""}.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "camera":
            return `Centred on longitude ${degrees(announcement.yaw)}°, latitude ${degrees(announcement.pitch)}°, zoom ${DEGREES.format(1 / announcement.distance)}×.`;
        case "clear":
            return "Left the globe.";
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

export default function Globe() {
    const layout = useMemo(
        () =>
            createGeoLayout({
                features: FEATURES,
                projection: "orthographic",
                rotate: [10, 30],
                order: BY_NAME,
                curve: "log",
            }),
        [],
    );
    const data = useMemo(regionData, []);
    return (
        <FamilyChart
            id="globe"
            title="GDP per person on a globe"
            summary="The same countries on a globe you can turn: drag, or Shift and an arrow. The far side is hidden; the data table lists every country."
            label="Globe of GDP per person"
            roledescription="globe"
            document={{
                version: 1,
                axes: [],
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
    );
}
