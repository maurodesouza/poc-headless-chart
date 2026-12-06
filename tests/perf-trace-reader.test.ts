import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readTrace, type TraceEvent } from "../e2e/src/perf/trace-reader.ts";

const WINDOW = {
    startMark: "poc:interaction:start",
    endMark: "poc:interaction:end",
};

// A trace recorded by the harness's categories in the pinned Playwright's Chromium (159) during
// a 0.6 s wheel zoom on `scatter-300k`, trimmed to the events the reader uses. If Chromium renames
// its frame events, this test fails first: record a new fixture and update the reader.
const recorded = JSON.parse(
    readFileSync(
        join(import.meta.dirname, "fixtures", "chromium-159-trace.json"),
        "utf8",
    ),
) as TraceEvent[];

const PID = 1;
const MAIN = 10;
const COMPOSITOR = 11;
const RASTER = 12;
const GPU_PID = 2;

const mark = (name: string, ts: number): TraceEvent => ({
    name,
    cat: "blink.user_timing",
    ph: "R",
    ts,
    pid: PID,
    tid: MAIN,
});
const draw = (ts: number): TraceEvent => ({
    name: "DrawFrame",
    cat: "disabled-by-default-devtools.timeline.frame",
    ph: "I",
    ts,
    pid: PID,
    tid: COMPOSITOR,
});
const slice = (
    name: string,
    ts: number,
    dur: number,
    tid = MAIN,
    pid = PID,
): TraceEvent => ({ name, ph: "X", ts, dur, pid, tid });

describe("readTrace", () => {
    it("reads the presented frames of a recorded Chromium trace", () => {
        const frames = readTrace(recorded, WINDOW);
        expect(frames.presented).toBe(37);
        expect(frames.droppedFrames).toBe(1);
        expect(frames.frameMs.p50).toBeCloseTo(16.67, 1);
        expect(frames.missedVsyncs).toBe(3);
        expect(frames.worstFrames[0]?.ms).toBeCloseTo(67.35, 1);
        // every kind of work the reader knows shows up in a real zoom
        for (const key of ["script", "paint", "raster", "gpu"] as const) {
            expect(frames.splitTotalMs[key]).toBeGreaterThan(0);
        }
    });

    it("splits each frame's main-thread time by kind, children counted once", () => {
        const events: TraceEvent[] = [
            mark("start", 0),
            draw(1_000),
            // frame 2 (1 ms, 20 ms]: a 15 ms task: 10 ms of script holding 2 ms of GC, 1 ms of layout
            slice("RunTask", 2_000, 15_000),
            slice("FireAnimationFrame", 2_500, 10_000),
            slice("v8.callFunction", 2_600, 9_000),
            slice("MinorGC", 3_000, 2_000),
            slice("Layout", 13_000, 1_000),
            slice("RasterTask", 16_000, 3_000, RASTER),
            slice("Display::DrawAndSwap", 19_000, 500, 1, GPU_PID),
            draw(20_000),
            // frame 3 (20 ms, 70 ms]: one long task of 60 ms
            slice("RunTask", 21_000, 60_000),
            slice("FunctionCall", 22_000, 50_000),
            draw(70_000),
            mark("end", 90_000),
        ];
        const frames = readTrace(events, {
            startMark: "start",
            endMark: "end",
        });
        expect(frames.presented).toBe(3);
        expect(frames.frameMs.max).toBe(50);
        expect(frames.missedVsyncs).toBe(2);
        expect(frames.longTasks).toEqual({ count: 1, totalMs: 60 });
        const [slowest, other] = frames.worstFrames;
        expect(slowest).toMatchObject({ ms: 50, script: 50, otherMain: 10 });
        expect(other).toMatchObject({
            ms: 19,
            script: 8,
            gc: 2,
            styleLayout: 1,
            otherMain: 4,
            raster: 3,
            gpu: 0.5,
        });
        expect(frames.splitTotalMs.script).toBe(58);
    });

    it("counts dropped frames from the frame reporter", () => {
        const reporter = (state: string, ts: number): TraceEvent => ({
            name: "PipelineReporter",
            ph: "b",
            ts,
            pid: PID,
            tid: COMPOSITOR,
            args: { frame_reporter: { state } },
        });
        const frames = readTrace(
            [
                mark("start", 0),
                reporter("STATE_DROPPED", 10),
                reporter("STATE_PRESENTED_ALL", 20),
                reporter("STATE_DROPPED", 30),
                reporter("STATE_DROPPED", 200),
                mark("end", 100),
            ],
            { startMark: "start", endMark: "end" },
        );
        expect(frames.droppedFrames).toBe(2);
        expect(frames.presented).toBe(0);
    });

    it("says when the marks are missing", () => {
        expect(() => readTrace([], WINDOW)).toThrow(/marks/);
    });
});
