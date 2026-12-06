import { describe, expect, it } from "vitest";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { ChartLayout } from "../../src/marks/chart-layout.ts";
import { createLayoutView } from "../../src/marks/create-layout-view.ts";
import type { CommandEvent } from "../../src/model/create-chart-model.ts";
import { createFixture } from "../fixtures/chart.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const INSETS = { top: 10, bottom: 30, start: 50, end: 10 };

/** An attached engine on the fixture: element 1000 × 400, plot x 50..990, y 10..370. */
function setup() {
    const { model, data } = createFixture();
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({ insets: INSETS });
    const element = fakeElement();
    const detach = engine.adapter.attach(element);
    const events: CommandEvent[] = [];
    model.subscribe((event) => events.push(event));
    return { model, data, engine, fake, element, detach, events };
}

describe("the engine's view", () => {
    it("measures through the host and lays the plot inside the insets", () => {
        const { engine, fake } = setup();
        expect(engine.get("plot-rect")).toEqual({
            x: 50,
            y: 10,
            width: 940,
            height: 360,
        });
        fake.resize({ width: 500, height: 300 });
        expect(engine.get("plot-rect")).toEqual({
            x: 50,
            y: 10,
            width: 440,
            height: 260,
        });
    });

    it("computes scales, ticks and downsampled geometry per visible series", () => {
        const { engine, model } = setup();
        const view = engine.get("view");
        expect(view.series.map((series) => series.seriesId)).toEqual([
            "a",
            "b",
            "c",
        ]);
        const x = view.axisBy.x;
        expect(x?.scale.kind).toBe("time");
        expect(x?.domain).toEqual([0, 999_000]);
        expect(x?.ticks.length).toBeGreaterThan(3);
        for (const tick of x?.ticks ?? []) {
            expect(tick.position).toBeGreaterThanOrEqual(50);
            expect(tick.position).toBeLessThanOrEqual(990);
        }
        const a = view.series[0];
        expect(a?.path.startsWith("M")).toBe(true);
        expect(a?.points).toBeInstanceOf(Float32Array);
        expect(view.series[2]?.path.endsWith("Z")).toBe(true);
        // an area's line is its top edge, open; a line's is its path
        expect(view.series[2]?.line.startsWith("M")).toBe(true);
        expect(view.series[2]?.line.endsWith("Z")).toBe(false);
        expect(a?.line).toBe(a?.path);
        model.run("series.hide", { seriesId: "b" });
        expect(
            engine.get("view").series.map((series) => series.seriesId),
        ).toEqual(["a", "c"]);
    });

    it("is the same object for an unchanged state and size (memoised)", () => {
        const { engine, model } = setup();
        const first = engine.get("view");
        const computations = engine.get("view-stats").computations;
        expect(engine.get("view")).toBe(first);
        expect(engine.get("view-stats").computations).toBe(computations);
        // a commit that changes nothing the view reads still gives an equal view, with shared parts
        model.run("selection.set", { points: [{ seriesId: "a", index: 1 }] });
        const after = engine.get("view");
        expect(after.series).toBe(first.series);
        expect(after.axes).toBe(first.axes);
        expect(engine.get("view-stats").recomputedSeries).toBe(0);
    });

    it("recomputes only the affected series' geometry after a zoom", () => {
        const { engine, model } = setup();
        const before = engine.get("view");
        // y2 carries only series b
        model.run("viewport.zoom", { axisId: "y2", domain: [100, 200] });
        const afterY2 = engine.get("view");
        expect(engine.get("view-stats").recomputedSeries).toBe(1);
        expect(afterY2.series[0]).toBe(before.series[0]);
        expect(afterY2.series[1]).not.toBe(before.series[1]);
        expect(afterY2.series[2]).toBe(before.series[2]);
        expect(afterY2.axisBy.x).toBe(before.axisBy.x);
        // x carries all three
        model.run("viewport.zoom", { axisId: "x", domain: [100_000, 200_000] });
        engine.get("view");
        expect(engine.get("view-stats").recomputedSeries).toBe(3);
    });

    it("recomputes only the series whose data changed", () => {
        const { engine, data } = setup();
        const before = engine.get("view");
        data.set("c", {
            x: new Float64Array([0, 999_000]),
            y: new Float64Array([5, 6]),
        });
        const after = engine.get("view");
        expect(after.series[0]).toBe(before.series[0]);
        expect(after.series[2]).not.toBe(before.series[2]);
    });

    it("mirrors the inline axis right to left", () => {
        const { engine } = setup();
        const pixelOf = (value: number) => {
            const scale = engine.get("view").axisBy.x?.scale;
            return scale && scale.kind !== "band"
                ? scale.map(value)
                : Number.NaN;
        };
        const ltr = pixelOf(0);
        engine.adapter.setLayout({ direction: "rtl" });
        const view = engine.get("view");
        expect(view.plot.x).toBe(10);
        expect(ltr).toBe(50);
        expect(pixelOf(0)).toBe(950);
    });
});

