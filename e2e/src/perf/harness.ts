// The performance harness (docs/plan.md, "Measurements"). For one page and one interaction it:
// sets the CPU throttling (CDP `Emulation.setCPUThrottlingRate`), loads the page and waits for its
// first render (`window.__pocFirstRender`), then records a Chromium trace while the interaction
// runs, between two marks. The trace gives what a person sees: every frame the browser presented,
// the frames it dropped, and where each frame's time went (script, GC, style and layout, paint,
// raster, the display compositor: `trace-reader.ts`). Beside it: the page's own frame cadence
// (requestAnimationFrame deltas, which only says the main thread was free, not that a frame was
// shown), the chart's frame probe (core, paint, React), the JS heap (CDP `Performance.getMetrics`)
// and the DOM size. Its numbers are reports, never a gate.

import type { Browser, Locator, Page } from "@playwright/test";
import { within } from "./deadline.ts";
import { INTERACTIONS, type Interaction } from "./interactions.ts";
import {
    type Distribution,
    distribution,
    readTrace,
    type TraceFrames,
} from "./trace-reader.ts";
import { startTracing } from "./tracing.ts";
import "./page-globals.ts";

export { type Distribution, distribution } from "./trace-reader.ts";

export interface PerfCase {
    /** what is measured: `fragiola`, `echarts`, `uplot`, `placeholder` */
    readonly renderer: string;
    readonly url: string;
    /** the element the interaction acts on */
    readonly target: (page: Page) => Locator;
    readonly interaction: Interaction;
    readonly durationMs: number;
    /** runs after the first render and before recording (zoom in before a pan) */
    readonly prepare?: (page: Page, target: Locator) => Promise<void>;
    /**
     * wait for a quiet main thread after the load and after `prepare` (`settle`), for pages
     * whose load goes on past the first render: 5 M and 10 M points (decision 67)
     */
    readonly settle?: boolean;
}

/** Idle periods of this length, in a row, mark a settled page. */
const SETTLED_IDLE_MS = 40;
const SETTLED_PERIODS = 3;
/** The longest wait for it: a page that never settles is measured anyway. */
const SETTLE_TIMEOUT_MS = 60_000;

/**
 * Waits until the page's main thread is quiet: three idle periods in a row of 40 ms or more
 * (the browser grants at most 50). The same test for every library: nothing of a renderer's
 * own is read. Returns the wait, ms (the timeout's when it never settled).
 */
export async function settle(page: Page): Promise<number> {
    const waiting = page.evaluate(
        ([idleMs, periods, timeoutMs]) =>
            new Promise<number>((resolve) => {
                const started = performance.now();
                let quiet = 0;
                const check = (deadline: IdleDeadline) => {
                    quiet = deadline.timeRemaining() >= idleMs ? quiet + 1 : 0;
                    const waited = performance.now() - started;
                    if (quiet >= periods || waited >= timeoutMs) {
                        resolve(Math.round(waited));
                        return;
                    }
                    requestIdleCallback(check, { timeout: 1000 });
                };
                requestIdleCallback(check, { timeout: 1000 });
            }),
        [SETTLED_IDLE_MS, SETTLED_PERIODS, SETTLE_TIMEOUT_MS] as const,
    );
    return within(
        "the wait for a quiet page",
        SETTLE_TIMEOUT_MS + 15_000,
        waiting,
    );
}

