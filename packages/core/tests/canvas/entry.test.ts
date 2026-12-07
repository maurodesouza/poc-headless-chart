// The canvas entry is opt-in (Fragiola core-and-adapters.md): nothing the main entry imports,
// directly or through another module, is under src/canvas/ or is the canvas entry itself.
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(import.meta.dirname, "..", "..", "src");

/** Every module a module imports, transitively (relative imports, which is all the core has). */
function importGraph(entry: string): Set<string> {
    const seen = new Set<string>();
    const visit = (file: string) => {
        if (seen.has(file)) return;
        seen.add(file);
        const source = readFileSync(file, "utf8");
        for (const match of source.matchAll(
            /(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+)"/g,
        )) {
            visit(normalize(join(dirname(file), match[1] as string)));
        }
    };
    visit(entry);
    return seen;
}

describe("the canvas entry", () => {
    it("is not reached from the main entry", () => {
        const reached = [...importGraph(join(src, "index.ts"))].map((file) =>
            file.slice(src.length + 1),
        );
        expect(reached.length).toBeGreaterThan(20);
        expect(
            reached.filter(
                (file) => file.startsWith("canvas/") || file === "canvas.ts",
            ),
        ).toEqual([]);
    });

    it("reaches the painter, the tokens and the backing store", () => {
        const reached = [...importGraph(join(src, "canvas.ts"))].map((file) =>
            file.slice(src.length + 1),
        );
        expect(reached).toEqual(
            expect.arrayContaining([
                "canvas/create-canvas-painter.ts",
                "canvas/read-chart-tokens.ts",
                "geometry/backing-store.ts",
                "canvas/canvas-host.ts",
            ]),
        );
    });
});
