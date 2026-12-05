import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
/** The comparison libraries: only the private baseline app may install or import them. */
const BASELINE_ONLY = ["echarts", "uplot", "zrender", "recharts"];

function listFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? listFiles(path) : [path];
    });
}

const packages = readdirSync(join(root, "packages"));

// AGENTS.md rule 6: ECharts, uPlot and Recharts are comparison points, installed in baseline/ only.
describe("the baseline libraries", () => {
    it("are in no package's manifest", () => {
        for (const name of [
            ...packages.map((dir) => `packages/${dir}`),
            "playground",
        ]) {
            const manifest = JSON.parse(
                readFileSync(join(root, name, "package.json"), "utf8"),
            ) as Record<string, Record<string, string> | undefined>;
            for (const field of [
                "dependencies",
                "devDependencies",
                "peerDependencies",
            ]) {
                for (const library of BASELINE_ONLY) {
                    expect(manifest[field]?.[library], `${name} ${field}`).toBe(
                        undefined,
                    );
                }
            }
        }
    });

    it("are imported by no package source and no playground source", () => {
        const pattern = new RegExp(
            `from\\s+["'](?:${BASELINE_ONLY.join("|")})(?:/[^"']*)?["']|import\\(\\s*["'](?:${BASELINE_ONLY.join("|")})`,
        );
        const files = [
            ...packages.flatMap((dir) =>
                listFiles(join(root, "packages", dir, "src")),
            ),
            ...listFiles(join(root, "playground", "src")),
        ];
        expect(
            files.filter((file) => pattern.test(readFileSync(file, "utf8"))),
        ).toEqual([]);
    });

    it("are devDependencies of the private baseline app only", () => {
        const manifest = JSON.parse(
            readFileSync(join(root, "baseline", "package.json"), "utf8"),
        ) as { private?: boolean; dependencies?: Record<string, string> };
        expect(manifest.private).toBe(true);
        expect(manifest.dependencies ?? {}).toEqual({});
    });
});
