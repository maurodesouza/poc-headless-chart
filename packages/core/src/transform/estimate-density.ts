// Kernel density estimation for a violin: a Gaussian kernel summed over the values, evaluated at
// `points` positions across the values' range (padded by the bandwidth); the bandwidth by
// Silverman's rule of thumb unless given. Returns the curve as parallel arrays.

export interface DensityCurve {
    /** the positions (values' units) */
    readonly at: Float64Array;
    /** the density at each */
    readonly density: Float64Array;
    readonly bandwidth: number;
    /** the curve's highest density (to scale violins together) */
    readonly peak: number;
}

export interface DensityOptions {
    readonly bandwidth?: number;
    /** evaluation points (default 48) */
    readonly points?: number;
    /** the range to evaluate over (default: the values' extent ± the bandwidth) */
    readonly domain?: readonly [number, number];
}

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

export function estimateDensity(
    values: ArrayLike<number>,
    options: DensityOptions = {},
): DensityCurve {
    const finite: number[] = [];
    for (let i = 0; i < values.length; i++)
        if (Number.isFinite(values[i] as number))
            finite.push(values[i] as number);
    const n = finite.length;
    const points = Math.max(2, Math.floor(options.points ?? 48));
    if (n === 0) {
        return {
            at: new Float64Array(0),
            density: new Float64Array(0),
            bandwidth: 0,
            peak: 0,
        };
    }
    let mean = 0;
    for (const value of finite) mean += value;
    mean /= n;
    let variance = 0;
    for (const value of finite) variance += (value - mean) ** 2;
    const sd = n > 1 ? Math.sqrt(variance / (n - 1)) : 0;
    const sorted = [...finite].sort((a, b) => a - b);
    const iqr =
        (sorted[Math.floor(0.75 * (n - 1))] as number) -
        (sorted[Math.floor(0.25 * (n - 1))] as number);
    const spread = Math.min(sd, iqr > 0 ? iqr / 1.34 : sd) || sd || 1;
    const bandwidth = options.bandwidth ?? 0.9 * spread * n ** -0.2;
    const [d0, d1] = options.domain ?? [
        (sorted[0] as number) - bandwidth,
        (sorted[n - 1] as number) + bandwidth,
    ];
    const at = new Float64Array(points);
    const density = new Float64Array(points);
    let peak = 0;
    for (let p = 0; p < points; p++) {
        const x = d0 + ((d1 - d0) * p) / (points - 1);
        let sum = 0;
        for (const value of finite) {
            const u = (x - value) / bandwidth;
            if (u > -6 && u < 6) sum += Math.exp(-0.5 * u * u);
        }
        const d = (sum * INV_SQRT_2PI) / (n * bandwidth);
        at[p] = x;
        density[p] = d;
        if (d > peak) peak = d;
    }
    return { at, density, bandwidth, peak };
}
