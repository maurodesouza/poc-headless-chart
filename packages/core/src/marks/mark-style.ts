// A mark's look, the app's answer for each mark to every marks painter (canvas, WebGL), and a
// colour as the painters hand it to a raster or a shader. Renderer-neutral: the painters share it.

/** A mark's look; absent fill or stroke: not filled or not stroked. */
export interface MarkStyle {
    readonly fill?: string;
    readonly stroke?: string;
    readonly lineWidth?: number;
    readonly opacity?: number;
}

/** A colour as red, green, blue and alpha bytes (0 to 255). */
export type Rgba = readonly [number, number, number, number];
