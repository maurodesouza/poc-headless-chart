// The adapter's wiring: the chart context, the series context, and fine-grained subscriptions.
// A part subscribes to the slice it shows (`useEngineValue`, `useModelValue`): the selector's
// result is compared with `Object.is`, so a hover moves re-render only the parts that read the
// hover, and a zoom only the parts that read the view.
import type {
    ChartData,
    ChartEngine,
    ChartModel,
    ChartState,
    EngineChange,
    SeriesView,
} from "@poc/chart";
import * as React from "react";

/** What every part of a chart reaches: the model, the engine, the data. */
export interface ChartContextValue {
    readonly model: ChartModel;
    readonly engine: ChartEngine;
    readonly data: ChartData;
}

export const ChartContext = React.createContext<ChartContextValue | null>(null);

/** The series a part inside `Chart.Series` draws. */
export const SeriesContext = React.createContext<SeriesView | null>(null);

/** The chart context; throws outside `Chart.Root` (a wiring mistake, not bad input). */
export function useChartContext(): ChartContextValue {
    const context = React.useContext(ChartContext);
    if (!context) {
        throw new Error("A chart part must be inside <Chart.Root>");
    }
    return context;
}

/** The series of the enclosing `Chart.Series` call, or the one given. */
export function useSeriesView(series?: SeriesView): SeriesView {
    const context = React.useContext(SeriesContext);
    const view = series ?? context;
    if (!view) {
        throw new Error(
            "A series part must be inside <Chart.Series> or get `series`",
        );
    }
    return view;
}

/** `getSnapshot` for `useSyncExternalStore`: the last value while `equal` holds. */
function useCachedRead<T>(
    read: () => T,
    equal: (a: T, b: T) => boolean,
): () => T {
    const readRef = React.useRef(read);
    readRef.current = read;
    const cache = React.useRef<{ value: T } | null>(null);
    return React.useCallback(() => {
        const next = readRef.current();
        if (cache.current && equal(cache.current.value, next))
            return cache.current.value;
        cache.current = { value: next };
        return next;
    }, [equal]);
}

/** A value read from the engine, re-read on the given changes only (kept while `equal`). */
export function useEngineValue<T>(
    changes: readonly EngineChange[],
    read: (engine: ChartEngine) => T,
    equal: (a: T, b: T) => boolean = Object.is,
): T {
    const { engine } = useChartContext();
    const key = changes.join();
    const subscribe = React.useCallback(
        (notify: () => void) =>
            engine.subscribe((change) => {
                if (key.includes(change)) notify();
            }),
        [engine, key],
    );
    const snapshot = useCachedRead(() => read(engine), equal);
    return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** A value read from the model's state, re-read on every commit (kept while `equal`). */
export function useModelValue<T>(
    read: (state: ChartState) => T,
    equal: (a: T, b: T) => boolean = Object.is,
): T {
    const { model } = useChartContext();
    const subscribe = React.useCallback(
        (notify: () => void) => model.subscribe(notify),
        [model],
    );
    const snapshot = useCachedRead(() => read(model.get("chart-state")), equal);
    return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}
