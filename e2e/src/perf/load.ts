// The load metrics (Epic E, #26), the same for Fragiola and the baselines: from the navigation,
// the first frame with points on screen, the frame with every point drawn, and the time to
// interactive: the first pointer move the page answers within a frame. The pages mark the first
// two (`__pocFirstPoints`, `__pocFullyDrawn`: the playground from its painter, the baseline from
// ECharts' first `rendered` and its `finished`); interactive is measured from outside: once points
// are visible the harness moves the pointer over the chart every 50 ms, and a script added before
// the page's own records, for each move, how long until the frame after the one that handled it
// began (the move's own work, the hover's included, falls in between). A move answered within 50
// ms (RAIL's input budget: a frame and its slack) marks the page interactive at the move's time.
// Fragiola's pages also mark when the hit test is ready (`__pocHitReady`: its deferred index). A
// report only (AGENTS.md rule 8).
import type { Locator, Page } from "@playwright/test";
import type { Renderer } from "./compare.ts";
import { step, within } from "./deadline.ts";
import { narrow, REPEATS, THROTTLING } from "./report.ts";

/** A move answered within this (input to the next frame after its own) counts as interactive. */
export const INTERACTIVE_MS = 50;
/** How long the harness waits for each mark before it gives up (null). */
const LOAD_TIMEOUT_MS = 120_000;
/** One load run's whole budget: its marks and the pointer moves (decision 69). */
const LOAD_RUN_TIMEOUT_MS = 8 * 60_000;

export interface LoadRun {
    readonly renderer: string;
    readonly cpuThrottling: number;
    /** the probe's first render (Q7's "first render"), ms from navigation */
    readonly firstRenderMs: number | null;
    readonly firstPointsMs: number | null;
    readonly fullyDrawnMs: number | null;
    readonly interactiveMs: number | null;
    /** Fragiola only: the hit test's deferred index built */
    readonly hitReadyMs?: number | null;
    /**
     * Fragiola only: the later of `interactiveMs` and `hitReadyMs`, when a move gets a hover that
     * can find a point (before `hit-ready` a move is answered with nothing, at no cost, while
     * ECharts hit-tests it). The report compares this one with the baselines' `interactiveMs`.
     */
    readonly hoverInteractiveMs?: number | null;
    /** the page's own measures: `poc:dataset`, `poc:ingest`, `poc:prepare` */
    readonly measures: readonly {
        readonly name: string;
        readonly startMs: number;
        readonly ms: number;
    }[];
    /** main-thread tasks of 50 ms or more from the navigation to the end of the run */
    readonly longTasks: { readonly count: number; readonly totalMs: number };
}

interface PageLoad {
    inputs: { at: number; ms: number }[];
    longTasks: { start: number; ms: number }[];
}

declare global {
    interface Window {
        __pocLoad?: PageLoad;
        __pocFirstPoints?: number;
        __pocFullyDrawn?: number;
        __pocHitReady?: number;
    }
}

/** Runs in the page before its own scripts: records each pointer move's answer and long tasks. */
function recordLoad() {
    const load: PageLoad = { inputs: [], longTasks: [] };
    window.__pocLoad = load;
    addEventListener(
        "pointermove",
        (event) => {
            const at = event.timeStamp;
            // the frame after the one that handles the move: its work (the hover) is done by then
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    load.inputs.push({ at, ms: performance.now() - at });
                }),
            );
        },
        { capture: true, passive: true },
    );
    try {
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                load.longTasks.push({
                    start: entry.startTime,
                    ms: entry.duration,
                });
            }
        }).observe({ type: "longtask", buffered: true });
    } catch {
        // no long task timing: the count stays empty
    }
}

const round = (value: number | undefined | null) =>
    value === undefined || value === null
        ? null
        : Math.round(value * 100) / 100;