describe("hover through hit-testing", () => {
    it("finds the nearest series at the pointer's x, as view state (no command)", () => {
        const { engine, events } = setup();
        const changes: string[] = [];
        engine.subscribe((change) => changes.push(change));
        const view = engine.get("view");
        const xScale = view.axisBy.x?.scale;
        const yScale = view.axisBy.y2?.scale;
        if (
            !xScale ||
            xScale.kind === "band" ||
            !yScale ||
            yScale.kind === "band"
        )
            throw new Error();
        // b at index 500 is (500 000, 500)
        engine.run("hover-at", { x: xScale.map(500_000), y: yScale.map(500) });
        const hover = engine.get("hover");
        expect(hover?.target).toMatchObject({
            seriesId: "b",
            index: 500,
            x: 500_000,
            y: 500,
        });
        expect(engine.is("hovering")).toBe(true);
        expect(changes).toEqual(["hover"]);
        expect(events).toEqual([]);
        engine.run("hover-at", { x: 5, y: 5 });
        expect(engine.get("hover")).toBeNull();
        engine.run("hover-at", { x: xScale.map(500_000), y: yScale.map(500) });
        engine.run("clear-hover");
        expect(engine.is("hovering")).toBe(false);
    });

    it("follows the pointer on the host's frames, and does not recompute the view", () => {
        const { engine, element, fake } = setup();
        engine.get("view");
        const computations = engine.get("view-stats").computations;
        element.dispatchEvent(
            input("pointermove", { clientX: 300, clientY: 100 }),
        );
        expect(engine.get("hover")).toBeNull();
        fake.frame();
        expect(engine.get("hover")?.x).toBe(300);
        element.dispatchEvent(
            input("pointermove", { clientX: 310, clientY: 100 }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 320, clientY: 100 }),
        );
        fake.frame();
        expect(engine.get("hover")?.x).toBe(320);
        expect(engine.get("view-stats").computations).toBe(computations);
        element.dispatchEvent(input("pointerleave", {}));
        expect(engine.get("hover")).toBeNull();
    });
});

