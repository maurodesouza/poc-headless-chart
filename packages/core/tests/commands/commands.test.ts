import { describe, expect, it } from "vitest";
import type { CommandEvent } from "../../src/model/create-chart-model.ts";
import { createChartModel, veto } from "../../src/model/create-chart-model.ts";
import { createFixture, DOCUMENT } from "../fixtures/chart.ts";

describe("series commands", () => {
    it("hide, show and toggle, with not_found for an unknown series", () => {
        const model = createChartModel(DOCUMENT);
        expect(model.run("series.hide", { seriesId: "a" })).toEqual({
            ok: true,
            value: { seriesId: "a", hidden: true },
        });
        expect(model.run("series.toggle", { seriesId: "a" })).toEqual({
            ok: true,
            value: { seriesId: "a", hidden: false },
        });
        expect(model.run("series.show", { seriesId: "a" }).ok).toBe(true);
        const missing = model.run("series.hide", { seriesId: "z" });
        expect(!missing.ok && missing.error).toMatchObject({
            code: "not_found",
            path: "/seriesId",
        });
    });

    it("hiding the focused point's series blurs it", () => {
        const model = createChartModel(DOCUMENT);
        model.run("point.focus", { seriesId: "a", index: 3 });
        model.run("series.hide", { seriesId: "b" });
        expect(model.get("focused-point")).toEqual({ seriesId: "a", index: 3 });
        model.run("series.hide", { seriesId: "a" });
        expect(model.get("focused-point")).toBeNull();
    });
});

describe("viewport commands", () => {
    it("zooms to a domain and by a factor around a value", () => {
        const { model } = createFixture();
        expect(
            model.run("viewport.zoom", {
                axisId: "x",
                domain: [100_000, 300_000],
            }),
        ).toEqual({
            ok: true,
            value: { axisId: "x", domain: [100_000, 300_000] },
        });
        const zoomed = model.run("viewport.zoom", {
            axisId: "x",
            factor: 0.5,
            around: 200_000,
        });
        expect(zoomed.ok && zoomed.value.domain).toEqual([150_000, 250_000]);
    });

    it("cannot go past the data extent: shifted in, and the whole extent resets", () => {
        const { model } = createFixture();
        const shifted = model.run("viewport.zoom", {
            axisId: "x",
            domain: [-50_000, 50_000],
        });
        expect(shifted.ok && shifted.value.domain).toEqual([0, 100_000]);
        const whole = model.run("viewport.zoom", {
            axisId: "x",
            domain: [-1, 2_000_000],
        });
        expect(whole.ok && whole.value.domain).toBeNull();
        expect(model.is("viewport-zoomed", { axisId: "x" })).toBe(false);
        // zooming out by a factor from the whole extent stays reset
        const out = model.run("viewport.zoom", {
            axisId: "x",
            factor: 2,
            around: 500_000,
        });
        expect(out.ok && out.value.domain).toBeNull();
    });

    it("refuses a span below the minimum, a band axis, an unknown axis, an empty domain", () => {
        const { model } = createFixture();
        // extent 999 000 ms: the default minimum span is ~1 ms
        const tiny = model.run("viewport.zoom", {
            axisId: "x",
            domain: [1000, 1000.5],
        });
        expect(!tiny.ok && tiny.error.code).toBe("refused");
        const empty = model.run("viewport.zoom", {
            axisId: "x",
            domain: [5, 5],
        });
        expect(!empty.ok && empty.error.code).toBe("refused");
        const unknown = model.run("viewport.zoom", {
            axisId: "q",
            domain: [0, 1],
        });
        expect(!unknown.ok && unknown.error.code).toBe("not_found");
        const band = createChartModel({
            version: 1,
            axes: [
                { id: "x", dimension: "x", scale: "band", categories: ["a"] },
                {
                    id: "y",
                    dimension: "y",
                    scale: "linear",
                    minSpan: 5,
                    extent: [0, 100],
                },
            ],
            series: [],
        });
        const refused = band.run("viewport.zoom", {
            axisId: "x",
            domain: [0, 1],
        });
        expect(!refused.ok && refused.error.code).toBe("refused");
        // an axis' own minSpan
        const below = band.run("viewport.zoom", {
            axisId: "y",
            domain: [10, 14],
        });
        expect(!below.ok && below.error.code).toBe("refused");
        expect(
            band.run("viewport.zoom", { axisId: "y", domain: [10, 15] }).ok,
        ).toBe(true);
    });

    it("pans a zoomed axis, stopping at the extent's ends; an unzoomed axis does not move", () => {
        const { model } = createFixture();
        const still = model.run("viewport.pan", { axisId: "x", by: 1000 });
        expect(still.ok && still.value.domain).toBeNull();
        model.run("viewport.zoom", { axisId: "x", domain: [100_000, 200_000] });
        const panned = model.run("viewport.pan", { axisId: "x", by: 50_000 });
        expect(panned.ok && panned.value.domain).toEqual([150_000, 250_000]);
        const end = model.run("viewport.pan", { axisId: "x", by: 10_000_000 });
        expect(end.ok && end.value.domain).toEqual([899_000, 999_000]);
    });

    it("resets one axis or all", () => {
        const { model } = createFixture();
        model.run("viewport.zoom", { axisId: "x", domain: [0, 10_000] });
        model.run("viewport.zoom", { axisId: "y", domain: [0, 5] });
        expect(model.run("viewport.reset", { axisId: "y" })).toEqual({
            ok: true,
            value: { axisIds: ["y"] },
        });
        expect(model.get("viewport")).toEqual({ x: [0, 10_000] });
        model.run("viewport.reset", {});
        expect(model.get("viewport")).toEqual({});
    });
});

