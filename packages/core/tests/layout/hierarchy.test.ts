import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { ancestorsOf } from "../../src/layout/hierarchy/ancestors-of.ts";
import { createHierarchyLayout } from "../../src/layout/hierarchy/create-hierarchy-layout.ts";
import {
    type HierarchyRow,
    hierarchyData,
    hierarchyOf,
} from "../../src/layout/hierarchy/hierarchy-data.ts";
import { layoutPartition } from "../../src/layout/partition/layout-partition.ts";
import { layoutTreemap } from "../../src/layout/treemap/layout-treemap.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

// a root "all" (4 + 2 + 2 = 8) with "a" (a1 1, a2 3), "b" 2 and "c" (c1 2)
const ROWS: HierarchyRow[] = [
    { id: "all" },
    { id: "a", parentId: "all" },
    { id: "a1", parentId: "a", value: 1 },
    { id: "a2", parentId: "a", value: 3 },
    { id: "b", parentId: "all", value: 2 },
    { id: "c", parentId: "all" },
    { id: "c1", parentId: "c", value: 2 },
];

function stored(rows: readonly HierarchyRow[] = ROWS) {
    const result = hierarchyData(rows);
    if (!result.ok) throw new Error(result.error.message);
    const data = createChartData();
    data.set("tree", result.value.values);
    return { data, ids: result.value.ids };
}

function chart(
    kind: "treemap" | "sunburst" | "icicle",
    rows: readonly HierarchyRow[] = ROWS,
) {
    const { data, ids } = stored(rows);
    const document: ChartDocument = {
        version: 1,
        axes: [],
        series: [{ id: "tree", kind }],
    };
    const layout = createHierarchyLayout({ padding: 0 });
    const model = createChartModel(document, { commands: layout.commands });
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    return { data, ids, model, engine, element, fake };
}

const marksOf = (engine: ReturnType<typeof chart>["engine"]) =>
    engine.get("view").layout?.marks ?? [];

describe("hierarchy data", () => {
    it("keeps rows as a series and sums subtrees", () => {
        const { data } = stored();
        const tree = hierarchyOf(
            data.get("tree") as NonNullable<ReturnType<typeof data.get>>,
        );
        expect(tree.roots).toEqual([0]);
        expect(Array.from(tree.sums)).toEqual([8, 4, 1, 3, 2, 2, 2]);
        expect(Array.from(tree.depth)).toEqual([1, 2, 3, 3, 2, 2, 3]);
        expect(ancestorsOf(tree, 3)).toEqual([0, 1]);
    });

    it("refuses a duplicate id, an unknown parent and a cycle as typed results", () => {
        expect(hierarchyData([{ id: "x" }, { id: "x" }])).toMatchObject({
            ok: false,
            error: { code: "invalid_payload", path: "/1/id" },
        });
        expect(hierarchyData([{ id: "x", parentId: "nope" }])).toMatchObject({
            ok: false,
            error: { code: "not_found", path: "/0/parentId" },
        });
        expect(
            hierarchyData([
                { id: "x", parentId: "y" },
                { id: "y", parentId: "x" },
            ]).ok,
        ).toBe(false);
    });
});

describe("treemap and partition algorithms", () => {
    it("squarifies: areas follow the values, inside the rectangle, without overlap", () => {
        const { data } = stored();
        const tree = hierarchyOf(
            data.get("tree") as NonNullable<ReturnType<typeof data.get>>,
        );
        const rects = layoutTreemap(
            tree,
            0,
            { x: 0, y: 0, width: 80, height: 100 },
            { padding: 0 },
        );
        const area = (index: number) => {
            const rect = rects.find((entry) => entry.index === index);
            return rect ? rect.width * rect.height : 0;
        };
        expect(area(1)).toBeCloseTo(4000);
        expect(area(4)).toBeCloseTo(2000);
        expect(area(3)).toBeCloseTo(3000);
        for (const rect of rects) {
            expect(rect.x).toBeGreaterThanOrEqual(-1e-9);
            expect(rect.y + rect.height).toBeLessThanOrEqual(100 + 1e-9);
        }
        const top = rects.filter((rect) => rect.depth === 1);
        for (const a of top)
            for (const b of top) {
                if (a === b) continue;
                const overlap =
                    Math.min(a.x + a.width, b.x + b.width) -
                        Math.max(a.x, b.x) >
                        1e-9 &&
                    Math.min(a.y + a.height, b.y + b.height) -
                        Math.max(a.y, b.y) >
                        1e-9;
                expect(overlap).toBe(false);
            }
    });

    it("partitions spans by value, depth by level", () => {
        const { data } = stored();
        const tree = hierarchyOf(
            data.get("tree") as NonNullable<ReturnType<typeof data.get>>,
        );
        const cells = layoutPartition(tree, -1);
        expect(cells[0]).toEqual({ index: 0, from: 0, to: 1, depth: 1 });
        expect(cells.find((cell) => cell.index === 3)).toMatchObject({
            from: 0.125,
            to: 0.5,
            depth: 3,
        });
        expect(layoutPartition(tree, 1).map((cell) => cell.depth)).toEqual([
            0, 1, 1,
        ]);
        expect(
            layoutPartition(tree, -1, 2).every((cell) => cell.depth <= 2),
        ).toBe(true);
    });
});

