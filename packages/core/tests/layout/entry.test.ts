// The layout entry is opt-in (decisions 41, 43): the main entry reaches none of its modules.
import { describe, expect, it } from "vitest";
import { LAYOUT_COMMANDS } from "../../src/layout.ts";
import { reachedFrom } from "../fixtures/import-graph.ts";

describe("the layout entry", () => {
    it("is not reached from the main entry nor the polar one", () => {
        for (const entry of ["index.ts", "polar.ts"]) {
            expect(
                reachedFrom(entry).filter(
                    (file) =>
                        file.startsWith("layout/") || file === "layout.ts",
                ),
            ).toEqual([]);
        }
    });

    it("reaches the hierarchy, flow and network layouts and their commands", () => {
        expect(reachedFrom("layout.ts")).toEqual(
            expect.arrayContaining([
                "layout/hierarchy/create-hierarchy-layout.ts",
                "layout/sankey/create-sankey-layout.ts",
                "layout/force/create-graph-layout.ts",
                "marks/create-layout-view.ts",
            ]),
        );
        expect(LAYOUT_COMMANDS.map((entry) => entry.name)).toEqual([
            "hierarchy.drill",
            "node.pin",
            "node.unpin",
        ]);
    });
});
