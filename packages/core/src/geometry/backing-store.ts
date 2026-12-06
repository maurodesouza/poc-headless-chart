/** A canvas' backing store for a CSS size: whole device pixels, and the scale from CSS pixels. */
export interface BackingStore {
    /** the canvas' `width` and `height` attributes, in device pixels */
    readonly width: number;
    readonly height: number;
    /** device pixels per CSS pixel on each axis (the ratio, corrected for the rounding) */
    readonly scaleX: number;
    readonly scaleY: number;
}

/**
 * The backing store of a canvas of `width` × `height` CSS pixels at `pixelRatio`. The store is
 * rounded to whole device pixels, and the scale is the store over the CSS size (not the ratio
 * itself), so a CSS pixel coordinate lands on the same device pixel as in the SVG drawn over it
 * (the alignment rule, docs/decisions.md).
 */
export function backingStore(
    width: number,
    height: number,
    pixelRatio: number,
): BackingStore {
    const ratio = pixelRatio > 0 ? pixelRatio : 1;
    const deviceWidth = Math.max(0, Math.round(width * ratio));
    const deviceHeight = Math.max(0, Math.round(height * ratio));
    return {
        width: deviceWidth,
        height: deviceHeight,
        scaleX: width > 0 ? deviceWidth / width : ratio,
        scaleY: height > 0 ? deviceHeight / height : ratio,
    };
}
