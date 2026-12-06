// Hands the chart around it to the e2e and perf harness (`window.__pocChart`), and marks the
// first render. Renders nothing.
import { useChart } from "@poc/chart-react";
import { useEffect } from "react";
import { type ProbedPainter, probe } from "./probe.ts";

export function ExposeChart(props: { painter?: () => ProbedPainter | null }) {
    const { engine, model } = useChart();
    const { painter } = props;
    useEffect(() => {
        probe.expose({
            engine,
            model,
            get painter() {
                return painter?.() ?? null;
            },
        });
        probe.firstRender();
    }, [engine, model, painter]);
    return null;
}