describe("brush, selection and point commands", () => {
    it("sets the brush ascending and clears it", () => {
        const model = createChartModel(DOCUMENT);
        expect(
            model.run("brush.set", { axisId: "x", range: [30, 10] }),
        ).toEqual({
            ok: true,
            value: { axisId: "x", range: [10, 30] },
        });
        expect(model.get("brush")).toEqual({ axisId: "x", range: [10, 30] });
        model.run("brush.clear", {});
        expect(model.get("brush")).toBeNull();
        expect(model.run("brush.set", { axisId: "q", range: [0, 1] }).ok).toBe(
            false,
        );
    });

    it("sets, adds (without repeats) and clears the selection", () => {
        const model = createChartModel(DOCUMENT);
        model.run("selection.set", { points: [{ seriesId: "a", index: 1 }] });
        const added = model.run("selection.add", {
            points: [
                { seriesId: "a", index: 1 },
                { seriesId: "b", index: 2 },
            ],
        });
        expect(added.ok && added.value.points).toEqual([
            { seriesId: "a", index: 1 },
            { seriesId: "b", index: 2 },
        ]);
        model.run("selection.clear", {});
        expect(model.get("selection")).toEqual([]);
    });

    it("refuses points of a hidden series, and unknown series", () => {
        const model = createChartModel(DOCUMENT);
        model.run("series.hide", { seriesId: "b" });
        const hidden = model.run("selection.set", {
            points: [
                { seriesId: "a", index: 0 },
                { seriesId: "b", index: 0 },
            ],
        });
        expect(!hidden.ok && hidden.error).toMatchObject({
            code: "refused",
            path: "/points/1/seriesId",
        });
        expect(model.get("selection")).toEqual([]);
        const focus = model.run("point.focus", { seriesId: "b", index: 0 });
        expect(!focus.ok && focus.error.code).toBe("refused");
        const unknown = model.run("point.focus", { seriesId: "z", index: 0 });
        expect(!unknown.ok && unknown.error.code).toBe("not_found");
        expect(model.run("point.focus", { seriesId: "a", index: 2 }).ok).toBe(
            true,
        );
        model.run("point.blur", {});
        expect(model.get("focused-point")).toBeNull();
    });
});