describe("gestures to commands", () => {
    it("a wheel gesture over 1 s: transient commits, then exactly one final non-transient commit", () => {
        const { engine, element, fake, events } = setup();
        const seen: boolean[] = [];
        // a listener sees the transient flag (as subscribe delivers it)
        engine.subscribe(() => {});
        for (let t = 0; t < 1000; t += 50) {
            element.dispatchEvent(
                input("wheel", { deltaY: -40, clientX: 500, clientY: 200 }),
            );
            fake.frame();
            fake.advance(50);
        }
        expect(engine.is("zooming")).toBe(true);
        fake.advance(200);
        expect(engine.is("zooming")).toBe(false);
        for (const event of events) seen.push(event.transient);
        expect(seen.filter((transient) => transient).length).toBeGreaterThan(
            10,
        );
        expect(seen.filter((transient) => !transient)).toHaveLength(1);
        expect(seen.at(-1)).toBe(false);
        expect(events.at(-1)?.command).toBe("viewport.zoom");
        expect(events.every((event) => event.command === "viewport.zoom")).toBe(
            true,
        );
        // zoomed in around the pointer
        const domain = engine.get("view").axisBy.x?.domain ?? [0, 0];
        expect(domain[1] - domain[0]).toBeLessThan(999_000);
    });

    it("a layout that declines the wheel leaves the cartesian zoom its final commit", () => {
        const { model, data } = createFixture();
        const fake = createFakeHost();
        let ended = 0;
        const layout: ChartLayout = {
            family: "test",
            view: ({ plot }) =>
                createLayoutView({
                    marks: [],
                    frame: {
                        ...plot,
                        cx: plot.x + plot.width / 2,
                        cy: plot.y + plot.height / 2,
                        radius: 0,
                        innerRadius: 0,
                    },
                }),
            wheel: () => false,
            wheelEnd: () => {
                ended += 1;
            },
        };
        const engine = createChartEngine({
            model,
            data,
            host: fake.host,
            layout,
        });
        engine.adapter.setLayout({ insets: INSETS });
        const element = fakeElement();
        engine.adapter.attach(element);
        const events: CommandEvent[] = [];
        model.subscribe((event) => events.push(event));
        for (let t = 0; t < 300; t += 50) {
            element.dispatchEvent(
                input("wheel", { deltaY: -40, clientX: 500, clientY: 200 }),
            );
            fake.frame();
            fake.advance(50);
        }
        fake.advance(500);
        expect(ended).toBe(0);
        expect(events.at(-1)).toMatchObject({
            command: "viewport.zoom",
            transient: false,
        });
    });

    it("the wheel's events are cancelled, so the page does not scroll", () => {
        const { element } = setup();
        const event = input("wheel", {
            deltaY: 10,
            clientX: 500,
            clientY: 200,
        });
        element.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });

    it("drag pans: transient viewport.pan steps, one final non-transient pan", () => {
        const { model, element, fake, events, engine } = setup();
        model.run("viewport.zoom", { axisId: "x", domain: [400_000, 600_000] });
        events.length = 0;
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200 }),
        );
        for (const x of [480, 460, 440, 420]) {
            element.dispatchEvent(
                input("pointermove", { clientX: x, clientY: 200 }),
            );
            fake.frame();
        }
        expect(engine.is("panning")).toBe(true);
        element.dispatchEvent(
            input("pointermove", { clientX: 400, clientY: 200 }),
        );
        element.dispatchEvent(
            input("pointerup", { clientX: 400, clientY: 200 }),
        );
        expect(engine.is("panning")).toBe(false);
        expect(events.map((event) => [event.command, event.transient])).toEqual(
            [
                ["viewport.pan", true],
                ["viewport.pan", true],
                ["viewport.pan", true],
                ["viewport.pan", true],
                ["viewport.pan", false],
            ],
        );
        // dragged 100 px left on a 940 px plot showing 200 000 ms: later by ~21 277 ms
        const domain = model.get("viewport").x ?? [0, 0];
        expect(domain[0]).toBeCloseTo(400_000 + (100 / 940) * 200_000, 0);
    });

    it("Shift+drag brushes", () => {
        const { model, element, fake, events, engine } = setup();
        element.dispatchEvent(
            input("pointerdown", {
                clientX: 200,
                clientY: 200,
                shiftKey: true,
            }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 300, clientY: 200 }),
        );
        fake.frame();
        expect(engine.is("brushing")).toBe(true);
        element.dispatchEvent(
            input("pointermove", { clientX: 400, clientY: 200 }),
        );
        element.dispatchEvent(
            input("pointerup", { clientX: 400, clientY: 200 }),
        );
        expect(events.map((event) => [event.command, event.transient])).toEqual(
            [
                ["brush.set", true],
                ["brush.set", false],
            ],
        );
        const brush = model.get("brush");
        const scale = engine.get("view").axisBy.x?.scale;
        if (!scale || scale.kind === "band") throw new Error();
        expect(brush?.range[0]).toBeCloseTo(scale.invert(200), 6);
        expect(brush?.range[1]).toBeCloseTo(scale.invert(400), 6);
    });

    it("click selects the hovered point; a modifier adds; empty space clears", () => {
        const { model, element, engine } = setup();
        const view = engine.get("view");
        const xScale = view.axisBy.x?.scale;
        const yScale = view.axisBy.y2?.scale;
        if (
            !xScale ||
            xScale.kind === "band" ||
            !yScale ||
            yScale.kind === "band"
        )
            throw new Error();
        const at = { clientX: xScale.map(500_000), clientY: yScale.map(500) };
        element.dispatchEvent(input("pointerdown", at));
        element.dispatchEvent(input("pointerup", at));
        expect(model.get("selection")).toEqual([{ seriesId: "b", index: 500 }]);
        const other = {
            clientX: xScale.map(600_000),
            clientY: yScale.map(600),
        };
        element.dispatchEvent(
            input("pointerdown", { ...other, ctrlKey: true }),
        );
        element.dispatchEvent(input("pointerup", other));
        expect(model.get("selection")).toHaveLength(2);
        // a Shift press that does not move adds too (a Shift drag brushes)
        const third = {
            clientX: xScale.map(700_000),
            clientY: yScale.map(700),
        };
        element.dispatchEvent(
            input("pointerdown", { ...third, shiftKey: true }),
        );
        element.dispatchEvent(input("pointerup", third));
        expect(model.get("selection")).toHaveLength(3);
        element.dispatchEvent(input("pointerdown", { clientX: 5, clientY: 5 }));
        element.dispatchEvent(input("pointerup", { clientX: 5, clientY: 5 }));
        expect(model.get("selection")).toEqual([]);
    });

    it("double click resets the viewport", () => {
        const { model, element } = setup();
        model.run("viewport.zoom", { axisId: "x", domain: [1000, 9000] });
        element.dispatchEvent(input("dblclick", {}));
        expect(model.get("viewport")).toEqual({});
    });

    it("writes touch-action on attach and removes it, and its listeners, on detach", () => {
        const { element, detach, events } = setup();
        const style = (
            element as unknown as {
                style: { getPropertyValue(name: string): string };
            }
        ).style;
        expect(style.getPropertyValue("touch-action")).toBe("none");
        detach();
        expect(style.getPropertyValue("touch-action")).toBe("");
        element.dispatchEvent(input("dblclick", {}));
        element.dispatchEvent(input("wheel", { deltaY: 10 }));
        expect(events).toEqual([]);
    });

    it("answers an unknown action with a result, never a throw", () => {
        const { engine } = setup();
        const run = engine.run as (action: string) => { ok: boolean };
        expect(run("explode").ok).toBe(false);
    });
});

