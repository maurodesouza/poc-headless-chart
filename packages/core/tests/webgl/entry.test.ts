// The WebGL entry is opt-in like the canvas entry (decision 18): the main entry never reaches it.
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const src = join(import.meta.dirname, "..", "..", "src");

function importGraph(entry: string): string[] {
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
    return [...seen].map((file) => file.slice(src.length + 1));
}

describe("the WebGL entry", () => {
    it("is not reached from the main entry, nor from the canvas entry", () => {
        for (const entry of ["index.ts", "canvas.ts"]) {
            const reached = importGraph(join(src, entry));
            expect(
                reached.filter(
                    (file) => file.startsWith("webgl/") || file === "webgl.ts",
                ),
            ).toEqual([]);
        }
    });

    it("reaches the painter, its programs and its host", () => {
        const reached = importGraph(join(src, "webgl.ts"));
        expect(reached).toEqual(
            expect.arrayContaining([
                "webgl/create-webgl-painter.ts",
                "webgl/webgl-programs.ts",
                "webgl/webgl-host.ts",
            ]),
        );
    });
});
