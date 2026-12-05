// The chart's side of the perf probe: for every chart frame, the core's share (the engine's
// `view-stats`: downsampling and paths) and the whole frame from the command to React's commit.
// The start is stamped by a model middleware, before the commit any part hears of; the end is
// this component's layout effect, placed last in the root, so after every other part's commit.
import { useChart, useChartView } from "@poc/chart-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { probe } from "./probe.ts";

export function FrameProbe() {
    const { engine, model } = useChart();
    const view = useChartView();
    const started = useRef<number | null>(null);

    useEffect(
        () =>
            model.use((context, next) => {
                if (!context.dryRun && started.current === null) {
                    started.current = performance.now();
                }
                return next();
            }),
        [model],
    );

    // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every new view
    useLayoutEffect(() => {
        if (view.width > 0) probe.firstRender();
        if (started.current === null) return;
        probe.frame({
            coreMs: engine.get("view-stats").computeMs,
            totalMs: performance.now() - started.current,
        });
        started.current = null;
    }, [view, engine]);

    return null;
}