/** Loads one renderer's page on a fresh tab and reads its load marks. */
export async function measureLoad(
    page: Page,
    renderer: Renderer,
    cpuThrottling: number,
): Promise<LoadRun> {
    // a tab of its own: the recording script must not stay on the interaction runs' page
    const tab = await page.context().newPage();
    const cdp = await tab.context().newCDPSession(tab);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottling });
    try {
        await tab.addInitScript(recordLoad);
        await tab.goto(renderer.url, { waitUntil: "commit" });
        const mark = async (
            name: "__pocFirstPoints" | "__pocFullyDrawn" | "__pocHitReady",
            timeout = LOAD_TIMEOUT_MS,
        ) =>
            tab
                .waitForFunction((key) => window[key] !== undefined, name, {
                    timeout,
                    polling: 50,
                })
                .then(() => tab.evaluate((key) => window[key], name))
                .catch(() => undefined);
        const firstPoints = await mark("__pocFirstPoints");
        let interactive: number | undefined;
        if (firstPoints !== undefined) {
            const target: Locator = renderer.target(tab);
            const box = await target.boundingBox().catch(() => null);
            if (box) {
                const cx = box.x + box.width / 2;
                const cy = box.y + box.height / 2;
                const started = Date.now();
                let step = 0;
                while (Date.now() - started < LOAD_TIMEOUT_MS) {
                    // sent without waiting, as a hand moves while the page is busy
                    void cdp
                        .send("Input.dispatchMouseEvent", {
                            type: "mouseMoved",
                            x: cx + (step % 2 === 0 ? 6 : -6),
                            y: cy + ((step >> 1) % 2 === 0 ? 4 : -4),
                        })
                        .catch(() => undefined);
                    step += 1;
                    await new Promise((resolve) => setTimeout(resolve, 50));
                    interactive = await tab
                        .evaluate(
                            (limit) =>
                                window.__pocLoad?.inputs.find(
                                    (input) => input.ms <= limit,
                                )?.at,
                            INTERACTIVE_MS,
                        )
                        .catch(() => undefined);
                    if (interactive !== undefined) break;
                }
            }
        }
        const fullyDrawn = await mark("__pocFullyDrawn");
        const fragiola = renderer.renderer.startsWith("fragiola");
        const hitReady = fragiola ? await mark("__pocHitReady") : undefined;
        const page = await tab.evaluate(() => ({
            firstRender: window.__pocFirstRender,
            longTasks: window.__pocLoad?.longTasks ?? [],
            measures: performance
                .getEntriesByType("measure")
                .filter((entry) => entry.name.startsWith("poc:"))
                .map((entry) => ({
                    name: entry.name,
                    startMs: Math.round(entry.startTime * 100) / 100,
                    ms: Math.round(entry.duration * 100) / 100,
                })),
        }));
        return {
            renderer: renderer.renderer,
            cpuThrottling,
            firstRenderMs: round(page.firstRender),
            firstPointsMs: round(firstPoints),
            fullyDrawnMs: round(fullyDrawn),
            interactiveMs: round(interactive),
            ...(fragiola
                ? {
                      hitReadyMs: round(hitReady),
                      hoverInteractiveMs:
                          interactive === undefined || hitReady === undefined
                              ? null
                              : round(Math.max(interactive, hitReady)),
                  }
                : {}),
            measures: page.measures,
            longTasks: {
                count: page.longTasks.length,
                totalMs:
                    round(
                        page.longTasks.reduce((sum, task) => sum + task.ms, 0),
                    ) ?? 0,
            },
        };
    } finally {
        await cdp
            .send("Emulation.setCPUThrottlingRate", { rate: 1 })
            .catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await tab.close();
    }
}

/**
 * The load of every renderer, unthrottled and at 4×, each repeated (`PERF_REPEATS`); skipped
 * when `PERF_INTERACTIONS` narrows the run and does not name `load`.
 */
export async function compareLoads(
    page: Page,
    renderers: readonly Renderer[],
): Promise<LoadRun[]> {
    const only = process.env.PERF_INTERACTIONS?.split(",");
    if (only && !only.includes("load")) return [];
    const runs: LoadRun[] = [];
    for (const cpuThrottling of THROTTLING) {
        for (const renderer of narrow(
            "PERF_RENDERERS",
            renderers,
            (entry) => entry.renderer,
        )) {
            for (let repeat = 0; repeat < REPEATS; repeat++) {
                step(`${renderer.renderer} load ${cpuThrottling}x`);
                runs.push(
                    await within(
                        `${renderer.renderer} load at ${cpuThrottling}x`,
                        LOAD_RUN_TIMEOUT_MS,
                        measureLoad(page, renderer, cpuThrottling),
                    ),
                );
            }
        }
    }
    return runs;
}
