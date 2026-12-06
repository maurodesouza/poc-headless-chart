// A sequential colour scale: a value's place in a domain as one of `steps` tones (0 to steps-1),
// for a heatmap's cells or a choropleth's regions. The colours themselves are the app's: a list
// of CSS custom properties (`--chart-sequential-1` ... `-9`), read by the renderer; the scale
// only says which. Linear, or square-root / log for skewed values.

export interface SequentialScale {
    readonly kind: "sequential";
    readonly domain: readonly [number, number];
    readonly steps: number;
    /** the value's place in the domain, 0 to 1 (clamped; NaN for a missing value) */
    tone(value: number): number;
    /** the value's step, 0 to steps-1 (-1 for a missing value) */
    step(value: number): number;
    /** the value range of a step (a legend's swatch) */
    bounds(step: number): readonly [number, number];
}

export interface SequentialScaleOptions {
    readonly domain: readonly [number, number];
    /** tones, 2 or more (default 9) */
    readonly steps?: number;
    /** how values spread over the tones (default linear) */
    readonly curve?: "linear" | "sqrt" | "log";
}

export function createSequentialScale(
    options: SequentialScaleOptions,
): SequentialScale {
    const [d0, d1] = options.domain;
    const steps = Math.max(2, Math.floor(options.steps ?? 9));
    const curve = options.curve ?? "linear";
    const forward = (value: number) =>
        curve === "sqrt"
            ? Math.sign(value) * Math.sqrt(Math.abs(value))
            : curve === "log"
              ? Math.log(Math.max(value, Number.MIN_VALUE))
              : value;
    const backward = (value: number) =>
        curve === "sqrt"
            ? Math.sign(value) * value * value
            : curve === "log"
              ? Math.exp(value)
              : value;
    const f0 = forward(d0);
    const f1 = forward(d1);
    const tone = (value: number): number => {
        if (!Number.isFinite(value)) return Number.NaN;
        if (f1 === f0) return 0.5;
        return Math.min(1, Math.max(0, (forward(value) - f0) / (f1 - f0)));
    };
    return Object.freeze({
        kind: "sequential" as const,
        domain: options.domain,
        steps,
        tone,
        step: (value: number) => {
            const t = tone(value);
            return Number.isNaN(t)
                ? -1
                : Math.min(steps - 1, Math.floor(t * steps));
        },
        bounds: (step: number) => {
            const at = (t: number) => backward(f0 + t * (f1 - f0));
            return [at(step / steps), at((step + 1) / steps)] as const;
        },
    });
}
