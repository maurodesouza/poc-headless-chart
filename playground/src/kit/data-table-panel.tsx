// The data table alternative: a toggle, a series picker, and `Chart.DataTable` with the app's
// column names and formatted values. Only the rows in view are rendered, whatever the size.
import { Chart, type ChartData, type ChartDataRow } from "@poc/chart-react";
import { useId, useState } from "react";

export function DataTablePanel(props: {
    /** the store, when the panel sits beside the chart rather than inside its root */
    data?: ChartData;
    seriesIds: readonly string[];
    seriesName: (seriesId: string) => string;
    xLabel: string;
    yLabel: string;
    x: (value: number) => string;
    y: (value: number) => string;
}) {
    const [open, setOpen] = useState(false);
    const [seriesId, setSeriesId] = useState(props.seriesIds[0] ?? "");
    const pickerId = useId();
    const captionId = useId();
    const cells = (row: ChartDataRow) => (
        <>
            <td className="px-2 tabular-nums">{props.x(row.x)}</td>
            <td className="px-2 text-end tabular-nums">{props.y(row.y)}</td>
        </>
    );
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 text-sm">
                <button
                    type="button"
                    data-testid="toggle-table"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className="rounded border border-line px-2 py-1 hover:bg-soft"
                >
                    {open ? "Hide data table" : "Show data table"}
                </button>
                {open ? (
                    <label htmlFor={pickerId} className="flex gap-2">
                        Series
                        <select
                            id={pickerId}
                            value={seriesId}
                            onChange={(event) =>
                                setSeriesId(event.target.value)
                            }
                            className="rounded border border-line bg-base"
                        >
                            {props.seriesIds.map((id) => (
                                <option key={id} value={id}>
                                    {props.seriesName(id)}
                                </option>
                            ))}
                        </select>
                    </label>
                ) : null}
            </div>
            {open ? (
                <>
                    <p id={captionId} className="sr-only">
                        {props.seriesName(seriesId)}, every point
                    </p>
                    <Chart.DataTable
                        key={seriesId}
                        seriesId={seriesId}
                        data={props.data}
                        rowHeight={24}
                        data-testid="data-table"
                        aria-labelledby={captionId}
                        role="region"
                        tabIndex={0}
                        className="h-60 rounded-lg border border-line text-sm [&_table]:w-full [&_th]:sticky [&_th]:top-0 [&_th]:bg-base [&_th]:px-2 [&_th]:text-start"
                        header={
                            <>
                                <th scope="col">{props.xLabel}</th>
                                <th scope="col" className="text-end">
                                    {props.yLabel}
                                </th>
                            </>
                        }
                    >
                        {cells}
                    </Chart.DataTable>
                </>
            ) : null}
        </div>
    );
}
