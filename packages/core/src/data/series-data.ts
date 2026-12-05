/** One series' values: `x` and `y` of the same length; `NaN` in `y` is a gap. */
export interface SeriesData {
    readonly x: Float64Array;
    readonly y: Float64Array;
}
