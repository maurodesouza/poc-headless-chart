/**
 * One series' values: `x` and `y` of the same length; `NaN` in `y` is a gap. A series with more
 * than two values per point (open/high/low/close, a matrix cell's value, a 3D point's z, a node's
 * parent) carries them as named `fields`, each a `Float64Array` of the same length.
 */
export interface SeriesData {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly fields?: { readonly [name: string]: Float64Array };
}
