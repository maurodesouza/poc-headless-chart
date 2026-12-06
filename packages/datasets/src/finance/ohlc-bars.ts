// Seeded one-minute price bars: a random walk with volatility clusters, 390 bars a trading day
// (09:30 to 16:00, as UTC wall time), weekends skipped. `x` is the bar's index (an index axis
// skips the closed hours), `time` its timestamp; `y` the close, as the stats layout reads it.
import { random } from "../random/random.ts";

export interface OhlcBarsData {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly fields: {
        readonly open: Float64Array;
        readonly high: Float64Array;
        readonly low: Float64Array;
        readonly volume: Float64Array;
        readonly time: Float64Array;
    };
}

const MINUTE = 60_000;
const DAY = 86_400_000;

export function ohlcBars(
    options: { readonly bars?: number; readonly seed?: number } = {},
): OhlcBarsData {
    const n = options.bars ?? 1_000_000;
    const rng = random.create(options.seed ?? 5);
    const x = new Float64Array(n);
    const open = new Float64Array(n);
    const high = new Float64Array(n);
    const low = new Float64Array(n);
    const close = new Float64Array(n);
    const volume = new Float64Array(n);
    const time = new Float64Array(n);
    let price = 100;
    let volatility = 0.0008;
    let day = Date.UTC(2020, 0, 2) / DAY;
    let minute = 0;
    for (let i = 0; i < n; i++) {
        if (minute === 390) {
            minute = 0;
            day++;
            // skip Saturday and Sunday (1970-01-01 was a Thursday: day % 7 is 2 on a Saturday)
            while (day % 7 === 2 || day % 7 === 3) day++;
        }
        volatility = Math.min(
            0.004,
            Math.max(0.0002, volatility * (1 + rng.normal() * 0.05)),
        );
        const o = price;
        const c = o * (1 + rng.normal() * volatility);
        const wick = o * volatility * Math.abs(rng.normal());
        x[i] = i;
        open[i] = o;
        close[i] = c;
        high[i] = Math.max(o, c) + wick;
        low[i] = Math.min(o, c) - o * volatility * Math.abs(rng.normal());
        volume[i] = Math.round(
            1000 * (1 + Math.abs(rng.normal()) * (volatility / 0.0008)),
        );
        time[i] = day * DAY + (9 * 60 + 30 + minute) * MINUTE;
        price = c;
        minute++;
    }
    return { x, y: close, fields: { open, high, low, volume, time } };
}
