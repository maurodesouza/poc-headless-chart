// SVG path data from projected points: `M` starts a run, `L` continues it, and a `NaN` point
// (a gap) ends it. Coordinates are rounded to 0.1 px: below what a screen shows, and it keeps the
// string short (a zoom frame rebuilds it).

const round = (value: number) => Math.round(value * 10) / 10;

/** The `d` of a line through `length` interleaved points; gaps break it. */
export function linePath(points: Float32Array, length: number): string {
    const parts: string[] = [];
    let drawing = false;
    for (let i = 0; i < length; i++) {
        const px = points[i * 2] as number;
        const py = points[i * 2 + 1] as number;
        if (Number.isNaN(px) || Number.isNaN(py)) {
            drawing = false;
            continue;
        }
        parts.push(`${drawing ? "L" : "M"}${round(px)},${round(py)}`);
        drawing = true;
    }
    return parts.join("");
}
