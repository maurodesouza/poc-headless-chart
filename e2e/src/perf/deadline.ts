// Every wait of the perf harness ends (Epic E, decision 69): a step that does not finish in its
// time fails the run with the step's name, instead of holding the suite until the test's own
// timeout. A run's steps are also logged as they start, so a slow run shows where it is.

/** Rejects with `perf: <what> did not finish within <s> s` when `work` takes longer than `ms`. */
export async function within<T>(
    what: string,
    ms: number,
    work: Promise<T>,
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () =>
                reject(
                    new Error(
                        `perf: ${what} did not finish within ${Math.round(ms / 1000)} s`,
                    ),
                ),
            ms,
        );
    });
    try {
        return await Promise.race([work, late]);
    } finally {
        clearTimeout(timer);
    }
}

/** Logs a step of the run, with the time, so a stuck run names its step. */
export function step(what: string): void {
    console.log(`[perf ${new Date().toISOString().slice(11, 19)}] ${what}`);
}
