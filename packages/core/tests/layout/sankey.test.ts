import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import {
    type GraphLinkRow,
    graphData,
} from "../../src/layout/graph/graph-data.ts";
import { createSankeyLayout } from "../../src/layout/sankey/create-sankey-layout.ts";
import { layoutSankey } from "../../src/layout/sankey/layout-sankey.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement } from "../fixtures/fake-host.ts";

// energy-like flow: two sources into a hub, the hub out to two sinks, one source straight to a sink
const NODES = ["coal", "gas", "power", "homes", "industry"].map((id) => ({
    id,
}));
const LINKS: GraphLinkRow[] = [
    { source: "coal", target: "power", value: 6 },
    { source: "gas", target: "power", value: 4 },
    { source: "power", target: "homes", value: 3 },
    { source: "power", target: "industry", value: 7 },
    { source: "gas", target: "industry", value: 2 },
];

function chart(links: readonly GraphLinkRow[] = LINKS) {
    const result = graphData(NODES, links);
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("nodes", result.value.nodes);
    data.set("links", result.value.links);
    const layout = createSankeyLayout();
    const model = createChartModel({
        version: 1,
        axes: [],
        series: [
            { id: "nodes", kind: "node" },
            { id: "links", kind: "link" },
        ],
    });
    const engine = createChartEngine({
        model,
        data,
        host: createFakeHost().host,
        layout,
    });
    engine.adapter.attach(fakeElement());
    return { engine, layout, model };
}

describe("the sankey algorithm", () => {
    it("puts nodes in columns by their longest path, sinks last, heights by flow", () => {
        const result = layoutSankey(
            5,
            [
                { source: 0, target: 2, value: 6 },
                { source: 1, target: 2, value: 4 },
                { source: 2, target: 3, value: 3 },
                { source: 2, target: 4, value: 7 },
                { source: 1, target: 4, value: 2 },
            ],
            { width: 300, height: 200 },
        );
        if (!result.ok) throw new Error(result.error.message);
        const { nodes, links, layers } = result.value;
        expect(layers).toBe(3);
        expect(nodes.map((node) => node.layer)).toEqual([0, 0, 1, 2, 2]);
        expect(nodes[2]?.value).toBe(10);
        // one vertical scale: a node's height over its value is the same everywhere
        const ky = ((nodes[2]?.y1 ?? 0) - (nodes[2]?.y0 ?? 0)) / 10;
        expect(((nodes[4]?.y1 ?? 0) - (nodes[4]?.y0 ?? 0)) / 9).toBeCloseTo(ky);
        expect(links[3]?.thickness).toBeCloseTo(7 * ky);
        for (const node of nodes) {
            expect(node.y0).toBeGreaterThanOrEqual(-1e-9);
            expect(node.y1).toBeLessThanOrEqual(200 + 1e-9);
        }
        // the bands leaving the hub stack inside it
        const hub = nodes[2];
        for (const link of links.filter((entry) => entry.source === 2)) {
            expect(link.y0 - link.thickness / 2).toBeGreaterThanOrEqual(
                (hub?.y0 ?? 0) - 1e-9,
            );
            expect(link.y0 + link.thickness / 2).toBeLessThanOrEqual(
                (hub?.y1 ?? 0) + 1e-9,
            );
        }
        expect(nodes[4]?.x1).toBeCloseTo(300);
    });

    it("refuses a cycle and a link to no node as typed results", () => {
        expect(
            layoutSankey(
                2,
                [
                    { source: 0, target: 1, value: 1 },
                    { source: 1, target: 0, value: 1 },
                ],
                { width: 100, height: 100 },
            ),
        ).toMatchObject({ ok: false, error: { code: "refused" } });
        expect(
            layoutSankey(1, [{ source: 0, target: 3, value: 1 }], {
                width: 100,
                height: 100,
            }),
        ).toMatchObject({
            ok: false,
            error: { code: "invalid_payload", path: "/0" },
        });
    });
});

describe("the sankey layout", () => {
    it("draws node bars over link ribbons", () => {
        const { engine, layout } = chart();
        const marks = engine.get("view").layout?.marks ?? [];
        expect(marks.filter((mark) => mark.part === "link")).toHaveLength(5);
        expect(marks.filter((mark) => mark.part === "node")).toHaveLength(5);
        expect(marks[0]?.shape.type).toBe("ribbon");
        expect(marks.at(-1)?.shape.type).toBe("rect");
        expect(layout.error()).toBeNull();
    });

    it("draws nothing for a cycle and says why", () => {
        const { engine, layout } = chart([
            ...LINKS,
            { source: "homes", target: "coal", value: 1 },
        ]);
        expect(engine.get("view").layout?.marks).toEqual([]);
        expect(layout.error()?.code).toBe("refused");
    });

    it("walks columns, then follows the links by keyboard", () => {
        const { engine } = chart();
        engine.run("key", { key: "ArrowDown" });
        const first = engine.get("focused-point");
        expect(first?.seriesId).toBe("nodes");
        expect([0, 1]).toContain(first?.index);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(2);
        engine.run("key", { key: ">" });
        expect(engine.get("focused-point")?.seriesId).toBe("links");
        engine.run("key", { key: "<" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "nodes",
            index: 2,
        });
        engine.run("key", { key: ">" });
        engine.run("key", { key: ">" });
        expect(engine.get("focused-point")?.seriesId).toBe("nodes");
        expect([3, 4]).toContain(engine.get("focused-point")?.index);
    });
});

describe("the sankey's announcements", () => {
    it("say a node's flow and its place in its column, a link's value among its source's", () => {
        const { engine } = chart();
        engine.run("key", { key: "ArrowDown" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            seriesId: "nodes",
            index: 2,
            y: 10,
            position: 1,
            count: 1,
        });
        engine.run("key", { key: ">" });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            seriesId: "links",
            count: 2,
            fields: { source: 2 },
        });
    });
});
