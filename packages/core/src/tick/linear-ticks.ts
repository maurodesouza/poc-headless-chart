// "Nice" linear ticks: multiples of 1, 2 or 5 × 10^n, about `count` of them, inside the domain.
// Written from the behaviour of d3-array's ticks (read only, nothing copied): the step is the
// span divided by the count, moved to the nearest of 1, 2, 5 or 10 times its power of ten.

const SQRT_50 = Math.sqrt(50);
const SQRT_10 = Math.sqrt(10);
const SQRT_2 = Math.SQRT2;

/** The 1-2-5 step for about `count` ticks between `start` and `end` (0 when degenerate). */
export function linearTickStep(
    start: number,
    end: number,
    count: number,
): number {
    const span = Math.abs(end - start);
    if (!(span > 0) || !(count > 0) || !Number.isFinite(span)) {
        return 0;
    }
    const raw = span / count;
    const power = 10 ** Math.floor(Math.log10(raw));
    const error = raw / power;
    const factor =
        error >= SQRT_50 ? 10 : error >= SQRT_10 ? 5 : error >= SQRT_2 ? 2 : 1;
    return factor * power;
}

/**
 * Tick values on 1-2-5 steps, ascending, inside `[min(start, end), max(start, end)]`. Values are
 * computed as `index × step` (or `index ÷ (1 / step)` for small steps), so 0.3 is 0.3, not
 * 0.30000000000000004.
 */
export function linearTicks(
    start: number,
    end: number,
    count: number,
): number[] {
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    if (low === high && Number.isFinite(low)) {
        return [low];
    }
    const step = linearTickStep(low, high, count);
    if (step === 0) {
        return [];
    }
    const ticks: number[] = [];
    if (step >= 1) {
        const first = Math.ceil(low / step);
        const last = Math.floor(high / step);
        for (let i = first; i <= last; i++) {
            ticks.push(i * step);
        }
    } else {
        const inverse = Math.round(1 / step);
        const first = Math.ceil(low * inverse);
        const last = Math.floor(high * inverse);
        for (let i = first; i <= last; i++) {
            ticks.push(i / inverse);
        }
    }
    return ticks;
}
