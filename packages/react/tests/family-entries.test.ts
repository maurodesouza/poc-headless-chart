// The adapter's family entries are opt-in like the core's (decision 41): nothing the main entry
// reaches imports a family entry of the core.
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

describe("the adapter's family entries", () => {
    it("are not reached from the main entry", () => {
        const files = reached(join(src, "index.ts"));
        expect(files.size).toBeGreaterThan(20);
        expect(
            [...files.entries()]
                .filter(([, source]) =>
                    /"@poc\/chart\/(polar|stats|layout|geo)"/.test(source),
                )
                .map(([file]) => file),
        ).toEqual([]);
    });
});
