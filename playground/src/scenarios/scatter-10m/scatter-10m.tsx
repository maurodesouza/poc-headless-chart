// Q7: 10 M clustered points, against ECharts GL and ECharts' canvas on the same data (docs/plan.md,
// Q7). Drawn with the WebGL painter on a hardware GPU (values uploaded once, zoom and pan as
// uniforms) and with the canvas' progressive path otherwise (`kit/gpu`, decision 66);
// `?renderer=` chooses.
import { ScatterChart } from "../scatter-300k/scatter-chart.tsx";

export default function Scatter10m() {
    return <ScatterChart points={10_000_000} />;
}
