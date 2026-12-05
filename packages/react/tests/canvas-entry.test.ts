// The adapter's canvas entry is opt-in, like the core's: nothing the main entry reaches imports
// `@poc/chart/canvas` or the adapter's canvas folder.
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

describe("the adapter's canvas entry", () => {
    it("is not reached from the main entry, which never imports the core's canvas entry", () => {
        const files = reached(join(src, "index.ts"));
        expect(files.size).toBeGreaterThan(20);
        const paths = [...files.keys()].map((file) =>
            file.slice(src.length + 1),
        );
        expect(
            paths.filter(
                (path) => path.startsWith("canvas/") || path === "canvas.ts",
            ),
        ).toEqual([]);
        expect(
            [...files.entries()]
                .filter(([, source]) => source.includes('"@poc/chart/canvas"'))
                .map(([file]) => file),
        ).toEqual([]);
    });
});
