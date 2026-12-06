import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createGeoLayout } from "../../src/geo/create-geo-layout.ts";
import type { GeoFeature, GeoPosition } from "../../src/geo/geo-json.ts";
import type { Mark } from "../../src/marks/mark.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const square = (lon: number, lat: number, size: number): GeoPosition[] => [
    [lon, lat],
    [lon + size, lat],
    [lon + size, lat + size],
    [lon, lat + size],
    [lon, lat],
];

// a 3 × 3 grid of 20° countries around (0, 0), row by row from the south-west, and one more far
// east without a value
const features: GeoFeature[] = [];
for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
        features.push({
            type: "Feature",
            id: `c${row}${column}`,
            geometry: {
                type: "Polygon",
                coordinates: [square(-30 + column * 20, -30 + row * 20, 20)],
            },
        });
    }
}
features.push({
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [square(120, 0, 20)] },
});

function map(options: { globe?: boolean; order?: number[] } = {}) {
    const layout = createGeoLayout({
        features,
        projection: options.globe ? "orthographic" : "equirectangular",
        graticule: 30,
        ...(options.order ? { order: options.order } : {}),
    });
    const data = createChartData();
    data.set("regions", {
        x: Float64Array.from({ length: 9 }, (_, i) => i),
        y: Float64Array.from({ length: 9 }, (_, i) => (i + 1) * 10),
    });
    data.set(
        "cities",
        {
            x: Float64Array.of(-20, 0, 25),
            y: Float64Array.of(-20, 0, 25),
            fields: { size: Float64Array.of(1, 4, 9) },
        },
        { sorted: false },
    );
    const document: ChartDocument = {
        version: 1,
        axes: options.globe
            ? []
            : [
                  { id: "x", dimension: "x", scale: "linear" },
                  { id: "y", dimension: "y", scale: "linear" },
              ],
        series: [
            { id: "regions", kind: "region" },
            { id: "cities", kind: "geo-point" },
        ],
    };
    const model = createChartModel(document, {
        commands: layout.commands,
        extentOf: (axisId, state) => layout.extent?.(axisId, state, data),
    });
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    const marks = () => engine.get("view").layout?.marks ?? [];
    const region = (index: number) =>
        marks().find(
            (mark) => mark.seriesId === "regions" && mark.index === index,
        ) as Mark;
    return { engine, model, fake, element, layout, marks, region, data };
}

const pointCount = (mark: Mark) =>
    mark.shape.type === "polygon"
        ? mark.shape.rings.reduce((sum, ring) => sum + ring.length / 2, 0)
        : 0;

