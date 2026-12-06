// The scatter points of every series of a plot written into one pixel buffer: square points as
// pixels, round ones stamped from a coverage mask, and, when every series is opaque squares of one
// size and the points outnumber the region's pixels, aggregated per device pixel first (level of
// detail, `density/density-grid.ts`). Shared by the canvas painter and the worker painter, so both
// paint the same pixels.
import { type DensityGrid, densityGrid } from "../density/density-grid.ts";
import {
    circleMask,
    type RasterRegion,
    type Rgba,
    rasterDensity,
    rasterMask,
    rasterSquares,
} from "./raster-points.ts";
import type { PointShape } from "./read-chart-tokens.ts";

/** One series' points and look. */
export interface ScatterLayer {
    /** projected points, CSS pixels, interleaved x, y (`NaN`: a gap) */
    readonly points: Float32Array;
    readonly length: number;
    readonly color: Rgba;
    /** 0–1, times the colour's alpha */
    readonly opacity: number;
    /** side or diameter, CSS pixels */
    readonly size: number;
    readonly shape: PointShape;
}

/** Writes the layers in order into the region; returns the density grid used, if any. */
export function rasterScatterLayers(
    region: RasterRegion,
    layers: readonly ScatterLayer[],
    scaleX: number,
    scaleY: number,
    levelOfDetail: boolean,
    reuse?: DensityGrid,
): { readonly grid?: DensityGrid; readonly densityCells: number } {
    let points = 0;
    for (const layer of layers) points += layer.length;
    const size = layers[0]?.size ?? 0;
    const dense =
        levelOfDetail &&
        layers.length > 0 &&
        layers.length < 256 &&
        points >= region.width * region.height &&
        layers.every(
            (layer) =>
                layer.shape === "square" &&
                layer.size === size &&
                layer.color[3] * layer.opacity >= 1,
        );
    if (dense) {
        const grid = densityGrid(region, layers, scaleX, scaleY, size, reuse);
        rasterDensity(
            region,
            grid,
            layers.map((layer) => layer.color),
        );
        return { grid, densityCells: grid.occupied };
    }
    for (const layer of layers) {
        if (layer.shape === "circle") {
            rasterMask(
                region,
                layer.points,
                layer.length,
                scaleX,
                scaleY,
                circleMask(layer.size * scaleX),
                layer.color,
                layer.opacity,
            );
        } else {
            rasterSquares(
                region,
                layer.points,
                layer.length,
                scaleX,
                scaleY,
                layer.size,
                layer.color,
                layer.opacity,
            );
        }
    }
    return { grid: reuse, densityCells: 0 };
}
