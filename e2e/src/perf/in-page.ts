// Measurements taken inside a page rather than from its frames (Q2's hit-testing and theme
// repaint): the page is loaded at a CPU throttling rate, and the chart the scenario exposes
// (`window.__pocChart`) is driven directly. Reports only (AGENTS.md rule 8).
import type { Page } from "@playwright/test";
import "./page-globals.ts";
import { type Distribution, distribution } from "./harness.ts";

/** Loads `url` at `cpuThrottling`, waits for the first render, runs `measure`, resets the CPU. */
export async function inPage<T>(
    page: Page,
    url: string,
    cpuThrottling: number,
    measure: (page: Page) => Promise<T>,
): Promise<T> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottling });
    try {
        await page.goto(url);
        await page.waitForFunction(
            () => window.__pocFirstRender !== undefined,
            {
                timeout: 120_000,
            },
        );
        await page.waitForTimeout(300);
        return await measure(page);
    } finally {
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        await cdp.detach();
    }
}

export interface HitTestReport {
    /**
     * the first query after a view change, which builds the index (the pixel grid per view for
     * other marks); a big scatter's data-space index is built in idle time after the first frame
     * (Epic E): the harness waits for `hit-ready` first, and the load runs report when it is
     */
    readonly firstMs: number;
    /** each later `hover-at` (the hit test and the hover's commit to the engine), ms */
    readonly perMoveMs: Distribution;
    readonly moves: number;
}

/**
 * The cost of a pointer move's hit test: `engine.run("hover-at")` at pseudo-random points over
 * the plot, timed one by one (`performance.now()` has a coarse resolution: the distribution is
 * read with that in mind, and the mean is also given by the batch).
 */
export async function hitTest(page: Page, moves = 500): Promise<HitTestReport> {
    // until the deferred index is built, a hit test answers nothing (and costs nothing)
    await page.waitForFunction(
        () => window.__pocChart?.engine.is("hit-ready") ?? true,
        undefined,
        { timeout: 120_000, polling: 50 },
    );
    const result = await page.evaluate((count) => {
        const chart = window.__pocChart;
        if (!chart) throw new Error("the scenario exposes no chart");
        const plot = document
            .querySelector('[data-chart-part="plot"]')
            ?.getBoundingClientRect();
        if (!plot) throw new Error("no plot");
        let seed = 7;
        const next = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const at = () => ({
            x: 60 + next() * (plot.width - 80),
            y: 45 + next() * (plot.height - 80),
        });
        const started = performance.now();
        chart.engine.run("hover-at", at());
        const firstMs = performance.now() - started;
        const times: number[] = [];
        for (let i = 0; i < count; i++) {
            const point = at();
            const start = performance.now();
            chart.engine.run("hover-at", point);
            times.push(performance.now() - start);
        }
        chart.engine.run("clear-hover");
        return { firstMs, times };
    }, moves);
    return {
        firstMs: Math.round(result.firstMs * 100) / 100,
        perMoveMs: distribution(result.times),
        moves,
    };
}

export interface ThemeRepaintReport {
    /** reading the tokens again (one computed style read) */
    readonly tokenMs: Distribution;
    /** the repaint with the new tokens */
    readonly paintMs: Distribution;
    /** from the attribute change to the repaint's end (the observer, the next frame, the paint) */
    readonly totalMs: Distribution;
    readonly switches: number;
}

/** Switches `data-theme` on <html> back and forth, timing the canvas' repaint from the tokens. */
export async function themeRepaint(
    page: Page,
    switches = 10,
): Promise<ThemeRepaintReport> {
    const samples = await page.evaluate(async (count) => {
        const painter = window.__pocChart?.painter;
        if (!painter) throw new Error("the scenario exposes no painter");
        const root = document.documentElement;
        const result: { tokenMs: number; paintMs: number; totalMs: number }[] =
            [];
        for (let i = 0; i < count; i++) {
            const before = painter.get("paint-stats").paints;
            const started = performance.now();
            root.dataset.theme = i % 2 === 0 ? "dark" : "light";
            while (painter.get("paint-stats").paints === before) {
                await new Promise((resolve) => requestAnimationFrame(resolve));
            }
            const stats = painter.get("paint-stats");
            result.push({
                tokenMs: stats.tokenMs,
                paintMs: stats.paintMs,
                totalMs: performance.now() - started,
            });
        }
        delete root.dataset.theme;
        return result;
    }, switches);
    return {
        tokenMs: distribution(samples.map((sample) => sample.tokenMs)),
        paintMs: distribution(samples.map((sample) => sample.paintMs)),
        totalMs: distribution(samples.map((sample) => sample.totalMs)),
        switches,
    };
}
