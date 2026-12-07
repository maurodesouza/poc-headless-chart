// The frame every Q8 gallery chart shares: a summary, the chart box with its plot (the one tab
// stop, named and described by the app), the live region with the app's sentences, the keymap
// help from the engine's own keymap, and a data table. The marks inside are the scenario's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartData,
    type ChartDocument,
    type ChartLayout,
    type HoverTarget,
} from "@poc/chart-react";
import { type ReactNode, useId } from "react";
import { FrameProbe } from "./frame-probe.tsx";
import { KeymapHelp } from "./keymap-help.tsx";

/** A table of the chart's data, written by the app (the library writes no text). */
export interface FamilyTable {
    readonly caption: string;
    readonly columns: readonly string[];
    readonly rows: readonly (readonly (string | number)[])[];
}

export function FamilyChart(props: {
    /** the test id of the card (`chart-<id>`) */
    id: string;
    title: string;
    summary: string;
    /** the plot's accessible name and role description */
    label: string;
    roledescription: string;
    document: ChartDocument;
    data: ChartData;
    layout?: ChartLayout;
    format: AnnounceFormatter;
    tooltip?: (target: HoverTarget) => ReactNode;
    table: FamilyTable;
    insets?: { top?: number; bottom?: number; start?: number; end?: number };
    /** the box's height class (default `h-[300px]`) */
    height?: string;
    /** HTML over the plot: a donut's centre, labels */
    overlay?: ReactNode;
    /** under the plot: a canvas the marks are painted on */
    underlay?: ReactNode;
    /** controls under the chart (buttons that run commands) */
    controls?: ReactNode;
    zoomAxisId?: string;
    /** the chart the perf harness measures on its page: the frame probe (one per page) */
    probe?: boolean;
    children: ReactNode;
}) {
    const summaryId = useId();
    const tableId = useId();
    return (
        <section
            data-testid={`chart-${props.id}`}
            aria-labelledby={`${summaryId}-title`}
            className="flex min-w-0 flex-col gap-2 rounded-lg border border-line p-3"
        >
            <h2 id={`${summaryId}-title`} className="text-sm font-semibold">
                {props.title}
            </h2>
            <p id={summaryId} className="text-xs text-muted">
                {props.summary}
            </p>
            <Chart.Root
                document={props.document}
                data={props.data}
                {...(props.layout ? { layout: props.layout } : {})}
                {...(props.zoomAxisId ? { zoomAxisId: props.zoomAxisId } : {})}
                insets={{
                    top: 0,
                    bottom: 0,
                    start: 0,
                    end: 0,
                    ...props.insets,
                }}
                className="flex flex-col gap-2"
            >
                <div
                    data-testid="chart"
                    className={`relative ${props.height ?? "h-[300px]"} w-full select-none rounded-md bg-base`}
                >
                    {props.underlay}
                    <Chart.Plot
                        aria-label={props.label}
                        aria-roledescription={props.roledescription}
                        aria-describedby={summaryId}
                        className="rounded-md outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring"
                    >
                        {props.children}
                        <Chart.FocusIndicator
                            r={7}
                            data-testid="focus-indicator"
                            className="fill-none stroke-contrast stroke-2"
                        />
                    </Chart.Plot>
                    {props.overlay}
                    {props.tooltip ? (
                        <Chart.Tooltip className="translate-x-3 -translate-y-full rounded-md border border-line bg-base px-2 py-1 text-xs shadow-md">
                            {props.tooltip}
                        </Chart.Tooltip>
                    ) : null}
                    <Chart.LiveRegion
                        data-testid="live-region"
                        className="sr-only"
                        format={props.format}
                    />
                </div>
                {props.controls}
                <KeymapHelp />
                <details className="text-xs" data-testid="data-table">
                    <summary className="cursor-pointer text-muted">
                        Data table
                    </summary>
                    {/* a long table scrolls: its box is a named, focusable region (keyboard scrolling) */}
                    <section
                        aria-label={props.table.caption}
                        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
                        tabIndex={0}
                        className="max-h-48 overflow-auto"
                    >
                        <table
                            aria-describedby={tableId}
                            className="w-full tabular-nums [&_td]:px-2 [&_th]:px-2 [&_th]:text-start"
                        >
                            <caption id={tableId} className="sr-only">
                                {props.table.caption}
                            </caption>
                            <thead>
                                <tr>
                                    {props.table.columns.map((column) => (
                                        <th key={column} scope="col">
                                            {column}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {props.table.rows.map((row) => (
                                    <tr key={row.join("\u0000")}>
                                        {row.map((cell, index) => (
                                            <td
                                                // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                                                key={index}
                                            >
                                                {cell}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                </details>
                {props.probe ? <FrameProbe /> : null}
            </Chart.Root>
        </section>
    );
}

/** Fill classes for the six series colours, by index (Tailwind needs the full names). */
export const FILLS = [
    "fill-series-1",
    "fill-series-2",
    "fill-series-3",
    "fill-series-4",
    "fill-series-5",
    "fill-series-6",
] as const;

export const STROKES = [
    "stroke-series-1",
    "stroke-series-2",
    "stroke-series-3",
    "stroke-series-4",
    "stroke-series-5",
    "stroke-series-6",
] as const;

export const fillOf = (index: number) => FILLS[index % FILLS.length] as string;
export const strokeOf = (index: number) =>
    STROKES[index % STROKES.length] as string;
