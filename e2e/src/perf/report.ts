// Writes the harness's runs to docs/reports/data/<scenario>.json, with the machine they ran on
// (numbers only compare within one machine and one run: docs/plan.md, "Measurements").
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { join } from "node:path";
import type { Browser } from "@playwright/test";
import type { PerfRun } from "./harness.ts";

const dataDir = join(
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
export const THROTTLING = [1, 4] as const;

export function writeReport(
    scenario: string,
    browser: Browser,
    runs: readonly PerfRun[],
    /** measurements beside the runs (hit-testing, theme repaint), by name */
    extras: Readonly<Record<string, unknown>> = {},
): string {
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
            browser: `chromium ${browser.version()}`,
        },
        repeats: REPEATS,
        runs,
        ...extras,
    };
    mkdirSync(dataDir, { recursive: true });
    const path = join(dataDir, `${scenario}.json`);
    writeFileSync(path, `${JSON.stringify(report, null, 4)}\n`);
    return path;
}
