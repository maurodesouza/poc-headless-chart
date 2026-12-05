// Q7: the scatter chart at 1 M clustered points (the same chart as `scatter-300k`), against
// ECharts and uPlot on the same data (docs/plan.md, Q7).
import { dataset } from "../../kit/dataset/dataset.ts";
import { ScatterChart } from "../scatter-300k/scatter-chart.tsx";

export default function Scatter1m() {
    return <ScatterChart points={dataset.scatter1mPoints} />;
}
