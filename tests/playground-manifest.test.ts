import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SCENARIOS } from "../playground/src/scenarios/scenarios.ts";

const scenariosDir = join(
    import.meta.dirname,
    "..",
    "playground",
    "src",
    "scenarios",
);

/** The scenario folders: every directory of playground/src/scenarios. */
function folders(): string[] {
    return readdirSync(scenariosDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
}

// A scenario is served at `/<id>` from `./<id>/<id>.tsx` (playground/src/app/app.tsx): the
// manifest, the folders and the imports must agree.
describe("the playground manifest", () => {
    it("lists every scenario folder, and only those", () => {
        expect(SCENARIOS.map((scenario) => scenario.id).sort()).toEqual(
            folders(),
        );
    });

    it("loads each scenario from its own folder", () => {
        const source = readFileSync(join(scenariosDir, "scenarios.ts"), "utf8");
        for (const { id } of SCENARIOS) {
            expect(source).toContain(`import("./${id}/${id}.tsx")`);
        }
    });

    it("has unique, kebab-case ids", () => {
        const ids = SCENARIOS.map((scenario) => scenario.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) {
            expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        }
    });
});
