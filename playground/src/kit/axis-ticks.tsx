// Tick renderers the Q8 cartesian galleries share: a bottom axis (a tick mark and a label under
// it) and a left one (a label before it), with the app's formatting.
import { Chart, type Tick } from "@poc/chart-react";

export const bottomTick =
    (label: (value: number) => string) => (tick: Tick) => (
        <Chart.AxisTick tick={tick}>
            <line y2={5} className="stroke-line" />
            <text y={18} textAnchor="middle" className="fill-muted text-[11px]">
                {label(tick.value)}
            </text>
        </Chart.AxisTick>
    );

export const leftTick = (label: (value: number) => string) => (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <text
            x={-8}
            dy="0.32em"
            textAnchor="end"
            className="fill-muted text-[11px]"
        >
            {label(tick.value)}
        </text>
    </Chart.AxisTick>
);
