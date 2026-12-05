// The keyboard on the engine: keys on the attached plot run commands (with the keyboard's meta),
// and every focus, selection and keyboard viewport change leaves an announcement record.
import { describe, expect, it } from "vitest";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { ChartAnnouncement } from "../../src/keyboard/announcement.ts";
import { createFixture } from "../fixtures/chart.ts";
import { createFakeHost, fakeElement } from "../fixtures/fake-host.ts";

function setup() {
    const { model, data } = createFixture();
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({
        insets: { top: 10, bottom: 30, start: 50, end: 10 },
    });
    const element = fakeElement();
    engine.adapter.attach(element);
    const announcements: ChartAnnouncement[] = [];
    engine.subscribe((change) => {
        if (change === "announcement") {
            const value = engine.get("announcement");
            if (value) announcements.push(value);
        }
    });
    const press = (key: string, shiftKey = false) => {
        const event = Object.assign(
            new Event("keydown", { cancelable: true }),
            { key, shiftKey, ctrlKey: false, metaKey: false, altKey: false },
        );
        element.dispatchEvent(event);
        return event;
    };
    return { model, data, engine, element, announcements, press };
}

describe("the engine's keyboard", () => {
    it("focuses points from the keys on the plot, and announces each focus as a record", () => {
        const { model, engine, announcements, press } = setup();
        const event = press("ArrowRight");
        expect(event.defaultPrevented).toBe(true);
        expect(model.get("focused-point")).toEqual({ seriesId: "a", index: 0 });
        press("ArrowRight");
        press("ArrowRight");
        expect(model.get("focused-point")?.index).toBe(2);
        press("ArrowDown");
        expect(model.get("focused-point")).toEqual({ seriesId: "b", index: 2 });
        expect(announcements.at(-1)).toEqual({
            kind: "focus",
            seriesId: "b",
            index: 2,
            x: 2000,
            y: 2,
            position: 3,
            count: 1000,
            selected: false,
            meta: { source: "keyboard" },
        });
        const target = engine.get("focused-point");
        expect(target?.seriesId).toBe("b");
        expect(target?.inPlot).toBe(true);
        expect(engine.get("focused-point")).toBe(target);
        // a key that is not in the keymap does nothing and is not prevented
        expect(press("a").defaultPrevented).toBe(false);
    });

    it("End and Home stay in view, PageDown jumps a tenth of it", () => {
        const { model, engine } = setup();
        model.run("viewport.zoom", { axisId: "x", domain: [100_000, 299_000] });
        engine.run("key", { key: "Home" });
        expect(model.get("focused-point")?.index).toBe(100);
        engine.run("key", { key: "PageDown" });
        expect(model.get("focused-point")?.index).toBe(120);
        engine.run("key", { key: "End" });
        expect(model.get("focused-point")?.index).toBe(299);
    });

    it("pans a zoomed axis to bring a focused point into view", () => {
        const { model, engine } = setup();
        model.run("viewport.zoom", { axisId: "x", domain: [100_000, 200_000] });
        model.run("point.focus", { seriesId: "a", index: 200 });
        engine.run("key", { key: "ArrowRight" });
        const domain = model.get("viewport").x;
        expect(domain?.[0]).toBeGreaterThan(100_000);
        expect(domain?.[1]).toBeGreaterThanOrEqual(201_000);
    });

    it("zooms around the focused point with + and -, and pans with Shift and an arrow", () => {
        const { model, engine, announcements } = setup();
        engine.run("key", { key: "ArrowRight" });
        model.run("point.focus", { seriesId: "a", index: 500 });
        engine.run("key", { key: "+" });
        const zoomed = model.get("viewport").x;
        expect(zoomed).toBeDefined();
        expect((zoomed?.[1] ?? 0) - (zoomed?.[0] ?? 0)).toBeCloseTo(
            999_000 * 0.8,
        );
        expect(announcements.at(-1)).toEqual({
            kind: "viewport",
            axisId: "x",
            domain: zoomed,
            meta: { source: "keyboard" },
        });
        engine.run("key", { key: "ArrowRight", shift: true });
        expect(model.get("viewport").x?.[0]).toBeGreaterThan(zoomed?.[0] ?? 0);
        engine.run("key", { key: "-" });
        engine.run("key", { key: "-" });
        expect(model.get("viewport").x).toBeUndefined();
    });

    it("selects with Enter and Space (Shift adds), and Escape clears the brush, then the focus", () => {
        const { model, engine, announcements } = setup();
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "Enter" });
        expect(model.get("selection")).toEqual([{ seriesId: "a", index: 0 }]);
        expect(announcements.at(-1)).toMatchObject({
            kind: "selection",
            size: 1,
            added: { seriesId: "a", index: 0 },
        });
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: " ", shift: true });
        expect(model.get("selection")).toHaveLength(2);
        model.run("brush.set", { axisId: "x", range: [0, 1000] });
        engine.run("key", { key: "Escape" });
        expect(model.get("brush")).toBeNull();
        expect(announcements.at(-1)).toEqual({
            kind: "clear",
            what: "brush",
            meta: { source: "keyboard" },
        });
        engine.run("key", { key: "Escape" });
        expect(model.get("focused-point")).toBeNull();
        expect(announcements.at(-1)).toEqual({
            kind: "clear",
            what: "focus",
            meta: { source: "keyboard" },
        });
    });

    it("never focuses a hidden series, and starts again when the focused one is hidden", () => {
        const { model, engine } = setup();
        model.run("series.hide", { seriesId: "b" });
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowDown" });
        expect(model.get("focused-point")?.seriesId).toBe("c");
        model.run("series.hide", { seriesId: "c" });
        expect(engine.get("focused-point")).toBeNull();
        engine.run("key", { key: "ArrowRight" });
        expect(model.get("focused-point")).toEqual({ seriesId: "a", index: 0 });
    });

    it("mirrors the arrows in a right-to-left layout", () => {
        const { model, engine } = setup();
        engine.adapter.setLayout({ direction: "rtl" });
        expect(engine.get("keymap")[0]).toEqual({
            key: "ArrowLeft",
            shift: false,
            action: "next-point",
        });
        engine.run("key", { key: "ArrowLeft" });
        engine.run("key", { key: "ArrowLeft" });
        expect(model.get("focused-point")?.index).toBe(1);
        engine.run("key", { key: "ArrowRight" });
        expect(model.get("focused-point")?.index).toBe(0);
    });

    it("tracks the plot's DOM focus as view state", () => {
        const { engine, element } = setup();
        const changes: string[] = [];
        engine.subscribe((change) => changes.push(change));
        element.dispatchEvent(new Event("focus"));
        expect(engine.is("focused")).toBe(true);
        element.dispatchEvent(new Event("blur"));
        expect(engine.is("focused")).toBe(false);
        expect(changes).toEqual(["focus", "focus"]);
        expect(engine.run("key", { key: "q" }).ok).toBe(false);
    });

    it("turns a pointer focus into a keyboard focus at the first key", () => {
        const { engine, element, press } = setup();
        element.dispatchEvent(new Event("focus"));
        expect(engine.is("focus-visible")).toBe(false);
        press("ArrowRight");
        expect(engine.is("focus-visible")).toBe(true);
        element.dispatchEvent(new Event("blur"));
        expect(engine.is("focus-visible")).toBe(false);
    });

    it("announces a selection by pointer too, but not a pointer zoom", () => {
        const { model, announcements } = setup();
        model.run("selection.set", { points: [{ seriesId: "a", index: 3 }] });
        expect(announcements.at(-1)?.kind).toBe("selection");
        // the commit's meta rides along: an app can stay quiet for its own changes
        expect(announcements.at(-1)?.meta).toEqual({});
        const count = announcements.length;
        model.run("viewport.zoom", { axisId: "x", domain: [0, 5000] });
        model.run(
            "viewport.zoom",
            { axisId: "x", domain: [0, 4000] },
            { transient: true },
        );
        expect(announcements).toHaveLength(count);
    });
});
