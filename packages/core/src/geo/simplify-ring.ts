// Ring simplification (Douglas-Peucker): the points that stay within `tolerance` of the line
// between the points kept are dropped. A map simplifies its rings once per zoom level, to about
// half a pixel, so a zoomed-out world draws a few thousand points and a zoomed-in country its
// whole outline.

/** A ring `[x0, y0, ...]` without the points closer than `tolerance` to the outline kept. */
export function simplifyRing(
    ring: Float64Array,
    tolerance: number,
): Float64Array {
    const count = ring.length / 2;
    if (count <= 4 || !(tolerance > 0)) return ring;
    const keep = new Uint8Array(count);
    keep[0] = 1;
    keep[count - 1] = 1;
    const limit = tolerance * tolerance;
    const stack: number[] = [0, count - 1];
    while (stack.length > 0) {
        const last = stack.pop() as number;
        const first = stack.pop() as number;
        const ax = ring[2 * first] as number;
        const ay = ring[2 * first + 1] as number;
        const dx = (ring[2 * last] as number) - ax;
        const dy = (ring[2 * last + 1] as number) - ay;
        const length = dx * dx + dy * dy;
        let farthest = -1;
        let farthestDistance = limit;
        for (let i = first + 1; i < last; i++) {
            const px = (ring[2 * i] as number) - ax;
            const py = (ring[2 * i + 1] as number) - ay;
            let distance: number;
            if (length === 0) distance = px * px + py * py;
            else {
                const t = Math.max(
                    0,
                    Math.min(1, (px * dx + py * dy) / length),
                );
                const ex = px - t * dx;
                const ey = py - t * dy;
                distance = ex * ex + ey * ey;
            }
            if (distance > farthestDistance) {
                farthest = i;
                farthestDistance = distance;
            }
        }
        if (farthest >= 0) {
            keep[farthest] = 1;
            stack.push(first, farthest, farthest, last);
        }
    }
    let kept = 0;
    for (let i = 0; i < count; i++) kept += keep[i] as number;
    if (kept < 4) return ring;
    const out = new Float64Array(kept * 2);
    let j = 0;
    for (let i = 0; i < count; i++) {
        if (!keep[i]) continue;
        out[j++] = ring[2 * i] as number;
        out[j++] = ring[2 * i + 1] as number;
    }
    return out;
}
