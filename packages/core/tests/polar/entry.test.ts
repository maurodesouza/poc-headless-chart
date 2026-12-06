// The polar entry is opt-in (decision 41): the main entry reaches none of its modules.
import { describe, expect, it } from "vitest";
import { reachedFrom } from "../fixtures/import-graph.ts";

describe("the polar entry", () => {
    it("is not reached from the main entry", () => {
        const reached = reachedFrom("index.ts");
        expect(reached.length).toBeGreaterThan(20);
        expect(
            reached.filter(
                (file) =>
                    file.startsWith("polar/") ||
                    file === "polar.ts" ||
                    file === "coord/create-polar.ts",
            ),
        ).toEqual([]);
    });

    it("reaches the polar system, the layout and its command", () => {
        expect(reachedFrom("polar.ts")).toEqual(
            expect.arrayContaining([
                "coord/create-polar.ts",
                "polar/create-polar-layout.ts",
                "polar/slice-explode.ts",
                "marks/create-layout-view.ts",
            ]),
        );
    });
});
