// Q5's measurements (docs/plan.md): what the model API costs per gesture step on `line-1m`, with
// every listener the chart has attached (the engine, the React root, the frame probe), against
// the 16.7 ms frame; and the data path of `live-feed` (each tick's `data.set`, and the view it
// invalidates). A report only: docs/reports/data/model-api.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import "./page-globals.ts";
import { PLAYGROUND } from "../ports.ts";
import { distribution } from "./harness.ts";
import { inPage } from "./in-page.ts";
import { THROTTLING, writeReport } from "./report.ts";

const STEPS = 2000;

test("perf: the model API per gesture step, and the live feed's data path", async ({
    page,
    browser,
}) => {
    test.setTimeout(20 * 60_000);
    const steps: Record<string, unknown> = {};
    const feed: Record<string, unknown> = {};
    for (const cpuThrottling of THROTTLING) {
        steps[`${cpuThrottling}x`] = await inPage(
            page,
            `${PLAYGROUND}/line-1m`,
            cpuThrottling,
            (p) =>
                p.evaluate((count) => {
                    const model = window.__pocChart?.model;
                    if (!model)
                        throw new Error("the scenario exposes no model");
                    const extent: [number, number] = [
                        Date.UTC(2025, 0, 1),
                        Date.UTC(2025, 0, 1) + 999_999 * 60_000,
                    ];
                    const span = extent[1] - extent[0];
                    const domain = (i: number): [number, number] => {
                        const share = 0.2 + (i % 50) / 100;
                        const start = extent[0] + span * 0.1 * ((i % 7) / 7);
                        return [start, start + span * share];
                    };
                    /** the mean of `count` calls, ms (one by one, `performance.now` is too coarse) */
                    const mean = (call: (i: number) => void) => {
                        const started = performance.now();
                        for (let i = 0; i < count; i++) call(i);
                        return (performance.now() - started) / count;
                    };
                    const listeners = { model: 0 };
                    const stop = model.subscribe(() => {
                        listeners.model += 1;
                    });
                    const result = {
                        // the command alone: validation, middleware, the reducer, no commit
                        checkMs: mean((i) =>
                            model.check("viewport.zoom", {
                                axisId: "time",
                                domain: domain(i),
                            }),
                        ),
                        // a transient step as a wheel sends it: commit, event, every listener
                        runMs: mean((i) =>
                            model.run(
                                "viewport.zoom",
                                { axisId: "time", domain: domain(i) },
                                { transient: true },
                            ),
                        ),
                        // the same step as untrusted JSON (the envelope and payload validated)
                        dispatchMs: mean((i) =>
                            model.dispatch(
                                {
                                    command: "viewport.zoom",
                                    payload: {
                                        axisId: "time",
                                        domain: domain(i),
                                    },
                                },
                                { transient: true },
                            ),
                        ),
                        // a pass-through middleware more, as an app's veto would add
                        runWithMiddlewareMs: (() => {
                            const off = model.use((_context, next) => next());
                            const value = mean((i) =>
                                model.run(
                                    "viewport.zoom",
                                    { axisId: "time", domain: domain(i) },
                                    { transient: true },
                                ),
                            );
                            off();
                            return value;
                        })(),
                        steps: count,
                    };
                    stop();
                    return { ...result, events: listeners.model };
                }, STEPS),
        );
        feed[`${cpuThrottling}x`] = await inPage(
            page,
            `${PLAYGROUND}/live-feed`,
            cpuThrottling,
            async (p) => {
                await p.evaluate(() => {
                    const stats = window.__pocFeed;
                    if (stats) {
                        stats.setMs.length = 0;
                        stats.viewMs.length = 0;
                    }
                });
                await p.waitForTimeout(5000);
                const stats = await p.evaluate(() => window.__pocFeed);
                if (!stats) throw new Error("the feed exposes no stats");
                return {
                    ticks: stats.setMs.length,
                    setMs: distribution(stats.setMs),
                    viewMs: distribution(stats.viewMs),
                };
            },
        );
    }
    writeReport("model-api", browser, [], {
        gestureStep: steps,
        liveFeed: feed,
    });
});