describe("the map layout", () => {
    it("draws the regions with their tones, the feature without a value as land, and the guides", () => {
        const { engine, region } = map();
        const view = engine.get("view").layout;
        expect(
            view?.marks.filter((mark) => mark.seriesId === "regions"),
        ).toHaveLength(9);
        expect(region(0).tone).toBe(0);
        expect(region(8).tone).toBe(1);
        expect(region(4).value).toBe(50);
        const kinds = new Set(view?.guides.map((guide) => guide.kind));
        expect([...kinds].sort()).toEqual(["graticule", "land", "sphere"]);
        // the region west of the centre is drawn to its left, the northern one above
        expect(region(3).x).toBeLessThan(region(4).x);
        expect(region(7).y).toBeLessThan(region(4).y);
        // not stretched: a square country is drawn square
        const shape = region(4).shape;
        if (shape.type !== "polygon") throw new Error("not a polygon");
        const ring = shape.rings[0] as Float64Array;
        const xs = Array.from(ring).filter((_, i) => i % 2 === 0);
        const ys = Array.from(ring).filter((_, i) => i % 2 === 1);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(
            Math.max(...ys) - Math.min(...ys),
            6,
        );
    });

    it("sizes bubbles by their area and hit-tests points first, then regions by the index", () => {
        const { engine, marks, region } = map();
        const cities = marks().filter((mark) => mark.seriesId === "cities");
        const radii = cities.map((mark) =>
            mark.shape.type === "circle" ? mark.shape.r : 0,
        );
        expect(radii[2]).toBeCloseTo(18, 6);
        expect(radii[1]).toBeCloseTo(12, 6);
        const view = engine.get("view").layout;
        const city = cities[1] as Mark;
        expect(view?.hit(city.x, city.y)).toMatchObject({
            seriesId: "cities",
            index: 1,
        });
        const west = region(3);
        expect(view?.hit(west.x, west.y)).toMatchObject({
            seriesId: "regions",
            index: 3,
        });
        expect(view?.hit(1, 1)).toBeNull();
    });

    it("zooms both axes around the pointer with the wheel: transient steps, one commit", () => {
        const { engine, model, element, fake, region } = map();
        const events: [string, boolean][] = [];
        model.subscribe((event) =>
            events.push([event.command, event.transient]),
        );
        const centre = region(4);
        const before = pointCount(region(4));
        element.dispatchEvent(
            input("wheel", {
                clientX: centre.x,
                clientY: centre.y,
                deltaY: -400,
            }),
        );
        fake.frame();
        element.dispatchEvent(
            input("wheel", {
                clientX: centre.x,
                clientY: centre.y,
                deltaY: -400,
            }),
        );
        fake.frame();
        fake.advance(400);
        const viewport = model.get("viewport");
        const x = viewport.x as [number, number];
        const y = viewport.y as [number, number];
        // the aspect is kept: both axes zoomed by the same factor (the extent is 170° by 60°)
        expect((x[1] - x[0]) / (y[1] - y[0])).toBeCloseTo(170 / 60, 6);
        expect(x[1] - x[0]).toBeLessThan((170 * Math.PI) / 180);
        expect(
            events.filter(([, transient]) => transient).length,
        ).toBeGreaterThan(0);
        expect(events.at(-1)).toEqual(["batch", false]);
        // the point under the pointer stays under it
        expect(region(4).x).toBeCloseTo(centre.x, 0);
        expect(region(4).y).toBeCloseTo(centre.y, 0);
        // a closer look draws the same square with no fewer points
        expect(pointCount(region(4))).toBeGreaterThanOrEqual(before);
        element.dispatchEvent(input("dblclick", {}));
        expect(model.get("viewport")).toEqual({});
        expect(engine.get("view").layout?.marks.length).toBeGreaterThan(0);
    });

    it("pans with a drag once zoomed", () => {
        const { model, element, fake } = map();
        model.run("batch", {
            commands: [
                {
                    command: "viewport.zoom",
                    payload: { axisId: "x", domain: [-0.3, 0.1] },
                },
                {
                    command: "viewport.zoom",
                    payload: { axisId: "y", domain: [-0.2, 0.2] },
                },
            ],
        });
        const events: boolean[] = [];
        model.subscribe((event) => events.push(event.transient));
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200, button: 0 }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 450, clientY: 200, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointermove", { clientX: 400, clientY: 200, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointerup", { clientX: 400, clientY: 200 }),
        );
        const x = model.get("viewport").x as [number, number];
        expect(x[0]).toBeGreaterThan(-0.3);
        expect(x[1] - x[0]).toBeCloseTo(0.4, 9);
        expect(events.at(-1)).toBe(false);
        expect(events.slice(0, -1).every(Boolean)).toBe(true);
    });

    it("walks the regions by compass direction and by the app's order", () => {
        const { engine } = map({ order: [8, 2, 4, 0, 6, 1, 3, 5, 7] });
        engine.run("key", { key: "PageDown" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "regions",
            index: 8,
        });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            index: 8,
            position: 1,
            count: 9,
            y: 90,
        });
        engine.run("key", { key: "PageDown" });
        expect(engine.get("focused-point")?.index).toBe(2);
        engine.run("key", { key: "End" });
        expect(engine.get("focused-point")?.index).toBe(7);
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(4);
        engine.run("key", { key: "ArrowLeft" });
        expect(engine.get("focused-point")?.index).toBe(3);
        engine.run("key", { key: "ArrowLeft" });
        expect(engine.get("focused-point")?.index).toBe(3);
        engine.run("key", { key: "ArrowUp" });
        expect(engine.get("focused-point")?.index).toBe(6);
        engine.run("key", { key: "]" });
        expect(engine.get("focused-point")?.seriesId).toBe("cities");
        engine.run("key", { key: "Enter" });
        expect(engine.get("announcement")).toMatchObject({
            kind: "selection",
            size: 1,
        });
    });

    it("zooms and pans from the keyboard, resets with 0, and brings an off-view region into view", () => {
        const { engine, model, region } = map();
        engine.run("key", { key: "PageDown" });
        engine.run("key", { key: "+" });
        engine.run("key", { key: "+" });
        engine.run("key", { key: "+" });
        engine.run("key", { key: "+" });
        const x = model.get("viewport").x as [number, number];
        const y = model.get("viewport").y as [number, number];
        expect(x).toBeDefined();
        expect(y).toBeDefined();
        engine.run("key", { key: "ArrowRight", shift: true });
        expect(
            (model.get("viewport").x as [number, number])[0],
        ).toBeGreaterThan(x[0]);
        // the last region in order is far from region 0: the view moves to it
        engine.run("key", { key: "End" });
        expect(engine.get("focused-point")?.index).toBe(8);
        expect(region(8)).toBeDefined();
        engine.run("key", { key: "0" });
        expect(model.get("viewport")).toEqual({});
    });
});

