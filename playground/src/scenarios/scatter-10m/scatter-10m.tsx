// Q7: 10 M clustered points drawn with the WebGL painter, against ECharts GL and ECharts' canvas
// on the same data (docs/plan.md, Q7).
import { ScatterChart } from "../scatter-300k/scatter-chart.tsx";

export default function Scatter10m() {
    return <ScatterChart points={10_000_000} renderer="webgl" />;
}
