import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { PORTS } from "./src/ports.ts";

const root = join(import.meta.dirname, "..");
const perf = process.argv.includes("perf");

// Two projects: `e2e` (behaviour and contract, in CI) and `perf` (the harness, local only: its
// numbers are reports, never a gate). Both run against production builds: a dev build's React
// is far slower and would distort every number.
export default defineConfig({
    testDir: "src",
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: [["list"]],
    use: {
        ...devices["Desktop Chrome"],
        trace: "retain-on-failure",
    },
    projects: [
        {
            name: "e2e",
            testMatch: [
                "behaviour/**/*.test.ts",
                "contract/**/*.test.ts",
                "alignment/**/*.test.ts",
                "a11y/**/*.test.ts",
            ],
            fullyParallel: true,
        },
        {
            name: "perf",
            testMatch: ["perf/**/*.perf.ts"],
            fullyParallel: false,
            // one page at a time: parallel pages would share the CPU and skew the numbers
            workers: 1,
            timeout: 30 * 60_000,
        },
    ],
    workers: perf ? 1 : undefined,
    webServer: [
        {
            command: `pnpm --filter playground build && pnpm --filter playground preview --port ${PORTS.playground} --strictPort`,
            cwd: root,
            url: `http://localhost:${PORTS.playground}`,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
        },
        {
            command: `pnpm --filter baseline build && pnpm --filter baseline preview --port ${PORTS.baseline} --strictPort`,
            cwd: root,
            url: `http://localhost:${PORTS.baseline}`,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
        },
    ],
});
