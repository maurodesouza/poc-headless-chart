// The chart's side of the perf probe: for every chart frame, the core's share (the engine's
// `view-stats`: downsampling and paths), the canvas paint (the painter's `paint-stats`, when the
// chart has a canvas) and the whole frame from the command to React's commit.
// The start is stamped by a model middleware, before the commit any part hears of; the end is
// this component's layout effect, placed last in the root, so after every other part's commit.
import { useChart, useChartView } from "@poc/chart-react";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { type ProbedPainter, probe } from "./probe.ts";

export function FrameProbe(props: {
    /** a canvas, WebGL or worker chart's painter: its paint time is split out of the frame */
    painter?: RefObject<ProbedPainter | null>;
}) {
    const { engine, model } = useChart();
    const view = useChartView();
    const started = useRef<number | null>(null);
    const paints = useRef(0);
    const { painter } = props;

    useEffect(() => {
        probe.expose({
            engine,
            model,
            get painter() {
                return painter?.current ?? null;
            },
        });
    }, [engine, model, painter]);

    // the load marks: on every frame until the chart is drawn and its hit test ready
    useEffect(() => {
        let frame = requestAnimationFrame(function tick() {
            const stats = painter?.current?.get("paint-stats");
            const done = probe.load({
                points: stats?.points ?? stats?.rasterPoints ?? 0,
                pending: stats?.pending ?? false,
                hitReady: engine.is("hit-ready"),
            });
            if (!done) frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [engine, painter]);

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
        const stats = painter?.current?.get("paint-stats");
        // a paint counts for this frame only when one happened since the last sample
        const painted = stats !== undefined && stats.paints !== paints.current;
        if (stats) paints.current = stats.paints;
        probe.frame({
            coreMs: engine.get("view-stats").computeMs,
            ...(painted ? { paintMs: stats.paintMs } : {}),
            totalMs: performance.now() - started.current,
        });
        started.current = null;
    }, [view, engine]);

    return null;
}
