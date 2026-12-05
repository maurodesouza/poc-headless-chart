// Records a Chromium trace over the whole browser (the renderer, its raster workers and the
// display compositor in the GPU process) through CDP `Tracing`, for `readTrace`. The categories
// are the few the reader needs, so the recording itself costs little; every renderer and baseline
// pays the same.
import type { Browser } from "@playwright/test";
import type { TraceEvent } from "./trace-reader.ts";

export const TRACE_CATEGORIES = [
    // main-thread tasks and their kinds, the raster tasks
    "devtools.timeline",
    "disabled-by-default-devtools.timeline",
    // BeginFrame, DrawFrame, DroppedFrame, PipelineReporter
    "disabled-by-default-devtools.timeline.frame",
    // the display compositor's draw (Display::DrawAndSwap)
    "viz",
    // the window's marks
    "blink.user_timing",
] as const;

/** Starts a trace; the returned function stops it and hands back its events. */
export async function startTracing(
    browser: Browser,
): Promise<() => Promise<TraceEvent[]>> {
    const cdp = await browser.newBrowserCDPSession();
    const events: TraceEvent[] = [];
    cdp.on("Tracing.dataCollected", (payload) => {
        for (const event of payload.value)
            events.push(event as unknown as TraceEvent);
    });
    const complete = new Promise<void>((resolve) => {
        cdp.on("Tracing.tracingComplete", () => resolve());
    });
    await cdp.send("Tracing.start", {
        traceConfig: {
            includedCategories: [...TRACE_CATEGORIES],
            recordMode: "recordAsMuchAsPossible",
        },
        transferMode: "ReportEvents",
    });
    return async () => {
        await cdp.send("Tracing.end");
        await complete;
        await cdp.detach();
        return events;
    };
}
