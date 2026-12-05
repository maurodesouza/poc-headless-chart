// `pnpm bench`: the cost of each step of the core's math on the POC's datasets (1 M × 3 random
// walks, 300 k scatter points), and a visual comparison of the two downsamplers. A report only
// (docs/reports/data/core-bench.json, docs/reports/data/downsample-comparison.svg): nothing here is
// asserted, nothing gates on it (AGENTS.md rule 8).
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { join } from "node:path";
import { downsampleLttb } from "../packages/core/src/downsample/downsample-lttb.ts";
import { downsampleMinMax } from "../packages/core/src/downsample/downsample-min-max.ts";
import type { Downsampled } from "../packages/core/src/downsample/downsampled.ts";
import { createMinMaxIndex } from "../packages/core/src/downsample/min-max-index.ts";
import { linePath } from "../packages/core/src/geometry/line-path.ts";
import { projectPoints } from "../packages/core/src/geometry/project-points.ts";
import { createSpatialIndex } from "../packages/core/src/hit/create-spatial-index.ts";
import { nearestByX } from "../packages/core/src/hit/nearest-by-x.ts";
import { createLinearScale } from "../packages/core/src/scale/create-linear-scale.ts";
import { createTimeScale } from "../packages/core/src/scale/create-time-scale.ts";
import { linearTicks } from "../packages/core/src/tick/linear-ticks.ts";
import { timeTicks } from "../packages/core/src/tick/time-ticks.ts";
import { clusteredScatter } from "../packages/datasets/src/scatter/clustered-scatter.ts";
import { randomWalk } from "../packages/datasets/src/series/random-walk.ts";

const dataDir = join(import.meta.dirname, "..", "docs", "reports", "data");
const WIDTH = 2000;
const HEIGHT = 400;

