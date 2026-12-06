// The stats entry is opt-in (decisions 41, 44): the main entry reaches none of its modules.
import { describe, expect, it } from "vitest";
import { reachedFrom } from "../fixtures/import-graph.ts";

describe("the stats entry", () => {
    it("is not reached from the main entry", () => {
        expect(
            reachedFrom("index.ts").filter(
                (file) => file.startsWith("stats/") || file === "stats.ts",
            ),
        ).toEqual([]);
    });

    it("reaches the layout and the transforms it draws from", () => {
        expect(reachedFrom("stats.ts")).toEqual(
            expect.arrayContaining([
                "stats/create-stats-layout.ts",
                "transform/downsample-ohlc.ts",
                "transform/summarize-quartiles.ts",
                "scale/create-sequential-scale.ts",
            ]),
        );
    });
});
