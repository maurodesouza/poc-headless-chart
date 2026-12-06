// One comparison run: every renderer of a scenario (the Fragiola ones and the baselines), every
// interaction, unthrottled and at 4× CPU, each repeated, in one browser, one page at a time, so
// their numbers compare (docs/plan.md, "Measurements"). A report only (AGENTS.md rule 8).
import type { Browser, Locator, Page } from "@playwright/test";
import { step, within } from "./deadline.ts";
import { measure, type PerfCase, type PerfRun } from "./harness.ts";
import type { Interaction } from "./interactions.ts";
import { narrow, REPEATS, THROTTLING } from "./report.ts";

/**
 * The longest one run may take, the load and the wait for a quiet page included (a software
 * WebGL gesture at 10 M took minutes; decision 69).
 */
const RUN_TIMEOUT_MS = 15 * 60_000;

export type Renderer = Omit<PerfCase, "interaction" | "durationMs">;

export const ALL_INTERACTIONS: readonly Interaction[] = [
    "wheel-zoom",
    "drag-pan",
    "pointer-sweep",
];

/** A Fragiola chart's plot (the element that takes the input). */
export const plotOf = (page: Page): Locator =>
    page.getByTestId("chart").locator('[data-chart-part="plot"]');

/** A baseline's chart container. */
export const chartOf = (page: Page): Locator => page.getByTestId("chart");

/** Wheel notches into the centre before a pan, so the drag has room to move. */
export function zoomInBy(notches: number) {
    return async (page: Page, target: Locator): Promise<void> => {
        const box = await target.boundingBox();
        if (!box) throw new Error("no target box");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        for (let notch = 0; notch < notches; notch++) {
            await page.mouse.wheel(0, -100);
            await page.waitForTimeout(50);
        }
    };
}

export interface Comparison {
    readonly renderers: readonly Renderer[];
    readonly interactions?: readonly Interaction[];
    readonly durationMs?: number;
    /** wheel notches before a drag pan; default 8 */
    readonly panZoomNotches?: number;
    /** wait for a quiet main thread before each run (`PerfCase.settle`, decision 67) */
    readonly settle?: boolean;
    /** runs once per throttling rate after the renderers (in-page measurements) */
    readonly extra?: (page: Page, cpuThrottling: number) => Promise<void>;
}

export async function compare(
    browser: Browser,
    page: Page,
    comparison: Comparison,
): Promise<PerfRun[]> {
    const runs: PerfRun[] = [];
    const interactions = narrow(
        "PERF_INTERACTIONS",
        comparison.interactions ?? ALL_INTERACTIONS,
        (interaction) => interaction,
    );
    const renderers = narrow(
        "PERF_RENDERERS",
        comparison.renderers,
        (renderer) => renderer.renderer,
    );
    const prepare = zoomInBy(comparison.panZoomNotches ?? 8);
    for (const cpuThrottling of THROTTLING) {
        for (const renderer of renderers) {
            for (const interaction of interactions) {
                for (let repeat = 0; repeat < REPEATS; repeat++) {
                    step(
                        `${renderer.renderer} ${interaction} ${cpuThrottling}x`,
                    );
                    runs.push(
                        await within(
                            `${renderer.renderer} ${interaction} at ${cpuThrottling}x`,
                            RUN_TIMEOUT_MS,
                            measure(
                                browser,
                                page,
                                {
                                    ...renderer,
                                    interaction,
                                    durationMs: comparison.durationMs ?? 5000,
                                    settle: comparison.settle ?? false,
                                    ...(interaction === "drag-pan" &&
                                    !renderer.prepare
                                        ? { prepare }
                                        : {}),
                                },
                                cpuThrottling,
                            ),
                        ),
                    );
                }
            }
        }
        if (comparison.extra) {
            step(`in-page measurements ${cpuThrottling}x`);
            await within(
                `the in-page measurements at ${cpuThrottling}x`,
                RUN_TIMEOUT_MS,
                comparison.extra(page, cpuThrottling),
            );
        }
    }
    return runs;
}