/** The median time of `fn` in ms over `runs` runs, after `warmup` unmeasured ones. */
function time(fn: () => unknown, runs = 15, warmup = 3): number {
    for (let i = 0; i < warmup; i++) fn();
    const samples: number[] = [];
    for (let i = 0; i < runs; i++) {
        const start = performance.now();
        fn();
        samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    return Math.round((samples[Math.floor(runs / 2)] ?? 0) * 1000) / 1000;
}

const results: Record<string, number> = {};
const record = (name: string, ms: number) => {
    results[name] = ms;
    console.log(`${name.padEnd(58)} ${ms.toFixed(3)} ms`);
};

console.log("building the datasets…");
const walks = randomWalk({ points: 1_000_000, series: 3, seed: 1 });
const scatter = clusteredScatter({ points: 300_000, clusters: 8, seed: 3 });
const first = walks[0];
if (!first) throw new Error("no series");
const xMin = first.x[0] as number;
const xMax = first.x[first.x.length - 1] as number;
const zoomFrom = xMin + (xMax - xMin) * 0.45;
const zoomTo = xMin + (xMax - xMin) * 0.55;

record(
    "scale: create linear + time scale (×1000)",
    time(() => {
        for (let i = 0; i < 1000; i++) {
            createLinearScale({ domain: [i, i + 100], range: [0, WIDTH] });
            createTimeScale({ domain: [xMin + i, xMax], range: [0, WIDTH] });
        }
    }),
);
record(
    "ticks: linear, 10 ticks",
    time(() => linearTicks(-3.2, 871.4, 10), 101),
);
record(
    "ticks: time, full range, UTC",
    time(() => timeTicks(xMin, xMax, 12, "UTC"), 101),
);
record(
    "ticks: time, full range, America/New_York",
    time(() => timeTicks(xMin, xMax, 12, "America/New_York"), 101),
);
record(
    "ticks: time, a 3-day zoom, America/New_York",
    time(
        () =>
            timeTicks(
                zoomFrom,
                zoomFrom + 3 * 86_400_000,
                12,
                "America/New_York",
            ),
        101,
    ),
);

for (const [label, from, to] of [
    ["full range", xMin, xMax],
    ["10% zoom", zoomFrom, zoomTo],
] as const) {
    record(
        `downsample min-max: 3 × 1 M, ${label}, ${WIDTH} buckets`,
        time(() => {
            for (const walk of walks)
                downsampleMinMax(walk, { from, to, buckets: WIDTH });
        }),
    );
    record(
        `downsample LTTB: 3 × 1 M, ${label}, ${WIDTH * 2} points`,
        time(() => {
            for (const walk of walks)
                downsampleLttb(walk, { from, to, buckets: WIDTH * 2 });
        }),
    );
}

record(
    "min-max block index: build, 3 × 1 M (once per series)",
    time(() => {
        for (const walk of walks) createMinMaxIndex(walk);
    }, 9),
);
const indexes = walks.map((walk) => createMinMaxIndex(walk));
for (const [label, from, to] of [
    ["full range", xMin, xMax],
    ["10% zoom", zoomFrom, zoomTo],
] as const) {
    record(
        `downsample min-max with the block index: 3 × 1 M, ${label}`,
        time(() => {
            walks.forEach((walk, i) => {
                downsampleMinMax(
                    walk,
                    { from, to, buckets: WIDTH },
                    indexes[i],
                );
            });
        }),
    );
}

const xScale = createTimeScale({ domain: [xMin, xMax], range: [0, WIDTH] });
const yScale = createLinearScale({ domain: [-1500, 1500], range: [HEIGHT, 0] });
const downsampled = walks.map((walk) =>
    downsampleMinMax(walk, { from: xMin, to: xMax, buckets: WIDTH }),
);
record(
    `path: project + linePath, 3 series (${downsampled.map((d) => d.length).join(" + ")} points)`,
    time(() => {
        for (const d of downsampled) {
            linePath(
                projectPoints(d.x, d.y, d.length, xScale, yScale),
                d.length,
            );
        }
    }),
);
record(
    "frame core (zoom out): 3 × (indexed min-max + project + linePath), full range",
    time(() => {
        walks.forEach((walk, i) => {
            const d = downsampleMinMax(
                walk,
                { from: xMin, to: xMax, buckets: WIDTH },
                indexes[i],
            );
            linePath(
                projectPoints(d.x, d.y, d.length, xScale, yScale),
                d.length,
            );
        });
    }),
);
record(
    "frame core (zoom): 3 × (min-max + project + linePath), 10% zoom",
    time(() => {
        const zoomScale = createTimeScale({
            domain: [zoomFrom, zoomTo],
            range: [0, WIDTH],
        });
        for (const walk of walks) {
            const d = downsampleMinMax(walk, {
                from: zoomFrom,
                to: zoomTo,
                buckets: WIDTH,
            });
            linePath(
                projectPoints(d.x, d.y, d.length, zoomScale, yScale),
                d.length,
            );
        }
    }),
);

record(
    "hit: nearestByX on 1 M, 10 000 queries",
    time(() => {
        for (let q = 0; q < 10_000; q++)
            nearestByX(first.x, xMin + ((xMax - xMin) * q) / 10_000);
    }),
);
const scatterX = createLinearScale({ domain: [0, 100], range: [0, 1200] });
const scatterY = createLinearScale({ domain: [0, 100], range: [800, 0] });
const scatterPoints = projectPoints(
    scatter.x,
    scatter.y,
    300_000,
    scatterX,
    scatterY,
);
const indexed = [
    { seriesId: "scatter", points: scatterPoints, length: 300_000 },
];
record(
    "hit: spatial index build, 300 k points (first query)",
    time(() => createSpatialIndex(indexed).nearest(600, 400, 8), 9),
);
const index = createSpatialIndex(indexed);
index.nearest(0, 0, 1);
record(
    "hit: 10 000 nearest queries, 300 k points, radius 8 px",
    time(() => {
        for (let q = 0; q < 10_000; q++)
            index.nearest((q * 7.3) % 1200, (q * 3.1) % 800, 8);
    }),
);

// The visual comparison: a 20 000-point slice drawn on 800 px, raw against each downsampler.
// "Envelope error" is, per pixel column, how far the drawn line's lowest and highest pixels are
// from the raw data's (0 means the same pixels are covered).
const COMPARE_WIDTH = 800;
const sliceFrom = first.x[400_000] as number;
const sliceTo = first.x[420_000] as number;
let sliceMin = Number.POSITIVE_INFINITY;
let sliceMax = Number.NEGATIVE_INFINITY;
for (let i = 400_000; i <= 420_000; i++) {
    sliceMin = Math.min(sliceMin, first.y[i] as number);
    sliceMax = Math.max(sliceMax, first.y[i] as number);
}
const cx = createTimeScale({
    domain: [sliceFrom, sliceTo],
    range: [0, COMPARE_WIDTH],
});
const cy = createLinearScale({
    domain: [sliceMin, sliceMax],
    range: [190, 10],
});

function columnEnvelope(
    x: ArrayLike<number>,
    y: ArrayLike<number>,
    length: number,
) {
    const low = new Float64Array(COMPARE_WIDTH).fill(Number.POSITIVE_INFINITY);
    const high = new Float64Array(COMPARE_WIDTH).fill(Number.NEGATIVE_INFINITY);
    // the segments between consecutive points cover every column they cross
    for (let i = 1; i < length; i++) {
        const x0 = cx.map(x[i - 1] as number);
        const x1 = cx.map(x[i] as number);
        const y0 = cy.map(y[i - 1] as number);
        const y1 = cy.map(y[i] as number);
        for (
            let c = Math.max(0, Math.floor(x0));
            c <= Math.min(COMPARE_WIDTH - 1, Math.floor(x1));
            c++
        ) {
            low[c] = Math.min(low[c] as number, y0, y1);
            high[c] = Math.max(high[c] as number, y0, y1);
        }
    }
    return { low, high };
}

const raw = columnEnvelope(
    first.x.subarray(400_000, 420_001),
    first.y.subarray(400_000, 420_001),
    20_001,
);
function envelopeError(d: Downsampled): number {
    const drawn = columnEnvelope(d.x, d.y, d.length);
    let sum = 0;
    let columns = 0;
    for (let c = 0; c < COMPARE_WIDTH; c++) {
        if (
            !Number.isFinite(raw.low[c] as number) ||
            !Number.isFinite(drawn.low[c] as number)
        )
            continue;
        sum += Math.abs((raw.low[c] as number) - (drawn.low[c] as number));
        sum += Math.abs((raw.high[c] as number) - (drawn.high[c] as number));
        columns++;
    }
    return Math.round((sum / Math.max(1, columns)) * 1000) / 1000;
}
const compareMinMax = downsampleMinMax(first, {
    from: sliceFrom,
    to: sliceTo,
    buckets: COMPARE_WIDTH,
});
const compareLttb = downsampleLttb(first, {
    from: sliceFrom,
    to: sliceTo,
    buckets: COMPARE_WIDTH * 2,
});
const comparison = {
    slicePoints: 20_001,
    widthPx: COMPARE_WIDTH,
    minMax: {
        points: compareMinMax.length,
        envelopeErrorPx: envelopeError(compareMinMax),
    },
    lttb: {
        points: compareLttb.length,
        envelopeErrorPx: envelopeError(compareLttb),
    },
};
console.log("visual comparison", comparison);

const pathOf = (d: Downsampled) =>
    linePath(projectPoints(d.x, d.y, d.length, cx, cy), d.length);
const rawSlice = {
    x: first.x.subarray(399_999, 420_002),
    y: first.y.subarray(399_999, 420_002),
    length: 20_003,
    start: 0,
    end: 0,
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${COMPARE_WIDTH} 620" width="${COMPARE_WIDTH}" height="620" font-family="sans-serif" font-size="12">
<rect width="100%" height="100%" fill="white"/>
<g><text x="4" y="14">raw (20 001 points)</text><path d="${pathOf(rawSlice)}" fill="none" stroke="#2563eb" stroke-width="1"/></g>
<g transform="translate(0 210)"><text x="4" y="14">min-max (${compareMinMax.length} points, envelope error ${comparison.minMax.envelopeErrorPx} px)</text><path d="${pathOf(compareMinMax)}" fill="none" stroke="#059669" stroke-width="1"/></g>
<g transform="translate(0 420)"><text x="4" y="14">LTTB (${compareLttb.length} points, envelope error ${comparison.lttb.envelopeErrorPx} px)</text><path d="${pathOf(compareLttb)}" fill="none" stroke="#d97706" stroke-width="1"/></g>
</svg>
`;

mkdirSync(dataDir, { recursive: true });
writeFileSync(join(dataDir, "downsample-comparison.svg"), svg);
writeFileSync(
    join(dataDir, "core-bench.json"),
    `${JSON.stringify(
        {
            date: new Date().toISOString(),
            machine: {
                cpu: cpus()[0]?.model ?? "unknown",
                cores: cpus().length,
                os: `${platform()} ${release()}`,
                node: process.version,
            },
            method: "median of 15 runs after 3 warm-up runs (101 for ticks, 9 for the index build), in ms",
            results,
            downsampleComparison: comparison,
        },
        null,
        4,
    )}\n`,
);
console.log(
    "wrote docs/reports/data/core-bench.json and downsample-comparison.svg",
);
