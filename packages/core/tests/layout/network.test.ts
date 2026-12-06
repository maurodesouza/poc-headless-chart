import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createForceSimulation } from "../../src/layout/force/create-force-simulation.ts";
import { createGraphLayout } from "../../src/layout/force/create-graph-layout.ts";
import { graphData } from "../../src/layout/graph/graph-data.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const ring = (size: number) => ({
    source: Float64Array.from({ length: size }, (_, i) => i),
    target: Float64Array.from({ length: size }, (_, i) => (i + 1) % size),
});

function chart() {
    // a star: hub 0 linked to 1..4, and 4 linked to 5
    const nodes = Array.from({ length: 6 }, (_, i) => ({
        id: `n${i}`,
        value: i === 0 ? 4 : 1,
    }));
    const links = [1, 2, 3, 4].map((i) => ({ source: "n0", target: `n${i}` }));
    links.push({ source: "n4", target: "n5" });
    const result = graphData(nodes, links);
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("nodes", result.value.nodes);
    data.set("links", result.value.links);
    const layout = createGraphLayout();
    const model = createChartModel(
        {
            version: 1,
            axes: [],
            series: [
                { id: "nodes", kind: "node" },
                { id: "links", kind: "link" },
            ],
        },
        { commands: layout.commands },
    );
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    const settle = () => {
        for (let i = 0; i < 400; i++) fake.frame();
    };
    return { engine, model, fake, element, settle };
}

describe("the force simulation", () => {
    it("spreads a ring to its rest length and cools", () => {
        const sim = createForceSimulation(12, ring(12));
        let steps = 0;
        while (sim.step()) steps++;
        expect(steps).toBeGreaterThan(200);
        expect(sim.alpha()).toBeLessThan(0.001);
        const length = (i: number) => {
            const j = (i + 1) % 12;
            return Math.hypot(
                (sim.x[j] as number) - (sim.x[i] as number),
                (sim.y[j] as number) - (sim.y[i] as number),
            );
        };
        for (let i = 0; i < 12; i++) {
            expect(length(i)).toBeGreaterThan(15);
            expect(length(i)).toBeLessThan(80);
        }
        // centred
        const cx = sim.x.reduce((sum, v) => sum + v, 0) / 12;
        expect(Math.abs(cx)).toBeLessThan(1);
    });

    it("is deterministic and keeps a pinned node in place", () => {
        const a = createForceSimulation(30, ring(30));
        const b = createForceSimulation(30, ring(30));
        a.pin(3, 100, -50);
        b.pin(3, 100, -50);
        for (let i = 0; i < 50; i++) {
            a.step();
            b.step();
        }
        expect(Array.from(a.x)).toEqual(Array.from(b.x));
        expect([a.x[3], a.y[3]]).toEqual([100, -50]);
    });

    it("stays finite on coincident nodes (Barnes-Hut on one point)", () => {
        const sim = createForceSimulation(2000, {
            source: new Float64Array(0),
            target: new Float64Array(0),
        });
        for (let i = 0; i < 2000; i++) sim.pin(i, 0, 0);
        for (let i = 0; i < 2000; i++) sim.pin(i, Number.NaN, Number.NaN);
        for (let i = 0; i < 5; i++) sim.step();
        expect(Array.from(sim.x).every(Number.isFinite)).toBe(true);
    });
});

describe("the network layout", () => {
    it("steps on the host's frames until it cools, then stops asking", () => {
        const { engine, fake, settle } = chart();
        const before = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 1,
            );
        fake.frame();
        const after = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 1,
            );
        expect(after?.x).not.toBe(before?.x);
        settle();
        const settled = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 1,
            );
        fake.frame();
        expect(
            engine
                .get("view")
                .layout?.marks.find(
                    (mark) => mark.part === "node" && mark.index === 1,
                )?.x,
        ).toBe(settled?.x);
    });

    it("drags a node: transient pins, one pin committed; unpin frees it", () => {
        const { engine, model, element, settle } = chart();
        settle();
        const node = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 5,
            );
        if (!node) throw new Error("no node");
        const commits: boolean[] = [];
        model.subscribe((event) => {
            if (event.command === "node.pin") commits.push(event.transient);
        });
        element.dispatchEvent(
            input("pointerdown", {
                clientX: node.x,
                clientY: node.y,
                button: 0,
            }),
        );
        element.dispatchEvent(
            input("pointermove", {
                clientX: node.x + 20,
                clientY: node.y + 10,
                buttons: 1,
            }),
        );
        element.dispatchEvent(
            input("pointermove", {
                clientX: node.x + 40,
                clientY: node.y + 20,
                buttons: 1,
            }),
        );
        element.dispatchEvent(
            input("pointerup", { clientX: node.x + 40, clientY: node.y + 20 }),
        );
        expect(commits.at(-1)).toBe(false);
        expect(commits.slice(0, -1).every(Boolean)).toBe(true);
        expect(model.is("node-pinned", { seriesId: "nodes", index: 5 })).toBe(
            true,
        );
        settle();
        const moved = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 5,
            );
        expect(moved?.x).toBeCloseTo(node.x + 40, 0);
        expect(moved?.fields?.pinned).toBe(1);
        expect(model.dispatch({ command: "node.unpin", payload: {} }).ok).toBe(
            true,
        );
        expect(model.get("pinned")).toEqual([]);
        expect(
            model.dispatch({
                command: "node.pin",
                payload: { seriesId: "links", index: 0, x: 0, y: 0 },
            }),
        ).toMatchObject({ ok: false, error: { code: "refused" } });
    });

    it("a cancelled drag (the browser took the touch) leaves the node unpinned, with no commit", () => {
        const { engine, model, element, fake, settle } = chart();
        settle();
        const node = engine
            .get("view")
            .layout?.marks.find(
                (mark) => mark.part === "node" && mark.index === 5,
            );
        if (!node) throw new Error("no node");
        const commits: boolean[] = [];
        model.subscribe((event) => commits.push(event.transient));
        element.dispatchEvent(
            input("pointerdown", { clientX: node.x, clientY: node.y }),
        );
        element.dispatchEvent(
            input("pointermove", {
                clientX: node.x + 30,
                clientY: node.y + 10,
                buttons: 1,
            }),
        );
        fake.frame();
        expect(model.is("node-pinned", { seriesId: "nodes", index: 5 })).toBe(
            true,
        );
        element.dispatchEvent(
            input("pointercancel", {
                clientX: node.x + 30,
                clientY: node.y + 10,
            }),
        );
        expect(model.is("node-pinned", { seriesId: "nodes", index: 5 })).toBe(
            false,
        );
        expect(commits.length).toBeGreaterThan(0);
        expect(commits.every(Boolean)).toBe(true);
    });

    it("walks nodes in row order, neighbours with ArrowDown and back with ArrowUp", () => {
        const { engine } = chart();
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(0);
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(1);
        engine.run("key", { key: "ArrowUp" });
        expect(engine.get("focused-point")?.index).toBe(0);
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(2);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(3);
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            index: 3,
            fields: { degree: 1 },
        });
    });
});
