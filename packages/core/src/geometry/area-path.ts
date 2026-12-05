const round = (value: number) => Math.round(value * 10) / 10;

/**
 * The `d` of an area between the line through `length` interleaved points and the horizontal
 * `baseline` (a pixel y): one closed shape per run between gaps.
 */
export function areaPath(
    points: Float32Array,
    length: number,
    baseline: number,
): string {
    const parts: string[] = [];
    const base = round(baseline);
    let runStart = -1;
    let previous = Number.NaN;
    const close = () => {
        if (runStart >= 0) {
            parts.push(`L${round(previous)},${base}Z`);
        }
        runStart = -1;
    };
    for (let i = 0; i < length; i++) {
        const px = points[i * 2] as number;
        const py = points[i * 2 + 1] as number;
        if (Number.isNaN(px) || Number.isNaN(py)) {
            close();
            continue;
        }
        if (runStart < 0) {
            runStart = i;
            parts.push(`M${round(px)},${base}L${round(px)},${round(py)}`);
        } else {
            parts.push(`L${round(px)},${round(py)}`);
        }
        previous = px;
    }
    close();
    return parts.join("");
}
