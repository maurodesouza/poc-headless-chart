// Q2: 300 k clustered points on a canvas (docs/plan.md, Q2).
import { dataset } from "../../kit/dataset/dataset.ts";
import { ScatterChart } from "./scatter-chart.tsx";

export default function Scatter300k() {
    return <ScatterChart points={dataset.scatterPoints} />;
}
