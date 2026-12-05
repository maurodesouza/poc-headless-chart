import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const workflow = () => read(".github/workflows/ci.yml");

/** The manifests of the workspace: the root, every package and every app. */
function manifests(): string[] {
    const dirs = [".", "playground", "baseline", "e2e"];
    for (const entry of readdirSync(join(root, "packages"), {
        withFileTypes: true,
    })) {
        if (entry.isDirectory()) {
            dirs.push(`packages/${entry.name}`);
        }
    }
    return dirs.map((dir) => read(`${dir}/package.json`));
}

function pinnedPlaywright(): Set<string> {
    const versions = new Set<string>();
    for (const manifest of manifests()) {
        const json = JSON.parse(manifest) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        const version =
            json.devDependencies?.["@playwright/test"] ??
            json.dependencies?.["@playwright/test"];
        if (version !== undefined) {
            versions.add(version);
        }
    }
    return versions;
}

// The E2E job runs in Playwright's image instead of installing the browsers (Fragiola guidelines,
// repository.md#ci): its browsers are the ones of its version, so the tag follows @playwright/test.
describe("the CI workflow", () => {
    it("runs the E2E job in the image of the Playwright the suite pins", () => {
        const versions = pinnedPlaywright();
        expect(versions.size).toBe(1);
        const images = [
            ...workflow().matchAll(
                /mcr\.microsoft\.com\/playwright:v([\d.]+)-noble/g,
            ),
        ].map((match) => match[1]);
        expect(images.length).toBeGreaterThan(0);
        expect(new Set(images)).toEqual(versions);
    });

    it("pins @playwright/test to an exact version", () => {
        for (const version of pinnedPlaywright()) {
            expect(version).toMatch(/^\d+\.\d+\.\d+$/);
        }
    });

    it("installs no browser", () => {
        expect(workflow()).not.toContain("playwright install");
    });

    it("runs Checks and E2E, never the performance harness", () => {
        for (const command of [
            "pnpm check",
            "pnpm typecheck",
            "pnpm test",
            "pnpm build",
            "pnpm e2e",
        ]) {
            expect(workflow()).toContain(`- run: ${command}`);
        }
        expect(workflow()).not.toMatch(/run: pnpm (?:perf|bench)\b/);
    });

    it("pins every dependency to an exact version", () => {
        for (const manifest of manifests()) {
            const json = JSON.parse(manifest) as Record<
                string,
                Record<string, string> | undefined
            >;
            for (const field of ["dependencies", "devDependencies"]) {
                for (const [name, version] of Object.entries(
                    json[field] ?? {},
                )) {
                    expect(
                        version === "workspace:*" ||
                            /^\d+\.\d+\.\d+$/.test(version),
                        `${name}@${version}`,
                    ).toBe(true);
                }
            }
        }
    });
});
