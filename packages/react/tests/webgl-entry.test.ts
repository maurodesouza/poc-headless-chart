// The adapter's WebGL entry is opt-in, like the canvas entry: neither the main entry nor the
// canvas entry reaches `@poc/chart/webgl` or the adapter's webgl folder.
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(import.meta.dirname, "..", "src");

function reached(entry: string): Map<string, string> {
    const seen = new Map<string, string>();
    const visit = (file: string) => {
        if (seen.has(file)) return;
        const source = readFileSync(file, "utf8");
        seen.set(file, source);
        for (const match of source.matchAll(
            /(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+)"/g,
        )) {
            visit(normalize(join(dirname(file), match[1] as string)));
        }
    };
    visit(entry);
    return seen;
}

describe("the adapter's WebGL entry", () => {
    it("is reached from neither the main entry nor the canvas entry", () => {
        for (const entry of ["index.ts", "canvas.ts"]) {
            const files = reached(join(src, entry));
            const paths = [...files.keys()].map((file) =>
                file.slice(src.length + 1),
            );
            expect(
                paths.filter(
                    (path) => path.startsWith("webgl/") || path === "webgl.ts",
                ),
            ).toEqual([]);
            expect(
                [...files.entries()]
                    .filter(([, source]) =>
                        source.includes('"@poc/chart/webgl"'),
                    )
                    .map(([file]) => file),
            ).toEqual([]);
        }
    });

    it("renders ChartWebgl from the core's WebGL painter", () => {
        const files = reached(join(src, "webgl.ts"));
        expect(
            [...files.entries()].some(([, source]) =>
                source.includes('"@poc/chart/webgl"'),
            ),
        ).toBe(true);
    });
});
