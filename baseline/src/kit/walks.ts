// The Q1 and Q7 data, the same as the playground's: random walks of 1 M points (3, or 10 for
// `line-10m`), seed 1, one a minute. The palette has six colours: walks 7 to 10 reuse 1 to 4.
import { randomWalk, type SeriesData } from "@poc/datasets";

export const walks = {
    points: 1_000_000,
    create: (series = 3): SeriesData[] =>
        randomWalk({ points: 1_000_000, series, seed: 1 }),
    nameOf: (index: number): string =>
        ["Alpha", "Beta", "Gamma"][index] ?? `Walk ${index + 1}`,
    colorOf: (index: number): string =>
        ["#2563eb", "#d97706", "#059669", "#7c3aed", "#db2777", "#0891b2"][
            index % 6
        ] as string,
};
