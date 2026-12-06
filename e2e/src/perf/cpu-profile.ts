// Reads a V8 CPU profile (CDP `Profiler.stop`) into where the main thread's time went: the
// sampled total, the idle, program and garbage-collector shares, and the functions with the most
// self time, by name and source line. Pure: no browser, so it is unit-tested
// (tests/perf-cpu-profile.test.ts). Read against a build that keeps its names (`vite build --mode
// profile`): a minified build's names are letters.

/** The part of a CDP `Profiler.Profile` the summary reads. */
export interface CpuProfile {
    readonly nodes: readonly {
        readonly id: number;
        readonly callFrame: {
            readonly functionName: string;
            readonly url: string;
            readonly lineNumber: number;
        };
    }[];
    readonly samples?: readonly number[];
    /** microseconds between samples */
    readonly timeDeltas?: readonly number[];
}

export interface ProfileFunction {
    /** `name (file:line)`; an anonymous function is `(anonymous)` */
    readonly name: string;
    readonly selfMs: number;
}

export interface ProfileSummary {
    /** the sampled time, ms */
    readonly totalMs: number;
    /** the main thread waiting (V8's `(idle)`) */
    readonly idleMs: number;
    /** the browser's own work on the thread outside script (`(program)`: style, layout, paint) */
    readonly programMs: number;
    readonly gcMs: number;
    /** everything else: script, ms */
    readonly scriptMs: number;
    /** the script functions with the most self time, most first */
    readonly top: readonly ProfileFunction[];
}

const round = (value: number) => Math.round(value * 100) / 100;

function fileOf(url: string): string {
    const path = url.split("?")[0] ?? url;
    return path.slice(path.lastIndexOf("/") + 1);
}

/** Summarizes a CPU profile; `top` functions by self time (default 25). */
export function summarizeProfile(
    profile: CpuProfile,
    top = 25,
): ProfileSummary {
    const byNode = new Map<number, number>();
    const samples = profile.samples ?? [];
    const deltas = profile.timeDeltas ?? [];
    for (let i = 0; i < samples.length; i++) {
        // a sample's time is the delta to the next one (the last sample has none)
        const next = deltas[i + 1] ?? 0;
        const node = samples[i] as number;
        byNode.set(node, (byNode.get(node) ?? 0) + Math.max(0, next));
    }
    let totalUs = 0;
    let idleUs = 0;
    let programUs = 0;
    let gcUs = 0;
    const byFunction = new Map<string, number>();
    for (const node of profile.nodes) {
        const us = byNode.get(node.id) ?? 0;
        if (us === 0) continue;
        totalUs += us;
        const { functionName, url, lineNumber } = node.callFrame;
        if (functionName === "(idle)") {
            idleUs += us;
            continue;
        }
        if (functionName === "(program)") {
            programUs += us;
            continue;
        }
        if (functionName === "(garbage collector)") {
            gcUs += us;
            continue;
        }
        if (functionName === "(root)") continue;
        const name = url
            ? `${functionName || "(anonymous)"} (${fileOf(url)}:${lineNumber + 1})`
            : functionName || "(anonymous)";
        byFunction.set(name, (byFunction.get(name) ?? 0) + us);
    }
    const scriptUs = totalUs - idleUs - programUs - gcUs;
    return {
        totalMs: round(totalUs / 1000),
        idleMs: round(idleUs / 1000),
        programMs: round(programUs / 1000),
        gcMs: round(gcUs / 1000),
        scriptMs: round(scriptUs / 1000),
        top: [...byFunction.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, top)
            .map(([name, us]) => ({ name, selfMs: round(us / 1000) })),
    };
}
