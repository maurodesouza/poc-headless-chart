// A coordinate system maps a pair of data values to a pixel and back (Q8, decision 41). The
// cartesian engine keeps its own specialised code on its hot paths (zoom, pan, hover over
// millions of points); families place their marks through a coordinate system.

export interface CoordinateSystem {
    readonly kind: "cartesian" | "polar";
    /** the pixel of `(a, b)`: x and y, or angle and radius */
    project(a: number, b: number): readonly [number, number];
    /** the values at a pixel, or null where the system maps nothing */
    invert(x: number, y: number): readonly [number, number] | null;
}