describe("the engine's subscriptions", () => {
    it("listens to the model and the data only while it is listened to or attached", () => {
        const { model, data } = createFixture();
        const live = { model: 0, data: 0 };
        const counted = <T extends (listener: never) => () => void>(
            subscribe: T,
            key: "model" | "data",
        ) =>
            ((listener: never) => {
                live[key]++;
                const stop = subscribe(listener);
                return () => {
                    live[key]--;
                    stop();
                };
            }) as T;
        const engine = createChartEngine({
            model: { ...model, subscribe: counted(model.subscribe, "model") },
            data: { ...data, subscribe: counted(data.subscribe, "data") },
            host: createFakeHost().host,
        });
        expect(live).toEqual({ model: 0, data: 0 });

        const stopA = engine.subscribe(() => {});
        const stopB = engine.subscribe(() => {});
        expect(live).toEqual({ model: 1, data: 1 });
        stopA();
        expect(live).toEqual({ model: 1, data: 1 });
        stopB();
        expect(live).toEqual({ model: 0, data: 0 });

        const detach = engine.adapter.attach(fakeElement());
        expect(live).toEqual({ model: 1, data: 1 });
        detach();
        expect(live).toEqual({ model: 0, data: 0 });

        const stale = engine.subscribe(() => {});
        engine.adapter.destroy();
        expect(live).toEqual({ model: 0, data: 0 });
        // a release from before destroy is spent: the engine still retains afresh
        stale();
        const again = engine.subscribe(() => {});
        expect(live).toEqual({ model: 1, data: 1 });
        again();
        expect(live).toEqual({ model: 0, data: 0 });
    });
});
