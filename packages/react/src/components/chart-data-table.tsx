import type { ChartData } from "@poc/chart";
import * as React from "react";
import { ChartContext } from "../hooks/internal.ts";
import {
    dataAttributes,
    type HtmlPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A row of the data table: one point of the series. */
export interface ChartDataRow {
    readonly seriesId: string;
    readonly index: number;
    readonly x: number;
    readonly y: number;
}

/** The data table's state: the rows there are and the ones rendered now. */
export interface ChartDataTableState {
    readonly seriesId: string;
    readonly rowCount: number;
    /** the first and one-past-last rendered rows */
    readonly start: number;
    readonly end: number;
}

export type ChartDataTableProps = HtmlPartProps<
    ChartDataTableState,
    HTMLDivElement
> & {
    /** the series whose points are the rows */
    seriesId: string;
    /** the data store, for a table outside `Chart.Root` (inside, the chart's) */
    data?: ChartData;
    /** every row's height in pixels: the rows are virtualised, so it is fixed */
    rowHeight: number;
    /** rows rendered past each edge of the scrolled view (8) */
    overscan?: number;
    /** the header row's cells (`th`): the app's column names */
    header?: React.ReactNode;
    /** a row's cells (`td`): the app's formatted values */
    children: (row: ChartDataRow) => React.ReactNode;
};

const DEFAULT_OVERSCAN = 8;

/**
 * `Chart.DataTable`: the series as a `table` in a scrolling `div`, the accessible alternative to
 * the marks. Only the rows in view are rendered, a million points or ten: `aria-rowcount` and
 * `aria-rowindex` give the real size and places, and spacer rows keep the scroll height. Its
 * height (`className`), caption and cells are the app's. Inside `Chart.Root` it reads the chart's
 * data; beside it, the same store through `data`.
 */
export function ChartDataTable(props: ChartDataTableProps): React.ReactElement {
    const {
        seriesId,
        data: givenData,
        rowHeight,
        overscan = DEFAULT_OVERSCAN,
        header,
        children,
        ...rest
    } = props;
    const context = React.useContext(ChartContext);
    const data = givenData ?? context?.data;
    if (!data) {
        throw new Error(
            "Chart.DataTable must be inside <Chart.Root> or get `data`",
        );
    }
    const subscribe = React.useCallback(
        (notify: () => void) =>
            data.subscribe((changed) => {
                if (changed === seriesId) notify();
            }),
        [data, seriesId],
    );
    const revision = () => data.revision(seriesId);
    React.useSyncExternalStore(subscribe, revision, revision);
    const stored = data.get(seriesId);
    const rowCount = stored?.length ?? 0;

    const [scroll, setScroll] = React.useState({ top: 0, height: 0 });
    const observe = React.useCallback((element: HTMLDivElement | null) => {
        if (!element) return;
        const measure = () =>
            setScroll({
                top: element.scrollTop,
                height: element.clientHeight,
            });
        measure();
        element.addEventListener("scroll", measure, { passive: true });
        const view = element.ownerDocument.defaultView;
        const resize = view?.ResizeObserver
            ? new view.ResizeObserver(measure)
            : undefined;
        resize?.observe(element);
        return () => {
            element.removeEventListener("scroll", measure);
            resize?.disconnect();
        };
    }, []);

    const first = Math.floor(scroll.top / rowHeight);
    const shown = Math.ceil(scroll.height / rowHeight) + 1;
    const start = Math.max(0, Math.min(rowCount, first - overscan));
    const end = Math.max(start, Math.min(rowCount, first + shown + overscan));
    const headerRows = header ? 1 : 0;

    const rows: React.ReactNode[] = [];
    if (stored) {
        for (let index = start; index < end; index++) {
            rows.push(
                <tr
                    key={index}
                    data-chart-part="data-table-row"
                    data-index={index}
                    aria-rowindex={index + 1 + headerRows}
                    style={{ height: rowHeight }}
                >
                    {children({
                        seriesId,
                        index,
                        x: stored.x[index] as number,
                        y: stored.y[index] as number,
                    })}
                </tr>,
            );
        }
    }

    return useRenderElement("div", rest, {
        state: { seriesId, rowCount, start, end },
        ref: observe,
        props: {
            ...dataAttributes({
                "chart-part": "data-table",
                "series-id": seriesId,
            }),
            children: (
                <table
                    data-chart-part="data-table-table"
                    aria-rowcount={rowCount + headerRows}
                >
                    {header ? (
                        <thead data-chart-part="data-table-head">
                            <tr
                                data-chart-part="data-table-header-row"
                                aria-rowindex={1}
                            >
                                {header}
                            </tr>
                        </thead>
                    ) : null}
                    <tbody data-chart-part="data-table-body">
                        <tr
                            aria-hidden
                            data-chart-part="data-table-spacer"
                            style={{ height: start * rowHeight }}
                        />
                        {rows}
                        <tr
                            aria-hidden
                            data-chart-part="data-table-spacer"
                            style={{ height: (rowCount - end) * rowHeight }}
                        />
                    </tbody>
                </table>
            ),
        },
        style: { overflow: "auto" },
    });
}
