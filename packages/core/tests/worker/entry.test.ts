// The worker entry is opt-in like the canvas and WebGL entries (decision 18): the main entry never
// reaches it.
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

describe("the worker entry", () => {
    it("is not reached from the main, canvas or WebGL entries", () => {
        for (const entry of ["index.ts", "canvas.ts", "webgl.ts"]) {
            const reached = importGraph(join(src, entry));
            expect(
                reached.filter(
                    (file) =>
                        file.startsWith("worker/") || file === "worker.ts",
                ),
            ).toEqual([]);
        }
    });

    it("reaches both sides of the painter and its protocol", () => {
        const reached = importGraph(join(src, "worker.ts"));
        expect(reached).toEqual(
            expect.arrayContaining([
                "worker/create-worker-painter.ts",
                "worker/serve-worker-painter.ts",
                "worker/worker-host.ts",
                "worker/worker-protocol.ts",
            ]),
        );
    });
});
