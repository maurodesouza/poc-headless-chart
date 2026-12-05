// A seeded pseudo-random generator: the same seed gives the same sequence on every machine, so a
// dataset (and every measurement taken on it) can be rebuilt from its seed alone.

/** A source of numbers in [0, 1), and of normally distributed ones. */
export interface RandomSource {
    /** the next number in [0, 1) */
    next(): number;
    /** the next number of a normal distribution (mean 0, standard deviation 1) */
    normal(): number;
}

/** Mulberry32: a 32-bit state, fast, and good enough for synthetic data. */
function createRandomSource(seed: number): RandomSource {
    let state = seed >>> 0;
    const next = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    // Box-Muller, one value per call (the second is dropped: simpler, and cheap enough)
    const normal = (): number => {
        const u = 1 - next();
        const v = next();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    return { next, normal };
}

export const random = {
    create: createRandomSource,
};
