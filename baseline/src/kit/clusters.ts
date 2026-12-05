// The Q2 data, the same as the playground's: 300 k clustered points, seed 3, six clusters, split
// into one series per cluster.
import { clusteredScatter } from "@poc/datasets";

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
    create: (): Cluster[] => {
        const set = clusteredScatter({ points: 300_000, clusters: 6, seed: 3 });
        const counts = new Array<number>(6).fill(0);
        for (const category of set.category) {
            counts[category] = (counts[category] ?? 0) + 1;
        }
        const result = counts.map((count) => ({
            x: new Float64Array(count),
            y: new Float64Array(count),
        }));
        const filled = new Array<number>(6).fill(0);
        for (let i = 0; i < set.x.length; i++) {
            const category = set.category[i] as number;
            const at = filled[category] as number;
            const target = result[category] as Cluster;
            target.x[at] = set.x[i] as number;
            target.y[at] = set.y[i] as number;
            filled[category] = at + 1;
        }
        return result;
    },
};