export interface PerfRun {
    readonly renderer: string;
    readonly interaction: Interaction;
    /** 1: unthrottled; 4: 4× CPU slowdown */
    readonly cpuThrottling: number;
    readonly durationMs: number;
    readonly firstRenderMs: number;
    /** the wait for a quiet main thread before recording (`PerfCase.settle`), ms */
    readonly settleMs?: number;
    /** the frames the browser presented during the interaction, from the trace */
    readonly presented: TraceFrames;
    /** the main thread's requestAnimationFrame deltas (its cadence, not presented frames) */
    readonly rafMs: Distribution;
    readonly heapMb: number;
    readonly domNodes: number;
    readonly svgNodes: number;
    /**
     * The canvas painter's gesture steps during the interaction (a big scatter, Epic F): drawn
     * from every point in view, from a sample, from the pyramid, or Epic E's before the index was
     * ready; the points a step went through on average; the last step's budget.
     */
    readonly steps?: PaintSteps;
    /**
     * The render pipeline during the interaction (Epic G): the layouts the engine ran (a viewport
     * step on a buffer layout runs none), and the painter's own stats at its end, as it reports
     * them (marks, batches, steps exact or sampled, chunks, uploads, uniform-only steps, ...).
     */
    readonly pipeline?: {
        readonly layoutRuns: number;
        readonly paintStats?: Readonly<Record<string, unknown>>;
    };
    /**
     * Per chart frame (Fragiola only): the core's view time, the canvas paint (frames that
     * painted, on a canvas chart), and the whole frame from the command to React's commit.
     */
    readonly chartFrames?: {
        readonly count: number;
        readonly coreMs: Distribution;
        readonly paintMs?: Distribution;
        readonly totalMs: Distribution;
    };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The painter's step counts (Epic F), as `PerfRun.steps` reports their change. */
export interface PaintSteps {
    readonly exact: number;
    readonly sampled: number;
    readonly pyramid: number;
    readonly fallback: number;
    /** points per exact or sampled step, on average */
    readonly pointsPerStep: number;
    readonly budget: number;
    readonly ready: boolean;
}

/** The canvas painter's step counters now, or undefined on a page without them. */
async function readSteps(page: Page) {
    return page.evaluate(() => {
        const stats = window.__pocChart?.painter?.get("paint-stats");
        if (stats?.exactSteps === undefined) return undefined;
        return {
            exact: stats.exactSteps ?? 0,
            sampled: stats.sampledSteps ?? 0,
            pyramid: stats.pyramidFrames ?? 0,
            fallback: stats.fallbackSteps ?? 0,
            points: stats.stepPointsTotal ?? 0,
            budget: stats.stepBudget ?? 0,
            ready: stats.stepsReady ?? false,
        };
    });
}

/** The engine's layout runs and the painter's stats now (Epic G). */
async function readPipeline(page: Page) {
    return page.evaluate(() => {
        const chart = window.__pocChart;
        const layoutRuns = chart?.engine.get("view-stats").layoutRuns;
        if (layoutRuns === undefined) return undefined;
        const stats = chart?.painter?.get("paint-stats");
        return {
            layoutRuns,
            ...(stats
                ? {
                      paintStats: JSON.parse(JSON.stringify(stats)) as Record<
                          string,
                          unknown
                      >,
                  }
                : {}),
        };
    });
}

/** What changed between two reads of the step counters. */
function stepsBetween(
    before: Awaited<ReturnType<typeof readSteps>>,
    after: Awaited<ReturnType<typeof readSteps>>,
): PaintSteps | undefined {
    if (!before || !after) return undefined;
    const exact = after.exact - before.exact;
    const sampled = after.sampled - before.sampled;
    const drawn = exact + sampled;
    return {
        exact,
        sampled,
        pyramid: after.pyramid - before.pyramid,
        fallback: after.fallback - before.fallback,
        pointsPerStep:
            drawn > 0 ? Math.round((after.points - before.points) / drawn) : 0,
        budget: after.budget,
        ready: after.ready,
    };
}

const START_MARK = "poc:interaction:start";
const END_MARK = "poc:interaction:end";

/** Starts recording frames and long tasks in the page. */
async function startRecording(page: Page): Promise<void> {
    await page.evaluate(() => {
        const state = {
            deltas: [] as number[],
            running: true,
        };
        (window as unknown as { __pocRecording: typeof state }).__pocRecording =
            state;
        window.__pocFrames = [];
        let last = performance.now();
        const tick = (time: number) => {
            state.deltas.push(time - last);
            last = time;
            if (state.running) {
                requestAnimationFrame(tick);
            }
        };
        requestAnimationFrame((time) => {
            last = time;
            requestAnimationFrame(tick);
        });
    });
}

async function stopRecording(page: Page) {
    return page.evaluate(() => {
        const state = (
            window as unknown as {
                __pocRecording: {
                    deltas: number[];
                    running: boolean;
                };
            }
        ).__pocRecording;
        state.running = false;
        const frames = window.__pocFrames ?? [];
        window.__pocFrames = undefined;
        return {
            deltas: state.deltas,
            chartFrames: frames,
            domNodes: document.querySelectorAll("*").length,
            svgNodes: document.querySelectorAll("svg, svg *").length,
        };
    });
}

/** Measures one case at one CPU throttling rate, on a fresh page load. */
export async function measure(
    browser: Browser,
    page: Page,
    perfCase: PerfCase,
    cpuThrottling: number,
): Promise<PerfRun> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottling });
    try {
        await page.goto(perfCase.url);
        await page.waitForFunction(
            () => window.__pocFirstRender !== undefined,
            {
                timeout: 120_000,
            },
        );
        const firstRenderMs = await page.evaluate(
            () => window.__pocFirstRender ?? 0,
        );
        const target = perfCase.target(page);
        await target.waitFor({ timeout: 120_000 });
        let settleMs = perfCase.settle ? await settle(page) : 0;
        await perfCase.prepare?.(page, target);
        if (perfCase.settle && perfCase.prepare) settleMs += await settle(page);
        // let the page settle after the load and the preparation
        await page.waitForTimeout(500);

        const stepsBefore = await readSteps(page);
        const pipelineBefore = await readPipeline(page);
        const stopTracing = await startTracing(browser);
        await startRecording(page);
        await page.evaluate((name) => performance.mark(name), START_MARK);
        await INTERACTIONS[perfCase.interaction](
            page,
            cdp,
            target,
            perfCase.durationMs,
        );
        // the last frames of the interaction
        await page.waitForTimeout(100);
        await page.evaluate((name) => performance.mark(name), END_MARK);
        const recorded = await stopRecording(page);
        const steps = stepsBetween(stepsBefore, await readSteps(page));
        const pipelineAfter = await readPipeline(page);
        const pipeline =
            pipelineBefore && pipelineAfter
                ? {
                      ...pipelineAfter,
                      layoutRuns:
                          pipelineAfter.layoutRuns - pipelineBefore.layoutRuns,
                  }
                : undefined;
        const presented = readTrace(await stopTracing(), {
            startMark: START_MARK,
            endMark: END_MARK,
        });

        const { metrics } = await cdp.send("Performance.getMetrics");
        const heap =
            metrics.find((metric) => metric.name === "JSHeapUsedSize")?.value ??
            0;
        const deltas = recorded.deltas.filter((delta) => delta > 0);
        return {
            renderer: perfCase.renderer,
            interaction: perfCase.interaction,
            cpuThrottling,
            durationMs: perfCase.durationMs,
            firstRenderMs: round(firstRenderMs),
            ...(perfCase.settle ? { settleMs } : {}),
            presented,
            rafMs: distribution(deltas),
            heapMb: round(heap / 1024 / 1024),
            domNodes: recorded.domNodes,
            svgNodes: recorded.svgNodes,
            ...(steps ? { steps } : {}),
            ...(pipeline ? { pipeline } : {}),
            ...(recorded.chartFrames.length > 0
                ? {
                      chartFrames: {
                          count: recorded.chartFrames.length,
                          coreMs: distribution(
                              recorded.chartFrames.map((frame) => frame.coreMs),
                          ),
                          ...(recorded.chartFrames.some(
                              (frame) => frame.paintMs !== undefined,
                          )
                              ? {
                                    paintMs: distribution(
                                        recorded.chartFrames.flatMap((frame) =>
                                            frame.paintMs === undefined
                                                ? []
                                                : [frame.paintMs],
                                        ),
                                    ),
                                }
                              : {}),
                          totalMs: distribution(
                              recorded.chartFrames.map(
                                  (frame) => frame.totalMs,
                              ),
                          ),
                      },
                  }
                : {}),
        };
    } finally {
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        await cdp.detach();
    }
}
