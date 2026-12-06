// Q7: 5 M clustered points drawn with the WebGL painter (values uploaded once, zoom and pan as
// uniforms), against ECharts GL and ECharts' canvas on the same data (docs/plan.md, Q7).
import { ScatterChart } from "../scatter-300k/scatter-chart.tsx";

export default function Scatter5m() {
    return <ScatterChart points={5_000_000} renderer="webgl" />;
}
