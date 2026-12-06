// Q7: `scatter-1m` painted in a worker (the canvas handed over with `transferControlToOffscreen`),
// so the main thread keeps the engine, the DOM marks and one small message per frame
// (docs/plan.md, Q7). Without OffscreenCanvas it paints on the main thread.
import { dataset } from "../../kit/dataset/dataset.ts";
import { ScatterChart } from "../scatter-300k/scatter-chart.tsx";

export default function Scatter1mWorker() {
    return <ScatterChart points={dataset.scatter1mPoints} renderer="worker" />;
}
