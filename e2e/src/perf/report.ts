// Writes the harness's runs to docs/reports/data/<scenario>.json, with the machine they ran on
// and the GPU they drew on (numbers only compare within one machine and one run: docs/plan.md,
// "Measurements"). Every file says which WebGL renderer it ran on and whether that was a hardware
// GPU (`renderer`, `gpu`); a `perf-gpu` run writes to docs/reports/data/gpu/, and a software one
// there to `<scenario>.software.json`, so software and GPU numbers never mix (`gpu.ts`).
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { join } from "node:path";
import { type Browser, test } from "@playwright/test";
import { probeGpu } from "./gpu.ts";
import type { PerfRun } from "./harness.ts";

/** The perf JSON folder: docs/reports/data. */
export const DATA_DIR = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "docs",
    "reports",
    "data",
);

/** How many times each case runs; the report keeps every run (PERF_REPEATS, default 3). */
export const REPEATS = Number(process.env.PERF_REPEATS ?? 3);

/** The CPU throttling rates of every case: unthrottled and 4× (a mid-range laptop proxy). */
export const THROTTLING: readonly number[] = process.env.PERF_THROTTLING
    ? process.env.PERF_THROTTLING.split(",").map(Number)
    : [1, 4];

/**
 * A narrowed run while working on one case (`PERF_RENDERERS`, `PERF_INTERACTIONS`,
 * `PERF_THROTTLING`, comma lists): its report goes to `<scenario>.partial.json` (not tracked), so
 * the full reports stay whole.
 */
export const NARROWED = [
    "PERF_RENDERERS",
    "PERF_INTERACTIONS",
    "PERF_THROTTLING",
].some((name) => process.env[name]);

/** Keeps the entries a narrowed run asks for (`PERF_RENDERERS=a,b`), or all. */
export function narrow<T>(
    variable: "PERF_RENDERERS" | "PERF_INTERACTIONS",
    entries: readonly T[],
    nameOf: (entry: T) => string,
): readonly T[] {
    const only = process.env[variable]?.split(",");
    return only
        ? entries.filter((entry) => only.includes(nameOf(entry)))
        : entries;
}

/** Whether this run is the real-GPU project (`pnpm perf:gpu`). */
export function gpuProject(): boolean {
    return test.info().project.name === "perf-gpu";
}

export async function writeReport(
    scenario: string,
    browser: Browser,
    runs: readonly PerfRun[],
    /** measurements beside the runs (hit-testing, theme repaint, load), by name */
    extras: Readonly<Record<string, unknown>> = {},
): Promise<string> {
    const gpu = await probeGpu(browser);
    const cpu = cpus();
    const report = {
        scenario,
        date: new Date().toISOString(),
        machine: {
            cpu: cpu[0]?.model ?? "unknown",
            cores: cpu.length,
            memoryGb: Math.round(totalmem() / 1024 ** 3),
            os: `${platform()} ${release()}`,
            node: process.version,
            browser: `${gpuProject() ? "chrome" : "chromium"} ${browser.version()}`,
        },
        renderer: gpu.renderer,
        gpu: gpu.gpu,
        repeats: REPEATS,
        runs,
        ...extras,
    };
    const dir = gpuProject() ? join(DATA_DIR, "gpu") : DATA_DIR;
    mkdirSync(dir, { recursive: true });
    const name = [
        scenario,
        ...(gpuProject() && !gpu.gpu ? ["software"] : []),
        ...(NARROWED ? ["partial"] : []),
        "json",
    ].join(".");
    const path = join(dir, name);
    writeFileSync(path, `${JSON.stringify(report, null, 4)}\n`);
    return path;
}