describe("the bus", () => {
    it("never throws on bad input: unknown, malformed or missing entities", () => {
        const model = createChartModel(DOCUMENT);
        const run = model.run as (command: string, payload: unknown) => unknown;
        const payloads: unknown[] = [
            undefined,
            null,
            0,
            "x",
            [],
            {},
            { seriesId: 5 },
            { axisId: "x" },
        ];
        for (const command of [
            ...model.get("commands").map((entry) => entry.name),
            "nope",
        ]) {
            for (const payload of payloads) {
                const result = run(command, payload) as { ok: boolean };
                expect(typeof result.ok).toBe("boolean");
            }
        }
        const unknown = run("nope.nope", {}) as {
            ok: false;
            error: { code: string };
        };
        expect(unknown.error.code).toBe("unknown_command");
        const malformed = model.run("viewport.zoom", {
            axisId: "x",
            domain: [1],
        } as never);
        expect(!malformed.ok && malformed.error).toMatchObject({
            code: "invalid_payload",
            path: "/domain",
        });
    });

    it("dispatches untrusted JSON: envelope and payload validated", () => {
        const model = createChartModel(DOCUMENT);
        expect(
            model.dispatch({
                command: "series.hide",
                payload: { seriesId: "a" },
            }).ok,
        ).toBe(true);
        for (const envelope of [
            null,
            1,
            "series.hide",
            {},
            { command: 3 },
            { command: "x", extra: 1 },
        ]) {
            const result = model.dispatch(envelope);
            expect(result.ok).toBe(false);
            expect(!result.ok && result.error.code).toBe("invalid_payload");
        }
        const badPayload = model.dispatch({
            command: "series.hide",
            payload: { seriesId: [] },
        });
        expect(!badPayload.ok && badPayload.error.code).toBe("invalid_payload");
        const unknown = model.dispatch({ command: "chart.delete" });
        expect(!unknown.ok && unknown.error.code).toBe("unknown_command");
    });

    it("runs middleware outermost first: veto, payload rewrite (re-validated), observation", () => {
        const model = createChartModel(DOCUMENT);
        const order: string[] = [];
        model.use((_context, next) => {
            order.push("outer");
            const result = next();
            order.push(`outer saw ${result.ok}`);
            return result;
        });
        const remove = model.use((context, next) => {
            order.push("inner");
            if (
                context.command === "series.hide" &&
                (context.payload as { seriesId: string }).seriesId === "c"
            ) {
                return veto("c stays");
            }
            if (context.command === "series.toggle") {
                context.payload = { seriesId: "b" };
            }
            if (context.command === "series.show") {
                context.payload = { seriesId: 42 };
            }
            return next();
        });
        const vetoed = model.run("series.hide", { seriesId: "c" });
        expect(!vetoed.ok && vetoed.error.code).toBe("vetoed");
        expect(model.is("series-hidden", { seriesId: "c" })).toBe(false);
        expect(order).toEqual(["outer", "inner", "outer saw false"]);
        model.run("series.toggle", { seriesId: "a" });
        expect(model.is("series-hidden", { seriesId: "b" })).toBe(true);
        expect(model.is("series-hidden", { seriesId: "a" })).toBe(false);
        const rewritten = model.run("series.show", { seriesId: "b" });
        expect(!rewritten.ok && rewritten.error.code).toBe("invalid_payload");
        remove();
        expect(model.run("series.hide", { seriesId: "c" }).ok).toBe(true);
    });

    it("turns a throwing middleware into middleware_error", () => {
        const model = createChartModel(DOCUMENT);
        model.use(() => {
            throw new Error("boom");
        });
        const result = model.run("series.hide", { seriesId: "a" });
        expect(!result.ok && result.error).toMatchObject({
            code: "middleware_error",
            message: "boom",
        });
    });

    it("dry-runs `can` and `check` through the middleware, with no commit and no event", () => {
        const model = createChartModel(DOCUMENT);
        const events: CommandEvent[] = [];
        model.subscribe((event) => events.push(event));
        const seen: boolean[] = [];
        model.use((context, next) => {
            seen.push(context.dryRun);
            if (context.command === "series.hide" && !context.dryRun) {
                // a side effect would go here
            }
            return context.command === "point.focus"
                ? veto("no focus")
                : next();
        });
        expect(model.can("series.hide", { seriesId: "a" })).toBe(true);
        expect(model.check("series.hide", { seriesId: "z" })).toMatchObject({
            ok: false,
            error: { code: "not_found" },
        });
        expect(model.can("point.focus", { seriesId: "a", index: 0 })).toBe(
            false,
        );
        expect(
            model.check("point.focus", { seriesId: "a", index: 0 }),
        ).toMatchObject({
            ok: false,
            error: { code: "vetoed", message: "no focus" },
        });
        expect(model.is("series-hidden", { seriesId: "a" })).toBe(false);
        expect(events).toEqual([]);
        expect(seen.every(Boolean)).toBe(true);
    });

    it("runs a batch atomically: all or nothing, one event", () => {
        const model = createChartModel(DOCUMENT);
        const events: CommandEvent[] = [];
        model.subscribe((event) => events.push(event));
        const failed = model.run("batch", {
            commands: [
                { command: "series.hide", payload: { seriesId: "a" } },
                { command: "series.hide", payload: { seriesId: "z" } },
            ],
        });
        expect(!failed.ok && failed.error).toMatchObject({
            code: "not_found",
            path: "/commands/1/seriesId",
        });
        expect(model.is("series-hidden", { seriesId: "a" })).toBe(false);
        expect(events).toEqual([]);
        const done = model.run("batch", {
            commands: [
                { command: "series.hide", payload: { seriesId: "a" } },
                {
                    command: "selection.set",
                    payload: { points: [{ seriesId: "b", index: 0 }] },
                },
            ],
        });
        expect(done.ok && done.value.results).toHaveLength(2);
        expect(events).toHaveLength(1);
        expect(events[0]?.command).toBe("batch");
        expect(events[0]?.commands?.map((entry) => entry.command)).toEqual([
            "series.hide",
            "selection.set",
        ]);
        // the second command saw the first one's state: a point of the hidden series is refused
        const refused = model.run("batch", {
            commands: [
                { command: "series.hide", payload: { seriesId: "b" } },
                {
                    command: "point.focus",
                    payload: { seriesId: "b", index: 0 },
                },
            ],
        });
        expect(!refused.ok && refused.error.code).toBe("refused");
        expect(model.is("series-hidden", { seriesId: "b" })).toBe(false);
        const nested = model.run("batch", {
            commands: [{ command: "batch", payload: { commands: [] } }],
        });
        expect(!nested.ok && nested.error.code).toBe("refused");
    });

    it("sends one event per commit, with before, after, transient and meta", () => {
        const model = createChartModel(DOCUMENT);
        const events: CommandEvent[] = [];
        const stop = model.subscribe((event) => events.push(event));
        const before = model.get("chart-state");
        model.run(
            "series.hide",
            { seriesId: "a" },
            { transient: true, meta: { source: "test" } },
        );
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            command: "series.hide",
            transient: true,
            meta: { source: "test" },
            before,
            after: model.get("chart-state"),
        });
        // untouched parts are shared
        expect(events[0]?.after.axes).toBe(before.axes);
        expect(events[0]?.after.series[1]).toBe(before.series[1]);
        stop();
        model.run("series.show", { seriesId: "a" });
        expect(events).toHaveLength(1);
    });
});
