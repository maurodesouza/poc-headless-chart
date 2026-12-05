// The Q1 data, the same as the playground's: 3 random walks of 1 M points, seed 1, one a minute.
import { randomWalk, type SeriesData } from "@poc/datasets";

export const walks = {
    points: 1_000_000,
    create: (): SeriesData[] =>
        randomWalk({ points: 1_000_000, series: 3, seed: 1 }),
    names: ["Alpha", "Beta", "Gamma"] as const,
    colors: ["#2563eb", "#d97706", "#059669"] as const,
};
