/** A point under the pointer: which series, which index in its data, and how far (in pixels). */
export interface Hit {
    readonly seriesId: string;
    readonly index: number;
    readonly distance: number;
}
