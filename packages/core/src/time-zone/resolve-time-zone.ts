// Adapted from Calendar (fragiola/calendar, packages/core/src/time-zone/resolve-time-zone.ts), same
// author and licence. The host's zone is read once and kept: reading it builds an
// `Intl.DateTimeFormat`, far slower than the reads that ask for it (every tick of every frame).

/** The zone setting that means the host's zone. */
export const LOCAL_TIME_ZONE = "local";

let hostTimeZone: string | undefined;

/**
 * A zone setting as the name the zone code reads: `"local"` is the host's zone (read once),
 * `"UTC"` and IANA names pass through.
 */
export function resolveTimeZone(timeZone: string): string {
    if (timeZone !== LOCAL_TIME_ZONE) {
        return timeZone;
    }
    hostTimeZone ??= new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return hostTimeZone === "Etc/UTC" ? "UTC" : hostTimeZone;
}
