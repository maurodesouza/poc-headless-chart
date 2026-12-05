import { describe, expect, it } from "vitest";
import {
    isLayoutName,
    isLooseSourceFile,
    layoutProblems,
} from "../scripts/check-layout.ts";

// `pnpm check` runs scripts/check-layout.ts over `git ls-files`.
describe("the source layout check", () => {
    it("takes kebab-case names, with their suffixes", () => {
        for (const name of [
            "chart-line.tsx",
            "use-chart-hover.ts",
            "create-linear-scale.ts",
            "time-ticks.test.ts",
            "index.d.ts",
            "vitest.config.ts",
            "e2e",
            "line-1m",
        ]) {
            expect(isLayoutName(name), name).toBe(true);
        }
    });

    it("refuses any other case", () => {
        for (const name of [
            "ChartLine.tsx",
            "linearScale.ts",
            "time_ticks.ts",
            "TimeTicks.test.ts",
            "Line-path.ts",
            "line--path.ts",
            "-line.ts",
        ]) {
            expect(isLayoutName(name), name).toBe(false);
        }
    });

    it("keeps the fixed names, a tool's dot names, and checks what follows an underscore", () => {
        expect(isLayoutName("README.md")).toBe(true);
        expect(isLayoutName("LICENSE")).toBe(true);
        expect(isLayoutName(".github")).toBe(true);
        expect(isLayoutName("_kit")).toBe(true);
        expect(isLayoutName("_Kit")).toBe(false);
    });

    it("finds a non-entry file at the root of a package's src/", () => {
        expect(isLooseSourceFile("packages/core/src/scale.ts")).toBe(true);
        expect(isLooseSourceFile("packages/react/src/root.tsx")).toBe(true);
        expect(isLooseSourceFile("packages/core/src/index.ts")).toBe(false);
        expect(isLooseSourceFile("packages/react/src/parts.ts")).toBe(false);
        expect(
            isLooseSourceFile("packages/core/src/scale/create-linear-scale.ts"),
        ).toBe(false);
        expect(isLooseSourceFile("playground/src/main.tsx")).toBe(false);
    });

    it("reports each bad name once, with the folder it belongs to", () => {
        expect(
            layoutProblems([
                "packages/core/src/scale/LinearScale.ts",
                "playground/src/scenarios/Bad_Dir/a.tsx",
                "playground/src/scenarios/Bad_Dir/b.tsx",
                ".github/workflows/CI.yml",
                "packages/react/src/foo.ts",
                "packages/react/src/components/chart-line.tsx",
            ]),
        ).toEqual([
            "packages/core/src/scale/LinearScale.ts: not kebab-case",
            "playground/src/scenarios/Bad_Dir: not kebab-case",
            expect.stringMatching(
                /^packages\/react\/src\/foo\.ts: a package's src\/ root/,
            ),
        ]);
    });
});
