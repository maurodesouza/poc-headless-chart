// The adapter's worker entry is opt-in, like the canvas and WebGL entries: neither the main,
// canvas nor WebGL entry reaches `@poc/chart/worker` or the adapter's worker folder.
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

describe("the adapter's worker entry", () => {
    it("is reached from neither the main, canvas nor WebGL entry", () => {
        for (const entry of ["index.ts", "canvas.ts", "webgl.ts"]) {
            const files = reached(join(src, entry));
            const paths = [...files.keys()].map((file) =>
                file.slice(src.length + 1),
            );
            expect(
                paths.filter(
                    (path) =>
                        path.startsWith("worker/") || path === "worker.ts",
                ),
            ).toEqual([]);
            expect(
                [...files.entries()]
                    .filter(([, source]) =>
                        source.includes('"@poc/chart/worker"'),
                    )
                    .map(([file]) => file),
            ).toEqual([]);
        }
    });

    it("renders ChartWorkerCanvas from the core's worker painter", () => {
        const files = reached(join(src, "worker.ts"));
        expect(
            [...files.entries()].some(([, source]) =>
                source.includes('"@poc/chart/worker"'),
            ),
        ).toBe(true);
    });
});
