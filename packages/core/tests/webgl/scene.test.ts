import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { Camera } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createCamera, eyeOf } from "../../src/webgl/scene/create-camera.ts";
import { createSceneLayout } from "../../src/webgl/scene/create-scene-layout.ts";
import { createScenePainter } from "../../src/webgl/scene/create-scene-painter.ts";
import { fakeGl, fakeWebglCanvas, fakeWebglHost } from "../fixtures/fake-gl.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const front: Camera = { yaw: 0, pitch: 0, distance: 5, target: [0, 0, 0] };
const frame = { x: 0, y: 0, width: 400, height: 400 };

describe("the orbit camera", () => {
    it("looks at its target from its angles and distance", () => {
        expect(eyeOf(front)).toEqual([0, 0, 5]);
        const [x, y, z] = eyeOf({ ...front, yaw: Math.PI / 2, pitch: 0 });
        expect(x).toBeCloseTo(5, 9);
        expect(y).toBeCloseTo(0, 9);
        expect(z).toBeCloseTo(0, 9);
        const camera = createCamera(front, frame);
        const centre = camera.project(0, 0, 0) as [number, number, number];
        expect(centre[0]).toBeCloseTo(200, 6);
        expect(centre[1]).toBeCloseTo(200, 6);
        // x to the right, y up, nearer is bigger
        expect((camera.project(1, 0, 0) as number[])[0]).toBeGreaterThan(200);
        expect((camera.project(0, 1, 0) as number[])[1]).toBeLessThan(200);
        const near = camera.project(1, 0, 1) as number[];
        const far = camera.project(1, 0, -1) as number[];
        expect((near[0] as number) - 200).toBeGreaterThan(
            (far[0] as number) - 200,
        );
        expect(near[2]).toBeLessThan(far[2] as number);
        expect(camera.project(0, 0, 6)).toBeNull();
        expect(camera.matrix).toHaveLength(16);
    });
});

function scene(kind: "scatter-3d" | "surface") {
    const layout = createSceneLayout({ home: front });
    const data = createChartData();
    if (kind === "scatter-3d") {
        data.set(
            "points",
            {
                x: Float64Array.of(0, 10, 0, 10),
                y: Float64Array.of(0, 0, 10, 10),
                fields: { z: Float64Array.of(0, 0, 0, 10) },
            },
            { sorted: false },
        );
    } else {
        // a 4 × 3 grid: z constant along a row
        const x: number[] = [];
        const y: number[] = [];
        const z: number[] = [];
        for (let row = 0; row < 3; row++) {
            for (let column = 0; column < 4; column++) {
                x.push(column);
                z.push(row);
                y.push(column * row);
            }
        }
        data.set(
            "surface",
            {
                x: Float64Array.from(x),
                y: Float64Array.from(y),
                fields: { z: Float64Array.from(z) },
            },
            { sorted: false },
        );
    }
    const model = createChartModel(
        {
            version: 1,
            axes: [],
            series: [{ id: kind === "surface" ? "surface" : "points", kind }],
        },
        { commands: layout.commands },
    );
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    return { layout, data, model, fake, engine, element };
}

