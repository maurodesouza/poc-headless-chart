// The contract page for e2e (hidden): every part bare, no class, no children of the app's, so the
// test can check that each rendered element carries `data-chart-part` and nothing else of style.
// The second chart covers the parts the first does not draw: bars, points, the canvas, a layer
// under it and the selected points.
import {
    Chart,
    type ChartDocument,
    type SeriesDescriptor,
    type SeriesView,
    type Tick,
} from "@poc/chart-react";
import { ChartCanvas } from "@poc/chart-react/canvas";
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

const months = dataset.months();

const SMALL: ChartDocument = {
    version: 1,
    axes: [
        {
            id: "month",
            dimension: "x",
            scale: "band",
            categories: months.categories,
        },
        { id: "index", dimension: "x", scale: "linear" },
        { id: "value", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "product-1", kind: "bar", xAxisId: "month", yAxisId: "value" },
        { id: "product-2", kind: "line", xAxisId: "index", yAxisId: "value" },
        {
            id: "product-3",
            kind: "scatter",
            xAxisId: "index",
            yAxisId: "value",
        },
    ],
};

const drawSmall = (series: SeriesView) =>
    series.kind === "bar" ? (
        <Chart.Bars />
    ) : (
        <>
            <Chart.Line />
            <Chart.Points />
        </>
    );

// the app's text is what a live region and a data table hold: here, none
const silent = () => "";
const noCells = () => null;

export default function ContractBare() {
    return (
        <>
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
            <div data-testid="contract-small" className="h-[240px] w-[600px]">
                <Chart.Root
                    document={SMALL}
                    data={months.data}
                    zoomAxisId="index"
                    insets={{ start: 40, bottom: 20 }}
                    className="h-[240px]"
                >
                    <Chart.Layer>
                        <Chart.Gridlines axisId="value" />
                    </Chart.Layer>
                    <ChartCanvas kind="scatter" />
                    <Chart.Plot>
                        <Chart.Series kind={["bar", "line"]}>
                            {drawSmall}
                        </Chart.Series>
                        <Chart.SelectedPoints />
                        <Chart.Crosshair />
                        <Chart.FocusIndicator />
                    </Chart.Plot>
                    <Chart.LiveRegion format={silent} />
                    <Chart.DataTable seriesId="product-2" rowHeight={20}>
                        {noCells}
                    </Chart.DataTable>
                </Chart.Root>
            </div>
        </>
    );
}
