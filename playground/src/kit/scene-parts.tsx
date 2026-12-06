// The 3D scenarios' shared parts, as app code: the camera's sentence, the cube's edges and its
// axes' tick labels (the library draws no text: the labels are the app's, placed at the guides'
// projected anchors), and the overlay ring of the hovered and selected points.
import { Chart, type Guide, type Mark } from "@poc/chart-react";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const DEGREES = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

// `+ 0` turns -0 into 0: no "-0" label
export const formatNumber = (value: number) => NUMBER.format(value + 0);

/** The camera's announcement, in the app's words. */
export const cameraSentence = (yaw: number, pitch: number, distance: number) =>
    `Turned to ${DEGREES.format((yaw * 180) / Math.PI)}°, ${pitch >= 0 ? "looking down" : "looking up"} ${DEGREES.format((Math.abs(pitch) * 180) / Math.PI)}°, distance ${NUMBER.format(distance)}.`;

const edge = (guide: Guide) => (
    <Chart.Guide guide={guide} className="fill-none stroke-line" />
);

function TickLabels(props: { kind: string; title: string }) {
    return (
        <Chart.Guides kind={props.kind}>
            {(guide: Guide) => (
                <text
                    x={guide.x}
                    y={guide.y + 14}
                    textAnchor="middle"
                    className="fill-muted text-[10px]"
                >
                    {guide.index === 0 ? `${props.title} ` : ""}
                    {formatNumber(guide.value)}
                </text>
            )}
        </Chart.Guides>
    );
}

/** The cube and its axes: edges, then labels (decoration: the table and the records carry them). */
export function SceneAxes(props: {
    titles: readonly [string, string, string];
}) {
    return (
        <>
            <Chart.Guides kind="box">{edge}</Chart.Guides>
            <g aria-hidden>
                <TickLabels kind="tick-x" title={props.titles[0]} />
                <TickLabels kind="tick-y" title={props.titles[1]} />
                <TickLabels kind="tick-z" title={props.titles[2]} />
            </g>
        </>
    );
}

export const overlayMark = (mark: Mark) => (
    <Chart.Mark mark={mark} className="fill-none stroke-contrast stroke-2" />
);