describe("the globe", () => {
    it("turns with its camera: home view, keyboard orbit and zoom, announced, reset", () => {
        const { engine, model, region } = map({ globe: true });
        expect(model.get("chart-state").camera).toBeUndefined();
        expect(region(4)).toBeDefined();
        engine.run("key", { key: "ArrowRight", shift: true });
        expect(model.get("chart-state").camera?.yaw).toBeCloseTo(
            (10 * Math.PI) / 180,
            9,
        );
        expect(engine.get("announcement")).toMatchObject({
            kind: "camera",
            pitch: 0,
            distance: 1,
        });
        engine.run("key", { key: "+" });
        expect(model.get("chart-state").camera?.distance).toBeCloseTo(0.8, 9);
        engine.run("key", { key: "0" });
        expect(model.get("chart-state").camera).toBeUndefined();
        // the far side is hidden: the eastern country at 120°E is not drawn from the home view
        expect(
            engine
                .get("view")
                .layout?.guides.some((guide) => guide.kind === "land"),
        ).toBe(false);
    });

    it("drags to turn: transient camera steps, one commit; the region under the pointer follows", () => {
        const { model, element, fake } = map({ globe: true });
        const events: [string, boolean][] = [];
        model.subscribe((event) =>
            events.push([event.command, event.transient]),
        );
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200, button: 0 }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 450, clientY: 200, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointermove", { clientX: 400, clientY: 220, buttons: 1 }),
        );
        fake.frame();
        element.dispatchEvent(
            input("pointerup", { clientX: 400, clientY: 220 }),
        );
        expect(events.at(-1)).toEqual(["camera.set", false]);
        expect(events.slice(0, -1).every(([, transient]) => transient)).toBe(
            true,
        );
        const camera = model.get("chart-state").camera;
        expect(camera?.yaw).toBeGreaterThan(0);
        expect(camera?.pitch).toBeGreaterThan(0);
    });

    it("keeps the camera in the bounds, refuses bad values, and loads it from a document", () => {
        const { model } = map({ globe: true });
        expect(
            model.dispatch({
                command: "camera.zoom",
                payload: { factor: 1000 },
            }).ok,
        ).toBe(true);
        expect(model.get("chart-state").camera?.distance).toBe(1.25);
        expect(
            model.dispatch({ command: "camera.orbit", payload: { pitch: 9 } })
                .ok,
        ).toBe(true);
        expect(model.get("chart-state").camera?.pitch).toBe(1.5);
        expect(
            model.dispatch({ command: "camera.zoom", payload: { factor: -1 } })
                .ok,
        ).toBe(false);
        expect(
            model.dispatch({
                command: "camera.pan",
                payload: { by: [1, 2, 3] },
            }).ok,
        ).toBe(true);
        expect(model.get("chart-state").camera?.target).toEqual([1, 2, 3]);
        const layout = createGeoLayout({
            features,
            projection: "orthographic",
        });
        const loaded = createChartModel(
            {
                version: 1,
                axes: [],
                series: [{ id: "regions", kind: "region" }],
                camera: {
                    yaw: 1,
                    pitch: 0.5,
                    distance: 0.5,
                    target: [0, 0, 0],
                },
            },
            { commands: layout.commands },
        );
        expect(loaded.get("chart-state").camera?.yaw).toBe(1);
    });
});
