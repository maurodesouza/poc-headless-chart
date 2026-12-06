// The modules an entry reaches, transitively (relative imports, which is all the core has): the
// opt-in entries' tests check that the main entry reaches none of a family's modules.
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

export const SRC = join(import.meta.dirname, "..", "..", "src");

/** The files an entry reaches, relative to `src/`. */
export function reachedFrom(entry: string): string[] {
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
    visit(join(SRC, entry));
    return [...seen].map((file) => file.slice(SRC.length + 1));
}