describe("a parent worth more than its children", () => {
    // `p` is 10 on its own; its children only sum to 5, so they take half of its span or area
    const rows: HierarchyRow[] = [
        { id: "p", value: 10 },
        { id: "k1", parentId: "p", value: 2 },
        { id: "k2", parentId: "p", value: 3 },
    ];
    const tree = () => {
        const { data } = stored(rows);
        return hierarchyOf(
            data.get("tree") as NonNullable<ReturnType<typeof data.get>>,
        );
    };

    it("a partition gives the children their share of the parent's span", () => {
        const cells = layoutPartition(tree(), -1);
        const spans = cells
            .filter((cell) => cell.depth === 2)
            .map((cell) => cell.to - cell.from);
        expect(spans.reduce((sum, span) => sum + span, 0)).toBeCloseTo(0.5);
        expect(spans[0]).toBeCloseTo(0.2);
    });

    it("a treemap gives the children their share of the parent's area", () => {
        const cells = layoutTreemap(
            tree(),
            -1,
            { x: 0, y: 0, width: 100, height: 100 },
            { padding: 0 },
        );
        const area = cells
            .filter((cell) => cell.depth === 2)
            .reduce((sum, cell) => sum + cell.width * cell.height, 0);
        expect(area).toBeCloseTo(5000);
    });
});

describe("the hierarchy layout", () => {
    it("draws a sunburst as rings of arcs, a ring per level", () => {
        const { engine } = chart("sunburst");
        const marks = marksOf(engine);
        expect(marks).toHaveLength(7);
        const leaf = marks.find((mark) => mark.index === 3);
        if (leaf?.shape.type !== "arc") throw new Error("not an arc");
        expect(leaf.shape.startAngle).toBeCloseTo(Math.PI / 4);
        expect(leaf.shape.endAngle).toBeCloseTo(Math.PI);
        expect(leaf.depth).toBe(3);
        expect(leaf.fields?.share).toBeCloseTo(3 / 8);
    });

    it("draws an icicle as columns of rectangles", () => {
        const { engine } = chart("icicle");
        const marks = marksOf(engine);
        expect(marks.every((mark) => mark.shape.type === "rect")).toBe(true);
        const root = marks.find((mark) => mark.index === 0);
        expect(root?.shape).toMatchObject({ x: 0.5, y: 0.5 });
    });

    it("walks the tree by keyboard and announces the path", () => {
        const { engine } = chart("treemap");
        const keymap = engine.get("keymap");
        expect(keymap.find((entry) => entry.key === "ArrowDown")?.action).toBe(
            "child",
        );
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(0);
        engine.run("key", { key: "ArrowDown" });
        // the root's children in drawing order: largest first (a 4, then b and c 2)
        expect(engine.get("focused-point")?.index).toBe(1);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).not.toBe(1);
        engine.run("key", { key: "ArrowLeft" });
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(3);
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            index: 3,
            path: [0, 1],
            fields: { share: 3 / 8, children: 0 },
        });
        engine.run("key", { key: "ArrowUp" });
        expect(engine.get("focused-point")?.index).toBe(1);
    });

    it("drills by key, by double click and through untrusted JSON", () => {
        const { engine, model, element, fake } = chart("treemap");
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowDown" });
        engine.run("key", { key: "+" });
        expect(model.get("drill")).toEqual({ seriesId: "tree", index: 1 });
        expect(engine.get("announcement")).toMatchObject({
            kind: "drill",
            path: [0],
        });
        // drilled into "a": only a1 and a2 are drawn, filling the plot
        expect(
            marksOf(engine)
                .map((mark) => mark.index)
                .sort(),
        ).toEqual([2, 3]);
        engine.run("key", { key: "-" });
        expect(model.get("drill")).toEqual({ seriesId: "tree", index: 0 });
        expect(
            model.dispatch({
                command: "hierarchy.drill",
                payload: { point: null },
            }).ok,
        ).toBe(true);
        expect(model.get("drill")).toBeNull();
        expect(
            model.dispatch({
                command: "hierarchy.drill",
                payload: { point: { seriesId: "tree" } },
            }),
        ).toMatchObject({ ok: false, error: { code: "invalid_payload" } });
        // a double click on the leaf a2 (top left) drills into its parent "a"
        element.dispatchEvent(input("dblclick", { clientX: 10, clientY: 10 }));
        fake.frame();
        expect(model.get("drill")).toEqual({ seriesId: "tree", index: 1 });
    });

    it("refuses to drill a series that is not a hierarchy", () => {
        const model = createChartModel(
            { version: 1, axes: [], series: [{ id: "p", kind: "pie" }] },
            { commands: createHierarchyLayout().commands },
        );
        expect(
            model.run("hierarchy.drill", {
                point: { seriesId: "p", index: 1 },
            }),
        ).toMatchObject({ ok: false, error: { code: "refused" } });
    });
});
