// The contract page for e2e (hidden): every part bare, no class, no children of the app's, so the
// test can check that each rendered element carries `data-chart-part` and nothing else of style.
import {
    Chart,
    type ChartDocument,
    type SeriesDescriptor,
    type SeriesView,
    type Tick,
} from "@poc/chart-react";
import { dataset } from "../../kit/dataset/dataset.ts";

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time" },
        { id: "value", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "walk-1", kind: "line", xAxisId: "time", yAxisId: "value" },
        { id: "walk-2", kind: "area", xAxisId: "time", yAxisId: "value" },
    ],
};

const draw = (series: SeriesView) =>
    series.kind === "area" ? <Chart.Area /> : <Chart.Line />;
const tick = (value: Tick) => <Chart.AxisTick tick={value} />;
const item = (series: SeriesDescriptor) => (
    <Chart.LegendItem seriesId={series.id} />
);

export default function ContractBare() {
    return (
        <div data-testid="contract" className="h-[300px] w-[800px]">
            <Chart.Root
                document={DOCUMENT}
                data={dataset.walks()}
                insets={{ start: 40, bottom: 20 }}
                className="h-[300px]"
            >
                <Chart.Plot>
                    <Chart.Gridlines axisId="value" />
                    <Chart.Series>{draw}</Chart.Series>
                    <Chart.Brush />
                    <Chart.Axis axisId="time">
                        <Chart.AxisLine />
                    </Chart.Axis>
                    <Chart.Axis axisId="value">{tick}</Chart.Axis>
                    <Chart.Crosshair />
                </Chart.Plot>
                <Chart.Tooltip>{() => null}</Chart.Tooltip>
                <Chart.Legend>{item}</Chart.Legend>
            </Chart.Root>
        </div>
    );
}
