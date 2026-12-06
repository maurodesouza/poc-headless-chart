// 3D data for the scene scenarios and their baselines: seeded clusters of points in a box, and a
// grid of heights (a hill beside waves) row by row, z constant along a row.
import { random } from "../random/random.ts";

export interface Points3d {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly z: Float64Array;
}

export interface Clusters3dOptions {
    readonly perCluster: number;
    readonly seed: number;
}

const CENTRES = [
    [2, 3, 1],
    [6, 7, 4],
    [7, 2, 8],
] as const;

/** Three clusters of `perCluster` points each, normally spread around fixed centres. */
export function clusters3d(options: Clusters3dOptions): readonly Points3d[] {
    const source = random.create(options.seed);
    return CENTRES.map((centre) => {
        const x = new Float64Array(options.perCluster);
        const y = new Float64Array(options.perCluster);
        const z = new Float64Array(options.perCluster);
        for (let i = 0; i < options.perCluster; i++) {
            x[i] = centre[0] + source.normal() * 1.1;
            y[i] = centre[1] + source.normal() * 1.1;
            z[i] = centre[2] + source.normal() * 1.1;
        }
        return { x, y, z };
    });
}

/** The coordinate of a grid line: `side` lines from -3 to 3. */
export const surfaceAt = (side: number, i: number): number =>
    -3 + (6 * i) / (side - 1);

/** A `side` × `side` grid of heights: x along a row, z by row, y the height. */
export function surfaceGrid(side: number): Points3d {
    const x = new Float64Array(side * side);
    const y = new Float64Array(side * side);
    const z = new Float64Array(side * side);
    for (let row = 0; row < side; row++) {
        for (let column = 0; column < side; column++) {
            const i = row * side + column;
            const px = surfaceAt(side, column);
            const pz = surfaceAt(side, row);
            x[i] = px;
            z[i] = pz;
            y[i] =
                Math.sin(px) * Math.cos(pz * 0.8) * 2 +
                Math.exp(-(px * px + pz * pz) / 3) * 3;
        }
    }
    return { x, y, z };
}
