// Marks: what a layout draws, in pixels, for any renderer. A cartesian series has its own view
// (`SeriesView`, downsampled paths); every other family (polar, hierarchy, flow, network, the
// statistical and financial marks, maps, 3D) hands its renderers marks: a shape, the point it
// stands for (`seriesId`, `index`), an anchor for the focus and the tooltip, and its values.
// Angles are radians, clockwise from 12 o'clock.

/** A mark's geometry, in the measured element's pixels. */
export type MarkShape =
    | {
          readonly type: "arc";
          readonly cx: number;
          readonly cy: number;
          readonly innerRadius: number;
          readonly outerRadius: number;
          readonly startAngle: number;
          readonly endAngle: number;
      }
    | {
          readonly type: "rect";
          readonly x: number;
          readonly y: number;
          readonly width: number;
          readonly height: number;
      }
    | {
          readonly type: "circle";
          readonly cx: number;
          readonly cy: number;
          readonly r: number;
      }
    | {
          /** closed rings `[x0, y0, x1, y1, ...]`, filled even-odd (holes are rings) */
          readonly type: "polygon";
          readonly rings: readonly Float64Array[];
      }
    | {
          /** an open polyline `[x0, y0, ...]` of a width (a link, a needle, a contour) */
          readonly type: "polyline";
          readonly points: Float64Array;
          readonly width: number;
      }
    | {
          /** a band between two vertical edges, joined by horizontal-tangent curves (a sankey link) */
          readonly type: "ribbon";
          readonly x0: number;
          readonly y0: number;
          readonly x1: number;
          readonly y1: number;
          /** the band's thickness at both ends */
          readonly thickness: number;
      }
    | {
          /** a price bar: the open-close body and the high-low wick, at a column */
          readonly type: "candle";
          readonly x: number;
          readonly width: number;
          readonly open: number;
          readonly high: number;
          readonly low: number;
          readonly close: number;
          /** `"candle"` draws a body; `"ohlc"` draws ticks left (open) and right (close) */
          readonly style: "candle" | "ohlc";
      }
    | {
          /** a box plot's box: quartiles, median and whiskers, at a column */
          readonly type: "box";
          readonly x: number;
          readonly width: number;
          readonly min: number;
          readonly q1: number;
          readonly median: number;
          readonly q3: number;
          readonly max: number;
      };

/** One mark: a shape and the data point it stands for. */
export interface Mark {
    readonly seriesId: string;
    readonly index: number;
    readonly shape: MarkShape;
    /** the anchor: where the focus indicator and the tooltip go */
    readonly x: number;
    readonly y: number;
    /** the mark's value (what a tooltip says, what a colour scale reads) */
    readonly value: number;
    /** the part of its series it draws when a series draws several (`"volume"`, `"outlier"`) */
    readonly part?: string;
    /** its depth in a hierarchy (the root's children are 1) */
    readonly depth?: number;
    /** its value on a sequential colour scale, from 0 to 1, when the family colours by value */
    readonly tone?: number;
    /** more values, for the tooltip and the announcement (`{ open, high, low, close }`) */
    readonly fields?: { readonly [name: string]: number };
}

/**
 * A guide: what a family draws around its marks that stands for no data point (a radar's rings
 * and spokes, a gauge's bands, a 3D axis, a radial tick). `kind` names it for the app's styling.
 */
export interface Guide {
    readonly kind: string;
    readonly index: number;
    readonly shape: MarkShape;
    /** where a label for it goes */
    readonly x: number;
    readonly y: number;
    /** the value it marks (a ring's radius value, a spoke's category index, a tick's value) */
    readonly value: number;
    /** the series it belongs to, if one (a radar's area) */
    readonly seriesId?: string;
}

/** The space a layout drew in: the plot, and for a radial layout its centre and radii. */
export interface LayoutFrame {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly cx: number;
    readonly cy: number;
    readonly radius: number;
    readonly innerRadius: number;
}
