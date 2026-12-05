import {
    type ChartContextValue,
    type ChartDocument,
    type ChartHost,
    createChartData,
    useChart,
} from "../../src/index.ts";

/** A host with a fixed 1000 × 400 size, and frames and timers that never run on their own. */
export function fakeHost(): ChartHost {
    let id = 0;
    return {
        requestFrame: () => ++id,
        cancelFrame: () => {},
        setTimer: () => ++id,
        clearTimer: () => {},
        now: () => 0,
        observeSize: (_element, callback) => {
            callback({ width: 1000, height: 400 });
            return () => {};
        },
    };
}

export const LINES: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "time" },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "a", kind: "line", xAxisId: "x", yAxisId: "y" },
        { id: "b", kind: "line", xAxisId: "x", yAxisId: "y" },
    ],
};

export const BARS: ChartDocument = {
    version: 1,
    axes: [
        {
            id: "x",
            dimension: "x",
            scale: "band",
            categories: ["jan", "feb", "mar"],
        },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "p", kind: "bar", xAxisId: "x", yAxisId: "y" },
        { id: "q", kind: "bar", xAxisId: "x", yAxisId: "y" },
    ],
};

/** Data for LINES (1 000 points, x in seconds as ms) and BARS. */
export function createData() {
    const data = createChartData();
    const x = new Float64Array(1000).map((_, i) => i * 1000);
    data.set("a", {
        x,
        y: new Float64Array(1000).map((_, i) => Math.sin(i / 20) * 10),
    });
    data.set("b", { x, y: new Float64Array(1000).map((_, i) => i / 100) });
    const categories = new Float64Array([0, 1, 2]);
    data.set("p", { x: categories, y: new Float64Array([3, 5, 2]) });
    data.set("q", { x: categories, y: new Float64Array([1, 4, 6]) });
    return data;
}

/** Hands the chart's context to the test. */
export function Capture(props: {
    into: { current: ChartContextValue | null };
}) {
    props.into.current = useChart();
    return null;
}
