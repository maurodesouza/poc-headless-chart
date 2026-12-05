// A plain HTML table of monthly figures that knows nothing of the chart library: it takes any
// source with the model API's shape (`get` and `subscribe`) and a function from the source's
// state to its rows. Integration by shared shapes, not by import
// (Fragiola guidelines, architecture/integration.md).
import { useSyncExternalStore } from "react";

/** The shape the table needs from a model: no type from the chart library. */
export interface StateSource<S> {
    get(key: "chart-state"): S;
    subscribe(
        listener: (event: { readonly transient: boolean }) => void,
    ): () => void;
}

export interface MonthRow {
    readonly month: string;
    readonly days: number;
    readonly mean: string;
}

export function MonthTable<S>(props: {
    source: StateSource<S>;
    rowsOf: (state: S) => readonly MonthRow[];
}) {
    const state = useSyncExternalStore(
        (notify) => props.source.subscribe(notify),
        () => props.source.get("chart-state"),
    );
    const rows = props.rowsOf(state);
    return (
        <table data-testid="month-table" className="w-full text-sm">
            <caption className="text-start text-muted">
                Months in the brush
            </caption>
            <thead>
                <tr>
                    <th scope="col" className="text-start">
                        Month
                    </th>
                    <th scope="col" className="text-end">
                        Days
                    </th>
                    <th scope="col" className="text-end">
                        Mean
                    </th>
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.month}>
                        <td>{row.month}</td>
                        <td className="text-end tabular-nums">{row.days}</td>
                        <td className="text-end tabular-nums">{row.mean}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
