// The performance harness (docs/plan.md, "Measurements"). For one page and one interaction it:
// sets the CPU throttling (CDP `Emulation.setCPUThrottlingRate`), loads the page and waits for its
// first render (`window.__pocFirstRender`), records every frame's time (requestAnimationFrame
// deltas) and the long tasks (`PerformanceObserver`) while the interaction runs, and reads the JS
// heap (CDP `Performance.getMetrics`) and the DOM size. Its numbers are reports, never a gate.
import type { Locator, Page } from "@playwright/test";
import { INTERACTIONS, type Interaction } from "./interactions.ts";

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
}

export interface Distribution {
    readonly p50: number;
    readonly p95: number;
    readonly max: number;
}

export interface PerfRun {
    readonly renderer: string;
    readonly interaction: Interaction;
    /** 1: unthrottled; 4: 4× CPU slowdown */
    readonly cpuThrottling: number;
    readonly durationMs: number;
    readonly firstRenderMs: number;
    readonly frames: number;
    readonly frameMs: Distribution;
    /** frames missed against 60 Hz: each delta counts its whole extra 16.7 ms periods */
    readonly droppedFrames: number;
    readonly longTasks: number;
    readonly longTaskMs: number;
    readonly heapMb: number;
    readonly domNodes: number;
    readonly svgNodes: number;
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

const FRAME_MS = 1000 / 60;

function quantile(sorted: readonly number[], q: number): number {
    if (sorted.length === 0) {
        return 0;
    }
    const index = Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1);
    return sorted[Math.max(0, index)] ?? 0;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function distribution(values: readonly number[]): Distribution {
    const sorted = [...values].sort((a, b) => a - b);
    return {
        p50: round(quantile(sorted, 0.5)),
        p95: round(quantile(sorted, 0.95)),
        max: round(sorted.at(-1) ?? 0),
    };
}

/** Frames missed at 60 Hz, from the frame deltas. */
export function droppedFrames(deltas: readonly number[]): number {
    return deltas.reduce(
        (sum, delta) => sum + Math.max(0, Math.round(delta / FRAME_MS) - 1),
        0,
    );
}

/** Starts recording frames and long tasks in the page. */
async function startRecording(page: Page): Promise<void> {
    await page.evaluate(() => {
        const state = {
            deltas: [] as number[],
            longTasks: [] as number[],
            running: true,
            observer: undefined as PerformanceObserver | undefined,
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
        try {
            state.observer = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    state.longTasks.push(entry.duration);
                }
            });
            state.observer.observe({ type: "longtask", buffered: false });
        } catch {
            // no long task support: the count stays 0
        }
    });
}

async function stopRecording(page: Page) {
    return page.evaluate(() => {
        const state = (
            window as unknown as {
                __pocRecording: {
                    deltas: number[];
                    longTasks: number[];
                    running: boolean;
                    observer?: PerformanceObserver;
                };
            }
        ).__pocRecording;
        state.running = false;
        state.observer?.disconnect();
        const frames = window.__pocFrames ?? [];
        window.__pocFrames = undefined;
        return {
            deltas: state.deltas,
            longTasks: state.longTasks,
            chartFrames: frames,
            domNodes: document.querySelectorAll("*").length,
            svgNodes: document.querySelectorAll("svg, svg *").length,
        };
    });
}

/** Measures one case at one CPU throttling rate, on a fresh page load. */
export async function measure(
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
        await target.waitFor();
        await perfCase.prepare?.(page, target);
        // let the page settle after the load and the preparation
        await page.waitForTimeout(500);

        await startRecording(page);
        await INTERACTIONS[perfCase.interaction](
            page,
            target,
            perfCase.durationMs,
        );
        // the last frames of the interaction
        await page.waitForTimeout(100);
        const recorded = await stopRecording(page);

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
            frames: deltas.length,
            frameMs: distribution(deltas),
            droppedFrames: droppedFrames(deltas),
            longTasks: recorded.longTasks.length,
            longTaskMs: round(
                recorded.longTasks.reduce((sum, value) => sum + value, 0),
            ),
            heapMb: round(heap / 1024 / 1024),
            domNodes: recorded.domNodes,
            svgNodes: recorded.svgNodes,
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
