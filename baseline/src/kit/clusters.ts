// The Q2 and Q7 data, the same as the playground's: clustered points (300 k to 10 M), seed 3, six
// clusters, split into one series per cluster; the 5 M and 10 M sets are made in a worker.
import { clusteredScatter, requestScatter, scatterSeries } from "@poc/datasets";

export interface Cluster {
    readonly x: Float64Array;
    readonly y: Float64Array;
}

export const clusters = {
    points: 300_000,
    names: ["North", "East", "South", "West", "Centre", "Edge"] as const,
    colors: [
        "#2563eb",
        "#d97706",
        "#059669",
        "#7c3aed",
        "#db2777",
        "#0891b2",
    ] as const,
    create: (points = 300_000): Cluster[] =>
        scatterSeries(clusteredScatter({ points, clusters: 6, seed: 3 }), 6),
    /**
     * The same clusters made in a worker (the 5 M and 10 M pages, as the playground's): the
     * round trip is measured as `poc:dataset`.
     */
    load: async (points: number): Promise<Cluster[]> => {
        performance.mark("poc:dataset:start");
        const reply = await requestScatter(
            new Worker(new URL("./scatter-worker.ts", import.meta.url), {
                type: "module",
            }),
            { points, clusters: 6, seed: 3 },
        );
        performance.measure("poc:dataset", "poc:dataset:start");
        return [...reply.series];
    },
};
