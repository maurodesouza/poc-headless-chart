// The cartesian coordinate system over two of the core's scales (a band scale maps a category
// index to its band's middle).
import type { BandScale } from "../scale/create-band-scale.ts";
import type { LinearScale } from "../scale/create-linear-scale.ts";
import type { TimeScale } from "../scale/create-time-scale.ts";
import type { CoordinateSystem } from "./coordinate-system.ts";

type AnyScale = LinearScale | TimeScale | BandScale;

const mapOf = (scale: AnyScale) =>
    scale.kind === "band"
        ? (value: number) => scale.position(value) + scale.bandwidth / 2
        : (value: number) => scale.map(value);

const invertOf = (scale: AnyScale) =>
    scale.kind === "band"
        ? (pixel: number) => {
              const index = scale.indexAt(pixel);
              return index < 0 ? Number.NaN : index;
          }
        : (pixel: number) => scale.invert(pixel);

/** A cartesian system: `x` maps the first value, `y` the second. */
export function createCartesian(x: AnyScale, y: AnyScale): CoordinateSystem {
    const mapX = mapOf(x);
    const mapY = mapOf(y);
    const invertX = invertOf(x);
    const invertY = invertOf(y);
    return Object.freeze({
        kind: "cartesian" as const,
        project: (a: number, b: number) => [mapX(a), mapY(b)] as const,
        invert: (px: number, py: number) => {
            const a = invertX(px);
            const b = invertY(py);
            return Number.isFinite(a) && Number.isFinite(b)
                ? ([a, b] as const)
                : null;
        },
    });
}