describe("the scene layout", () => {
    it("fits the data in the unit cube and projects every point as a mark, far ones first", () => {
        const { engine, layout } = scene("scatter-3d");
        const view = engine.get("view").layout;
        expect(view?.marks).toHaveLength(4);
        // the point at z = 10 is nearest the eye (at +z): drawn last
        expect(view?.marks.at(-1)?.index).toBe(3);
        const positions = layout.scene()?.series[0]?.positions;
        expect(Array.from(positions ?? []).slice(9, 12)).toEqual([1, 1, 1]);
        expect(
            view?.guides.filter((guide) => guide.kind === "box"),
        ).toHaveLength(12);
        expect(view?.guides.some((guide) => guide.kind === "tick-y")).toBe(
            true,
        );
        const mark = view?.marks[0];
        expect(view?.hit(mark?.x as number, mark?.y as number)).toMatchObject({
            index: mark?.index,
        });
        expect(mark?.fields?.z).toBe(0);
    });

    it("turns, zooms and goes home from the keyboard, each announced", () => {
        const { engine, model } = scene("scatter-3d");
        engine.run("key", { key: "ArrowRight", shift: true });
        expect(model.get("chart-state").camera?.yaw).toBeCloseTo(
            (15 * Math.PI) / 180,
            9,
        );
        expect(engine.get("announcement")).toMatchObject({
            kind: "camera",
            distance: 5,
        });
        engine.run("key", { key: "ArrowUp", shift: true });
        expect(model.get("chart-state").camera?.pitch).toBeGreaterThan(0);
        engine.run("key", { key: "-" });
        expect(model.get("chart-state").camera?.distance).toBeCloseTo(6.25, 9);
        engine.run("key", { key: "0" });
        expect(model.get("chart-state").camera).toBeUndefined();
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "points",
            index: 0,
        });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            fields: { z: 0 },
        });
    });

    it("walks a surface's grid: the arrows along a row, Up and Down across rows", () => {
        const { engine } = scene("surface");
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(1);
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(5);
        expect(engine.get("announcement")).toMatchObject({
            fields: { row: 1, column: 1, z: 1 },
            y: 1,
        });
        const surface = engine.get("view").layout?.marks[0];
        expect(surface?.tone).toBeGreaterThanOrEqual(0);
    });

    it("orbits with a drag (transient steps, one commit) and zooms with the wheel", () => {
        const { model, element, fake } = scene("scatter-3d");
        const events: [string, boolean][] = [];
        model.subscribe((event) =>
            events.push([event.command, event.transient]),
        );
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200, button: 0 }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 520, clientY: 200, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointermove", { clientX: 540, clientY: 210, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointerup", { clientX: 540, clientY: 210 }),
        );
        expect(events.at(-1)).toEqual(["camera.set", false]);
        expect(events.slice(0, -1).every(([, transient]) => transient)).toBe(
            true,
        );
        expect(model.get("chart-state").camera?.yaw).toBeCloseTo(
            -40 * 0.008,
            9,
        );
        element.dispatchEvent(
            input("wheel", { clientX: 500, clientY: 200, deltaY: 200 }),
        );
        fake.frame();
        fake.advance(400);
        expect(model.get("chart-state").camera?.distance).toBeGreaterThan(5);
        expect(events.at(-1)).toEqual(["camera.set", false]);
        element.dispatchEvent(input("dblclick", {}));
        expect(model.get("chart-state").camera).toBeUndefined();
    });
});

describe("the scene painter", () => {
    it("uploads once, then a turn sets only the camera's matrix; the surface is drawn as triangles", () => {
        const { engine, layout, model } = scene("surface");
        const fake = fakeGl();
        const page = fakeWebglHost({}, fake.gl);
        const painter = createScenePainter({
            engine,
            layout,
            canvas: fakeWebglCanvas(),
            host: page.host,
            style: { color: () => "red", tones: ["#000000", "#ffffff"] },
        });
        expect(painter.stats().uploads).toBe(1);
        const draws = fake.named("drawElements");
        expect(draws.at(-1)?.args[1]).toBe(2 * 3 * 6);
        fake.clear();
        model.run("camera.orbit", { yaw: 0.3 });
        expect(painter.stats().uploads).toBe(1);
        expect(fake.named("bufferData")).toHaveLength(0);
        expect(fake.named("uniformMatrix4fv").length).toBeGreaterThan(0);
        page.loseContext();
        expect(painter.stats().contextLosses).toBe(1);
        page.restoreContext();
        expect(painter.stats().uploads).toBe(2);
        painter.destroy();
    });

    it("draws nothing without WebGL2", () => {
        const { engine, layout } = scene("scatter-3d");
        const painter = createScenePainter({
            engine,
            layout,
            canvas: fakeWebglCanvas(),
            host: fakeWebglHost({}, null).host,
            style: { color: () => "red", tones: ["#000", "#fff"] },
        });
        expect(painter.stats().supported).toBe(false);
        painter.destroy();
    });
});
