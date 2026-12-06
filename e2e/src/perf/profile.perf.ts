// The load, zoom and pan profile of `scatter-5m` and `scatter-10m` (Epic E, #26): where the main
// thread's time goes on every Fragiola renderer and on the baselines, from a V8 CPU profile (CDP
// `Profiler`) of three phases on one page: the load (navigation to the first render and the
// settling after it), a wheel zoom and a drag pan (3 s each). Beside each profile: the page's own
// `poc:*` measures (the dataset, the ingestion, the upload) and the chart's frame samples. What the
// main thread does is the same on any GPU, so this runs headless (`pnpm perf:profile`, against a
// build that keeps its names: `vite build --mode profile`). A report only:
// docs/reports/data/profile/<scenario>.json, never a gate (AGENTS.md rule 8).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Page, test } from "@playwright/test";
import "./page-globals.ts";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, plotOf, zoomInBy } from "./compare.ts";
import { type CpuProfile, summarizeProfile } from "./cpu-profile.ts";
import { probeGpu } from "./gpu.ts";
import { distribution } from "./harness.ts";
import { INTERACTIONS } from "./interactions.ts";
import { DATA_DIR, narrow } from "./report.ts";

const PHASE_MS = 3000;

const SCENARIOS = (
    process.env.PERF_PROFILE_SCENARIOS ?? "scatter-5m,scatter-10m"
).split(",");

async function pageMeasures(page: Page) {
    return page.evaluate(() =>
        performance
            .getEntriesByType("measure")
            .filter((entry) => entry.name.startsWith("poc:"))
            .map((entry) => ({
                name: entry.name,
                startMs: Math.round(entry.startTime * 100) / 100,
                ms: Math.round(entry.duration * 100) / 100,
            })),
    );
}

test("profile: scatter-5m and scatter-10m, load, zoom and pan", async ({
    page,
    browser,
}) => {
    test.skip(
        !process.env.PERF_PROFILE,
        "the profile runs with `pnpm perf:profile` (PERF_PROFILE=1)",
    );
    test.setTimeout(60 * 60_000);
    const gpu = await probeGpu(browser);
    for (const scenario of SCENARIOS) {
        const renderers = narrow(
            "PERF_RENDERERS",
            [
                {
                    renderer: "fragiola-webgl",
                    url: `${PLAYGROUND}/${scenario}?renderer=webgl`,
                    target: plotOf,
                },
                {
                    renderer: "fragiola-canvas",
                    url: `${PLAYGROUND}/${scenario}?renderer=canvas`,
                    target: plotOf,
                },
                {
                    renderer: "fragiola-worker",
                    url: `${PLAYGROUND}/${scenario}?renderer=worker`,
                    target: plotOf,
                },
                {
                    renderer: "echarts-gl",
                    url: `${BASELINE}/echarts-gl/${scenario}`,
                    target: chartOf,
                },
                {
                    renderer: "echarts",
                    url: `${BASELINE}/echarts/${scenario}`,
                    target: chartOf,
                },
            ],
            (entry) => entry.renderer,
        );
        const results: Record<string, unknown>[] = [];
        for (const { renderer, url, target: targetOf } of renderers) {
            const cdp = await page.context().newCDPSession(page);
            await cdp.send("Profiler.enable");
            await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
            const profiled = async (work: () => Promise<void>) => {
                await cdp.send("Profiler.start");
                await work();
                const { profile } = await cdp.send("Profiler.stop");
                return summarizeProfile(profile as unknown as CpuProfile);
            };
            const load = await profiled(async () => {
                await page.goto(url, { waitUntil: "commit" });
                await page.waitForFunction(
                    () => window.__pocFirstRender !== undefined,
                    undefined,
                    { timeout: 300_000 },
                );
                // the work the first render left for later (indexes, uploads, the full frame)
                await page.waitForTimeout(2000);
            });
            const firstRenderMs = await page.evaluate(
                () => window.__pocFirstRender ?? 0,
            );
            const target = targetOf(page);
            await target.waitFor({ timeout: 120_000 });
            const phase = async (
                interaction: "wheel-zoom" | "drag-pan",
            ): Promise<Record<string, unknown>> => {
                await page.evaluate(() => {
                    window.__pocFrames = [];
                });
                const summary = await profiled(async () => {
                    await INTERACTIONS[interaction](
                        page,
                        cdp,
                        target,
                        PHASE_MS,
                    );
                    await page.waitForTimeout(300);
                });
                const frames = await page.evaluate(() => {
                    const all = window.__pocFrames ?? [];
                    window.__pocFrames = undefined;
                    return all;
                });
                return {
                    ...summary,
                    ...(frames.length > 0
                        ? {
                              chartFrames: {
                                  count: frames.length,
                                  coreMs: distribution(
                                      frames.map((frame) => frame.coreMs),
                                  ),
                                  paintMs: distribution(
                                      frames.flatMap((frame) =>
                                          frame.paintMs === undefined
                                              ? []
                                              : [frame.paintMs],
                                      ),
                                  ),
                                  totalMs: distribution(
                                      frames.map((frame) => frame.totalMs),
                                  ),
                              },
                          }
                        : {}),
                };
            };
            const zoom = await phase("wheel-zoom");
            await zoomInBy(8)(page, target);
            await page.waitForTimeout(500);
            const pan = await phase("drag-pan");
            results.push({
                renderer,
                firstRenderMs: Math.round(firstRenderMs * 100) / 100,
                measures: await pageMeasures(page),
                load,
                zoom,
                pan,
            });
            await cdp.detach();
            await page.goto("about:blank");
        }
        const dir = join(DATA_DIR, "profile");
        mkdirSync(dir, { recursive: true });
        writeFileSync(
            join(dir, `${scenario}.json`),
            `${JSON.stringify(
                {
                    scenario,
                    date: new Date().toISOString(),
                    browser: `chromium ${browser.version()}`,
                    ...gpu,
                    phaseMs: PHASE_MS,
                    results,
                },
                null,
                4,
            )}\n`,
        );
    }
});
