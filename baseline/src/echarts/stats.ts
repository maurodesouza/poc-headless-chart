// Q8 baseline: the statistical gallery in ECharts 6 (canvas), on the playground's samples (five
// groups of 300 response times, seeds 31 to 35): a histogram of 24 bins (wheel zoom and drag pan
// on its value axis), a box plot (ECharts' `boxplot` over quartiles computed here) and a violin
// (ECharts has none: a `custom` series drawing each group's kernel density as a polygon).
// Configured from ECharts' documented options; nothing here is copied into packages/*.
import { random } from "@poc/datasets";
import * as echarts from "echarts";
import { allFinished, galleryFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

const GROUPS = ["North", "East", "South", "West", "Central"];

const SAMPLES = GROUPS.map((_, group) => {
    const rng = random.create(31 + group);
    return Float64Array.from({ length: 300 }, (_, i) => {
        const base = 120 + group * 25 + rng.normal() * (20 + group * 4);
        return i % 97 === 0 ? base + 220 : Math.max(5, base);
    });
});

const quantile = (sorted: Float64Array, q: number) => {
    const at = (sorted.length - 1) * q;
    const low = Math.floor(at);
    const high = Math.ceil(at);
    return (
        (sorted[low] as number) +
        ((sorted[high] as number) - (sorted[low] as number)) * (at - low)
    );
};

/** a Gaussian kernel density over `steps` values between the sample's extent */
function density(sample: Float64Array, steps = 48): [number, number][] {
    const sorted = Float64Array.from(sample).sort();
    const min = sorted[0] as number;
    const max = sorted[sorted.length - 1] as number;
    let mean = 0;
    for (const value of sample) mean += value;
    mean /= sample.length;
    let variance = 0;
    for (const value of sample) variance += (value - mean) ** 2;
    const bandwidth =
        1.06 * Math.sqrt(variance / sample.length) * sample.length ** -0.2;
    const points: [number, number][] = [];
    for (let s = 0; s <= steps; s++) {
        const y = min + ((max - min) * s) / steps;
        let sum = 0;
        for (const value of sample) {
            const u = (y - value) / bandwidth;
            sum += Math.exp(-0.5 * u * u);
        }
        points.push([
            y,
            sum / (sample.length * bandwidth * Math.sqrt(2 * Math.PI)),
        ]);
    }
    return points;
}

export function statsEcharts(root: HTMLElement): void {
    const ids = ["histogram", "box", "violin"];
    const containers = galleryFrame(root, "ECharts: statistical gallery", ids);
    const finished = allFinished(ids.length, () => probe.firstRender());

    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const sample of SAMPLES) {
        for (const value of sample) {
            low = Math.min(low, value);
            high = Math.max(high, value);
        }
    }
    const width = (high - low) / 24;
    const counts = new Array<number>(24).fill(0);
    for (const sample of SAMPLES) {
        for (const value of sample) {
            const bin = Math.min(23, Math.floor((value - low) / width));
            counts[bin] = (counts[bin] as number) + 1;
        }
    }
    const boxes = SAMPLES.map((sample) => {
        const sorted = Float64Array.from(sample).sort();
        const q1 = quantile(sorted, 0.25);
        const q3 = quantile(sorted, 0.75);
        const reach = 1.5 * (q3 - q1);
        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;
        for (const value of sorted) {
            if (value >= q1 - reach) min = Math.min(min, value);
            if (value <= q3 + reach) max = Math.max(max, value);
        }
        return [min, q1, quantile(sorted, 0.5), q3, max];
    });
    const outliers = SAMPLES.flatMap((sample, group) => {
        const [min, , , , max] = boxes[group] as number[];
        return Array.from(sample)
            .filter(
                (value) => value < (min as number) || value > (max as number),
            )
            .map((value) => [group, value]);
    });
    const densities = SAMPLES.map((sample) => density(sample));
    const widest = Math.max(
        ...densities.flatMap((points) => points.map(([, d]) => d)),
    );

    const options: Record<string, echarts.EChartsCoreOption> = {
        histogram: {
            grid: { left: 44, right: 12, top: 12, bottom: 28 },
            xAxis: { type: "value", min: low, max: high },
            yAxis: { type: "value" },
            dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
            series: [
                {
                    type: "custom",
                    renderItem: (
                        params: { dataIndex: number },
                        api: {
                            value(dimension: number): number;
                            coord(point: number[]): number[];
                            style(): object;
                        },
                    ) => {
                        const start = api.coord([api.value(0), api.value(2)]);
                        const end = api.coord([api.value(1), 0]);
                        void params;
                        return {
                            type: "rect",
                            shape: {
                                x: (start[0] as number) + 0.5,
                                y: start[1],
                                width:
                                    (end[0] as number) -
                                    (start[0] as number) -
                                    1,
                                height:
                                    (end[1] as number) - (start[1] as number),
                            },
                            style: api.style(),
                        };
                    },
                    encode: { x: [0, 1], y: 2 },
                    data: counts.map((count, bin) => [
                        low + bin * width,
                        low + (bin + 1) * width,
                        count,
                    ]),
                },
            ],
        },
        box: {
            grid: { left: 44, right: 12, top: 12, bottom: 28 },
            xAxis: { type: "category", data: GROUPS },
            yAxis: { type: "value", scale: true },
            dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
            series: [
                { type: "boxplot", data: boxes },
                { type: "scatter", data: outliers, symbolSize: 4 },
            ],
        },
        violin: {
            grid: { left: 44, right: 12, top: 12, bottom: 28 },
            xAxis: { type: "value", min: -0.5, max: GROUPS.length - 0.5 },
            yAxis: { type: "value", scale: true },
            dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
            series: [
                {
                    type: "custom",
                    renderItem: (
                        params: { dataIndex: number },
                        api: {
                            coord(point: number[]): number[];
                            style(): object;
                        },
                    ) => {
                        const group = params.dataIndex;
                        const points = densities[group] ?? [];
                        const half = (d: number) => (0.42 * d) / widest;
                        const right = points.map(([y, d]) =>
                            api.coord([group + half(d), y]),
                        );
                        const left = points
                            .map(([y, d]) => api.coord([group - half(d), y]))
                            .reverse();
                        return {
                            type: "polygon",
                            shape: { points: [...right, ...left] },
                            style: api.style(),
                        };
                    },
                    data: GROUPS.map((_, group) => [group]),
                },
            ],
        },
    };
    ids.forEach((id, index) => {
        const chart = echarts.init(
            containers[index] as HTMLElement,
            undefined,
            {
                renderer: "canvas",
            },
        );
        let first = true;
        chart.on("finished", () => {
            if (!first) return;
            first = false;
            finished();
        });
        chart.setOption({
            animation: false,
            tooltip: { trigger: "item" },
            ...options[id],
        });
    });
}
