// The core's rules (AGENTS.md rules 1 and 2; Fragiola guidelines, core-and-adapters.md), as code.
// Each rule is a function over the package's sources, run on the real core and on a seeded
// violation, so a rule that stops finding anything fails here instead of passing silently.
// Shape adapted from Dockable (fragiola/dockable, packages/core/tests/guard.test.ts), same author
// and licence.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const src = join(root, "src");

interface SourceFile {
    /** relative to the package: `src/engine/view.ts` */
    readonly path: string;
    readonly source: string;
}

function listFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? listFiles(path) : [path];
    });
}

function coreFiles(): SourceFile[] {
    return listFiles(src).map((path) => ({
        path: relative(root, path),
        source: readFileSync(path, "utf8"),
    }));
}

/** Source text with comments and string literals blanked out, so only code is scanned. */
function codeOnly(source: string): string {
    return source.replace(
        /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g,
        (match) => (match.startsWith("/") ? "" : '""'),
    );
}

/** The exported declarations of a source (comments and strings blanked): each up to its end. */
function exportedDeclarations(source: string): string[] {
    const declarations: string[] = [];
    const lines = source.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        if (!line.startsWith("export ")) {
            continue;
        }
        const block = [line];
        if (!/;\s*$/.test(line) && !/^export \{.*\}.*;?$/.test(line)) {
            for (let j = i + 1; j < lines.length; j++) {
                const next = lines[j] ?? "";
                block.push(next);
                if (/^[}\]);]/.test(next)) {
                    break;
                }
            }
        }
        declarations.push(block.join("\n"));
    }
    return declarations;
}

const IMPORT_FRAMEWORK =
    /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](?:react|react-dom|vue|@vue\/[^"']+|@angular\/[^"']+|svelte|solid-js)(?:\/[^"']*)?["']/;

const GLOBAL_DOM =
    /(?<![.\w$])(document|window|requestAnimationFrame|cancelAnimationFrame|requestIdleCallback|cancelIdleCallback|setTimeout|clearTimeout|ResizeObserver|getComputedStyle|navigator|localStorage|sessionStorage|crypto)\b(?!\s*:)/;

/** A style write: `.style.x =`, `.style.setProperty(`, `.style.cssText`, `setAttribute("style"`. */
const STYLE_WRITE =
    /\.style\s*(?:\.\s*\w+\s*=(?!=)|\[[^\]]+\]\s*=(?!=)|\.\s*(?:setProperty|removeProperty|cssText)\b)|setAttribute\(\s*"style"/;

/** The one file allowed to write style, and the properties it may write. */
const STRUCTURAL_STYLE_FILE = "src/engine/structural-style.ts";
const STRUCTURAL_PROPERTIES = ["touch-action"];

const rules = {
    /** no framework import (React, Vue, Angular, Svelte, Solid) */
    framework: (files: readonly SourceFile[]) =>
        files
            .filter((file) => IMPORT_FRAMEWORK.test(file.source))
            .map((file) => file.path),

    /** no global DOM or scheduling: only through an injected host or `ownerDocument.defaultView` */
    globals: (files: readonly SourceFile[]) =>
        files.flatMap((file) => {
            const match = GLOBAL_DOM.exec(codeOnly(file.source));
            return match ? [`${file.path}: ${match[0]}`] : [];
        }),

    /** no style write outside the structural-style file */
    style: (files: readonly SourceFile[]) =>
        files
            .filter((file) => file.path !== STRUCTURAL_STYLE_FILE)
            .filter((file) =>
                STYLE_WRITE.test(
                    // the string of `setAttribute("style"` must stay visible
                    file.source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ""),
                ),
            )
            .map((file) => file.path),

    /** the structural-style file writes only the pinned properties */
    structuralProperties: (files: readonly SourceFile[]) =>
        files
            .filter((file) => file.path === STRUCTURAL_STYLE_FILE)
            .flatMap((file) =>
                [
                    ...file.source.matchAll(
                        /(?:setProperty|removeProperty)\(\s*"([^"]+)"/g,
                    ),
                ]
                    .map((match) => match[1] ?? "")
                    .filter((name) => !STRUCTURAL_PROPERTIES.includes(name)),
            ),

    /** no `any` in exported declarations */
    any: (files: readonly SourceFile[]) =>
        files.flatMap((file) =>
            exportedDeclarations(codeOnly(file.source))
                .filter((declaration) => /\bany\b/.test(declaration))
                .map(
                    (declaration) =>
                        `${file.path}: ${declaration.slice(0, 80)}`,
                ),
        ),

    /** zero runtime (and peer) dependencies */
    dependencies: (manifest: Record<string, unknown>) => [
        ...Object.keys((manifest.dependencies as object | undefined) ?? {}),
        ...Object.keys((manifest.peerDependencies as object | undefined) ?? {}),
    ],
};

describe("core package guard", () => {
    const files = coreFiles();
    const manifest = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8"),
    ) as Record<string, unknown>;

    it("has zero runtime dependencies", () => {
        expect(rules.dependencies(manifest)).toEqual([]);
    });

    it("never imports a framework", () => {
        expect(rules.framework(files)).toEqual([]);
    });

    it("never touches global document, window, frame, idle or timer scheduling, or ResizeObserver", () => {
        expect(rules.globals(files)).toEqual([]);
    });

    it("writes style only in src/engine/structural-style.ts, and only the pinned properties", () => {
        expect(rules.style(files)).toEqual([]);
        expect(rules.structuralProperties(files)).toEqual([]);
    });

    it("has no `any` in its exported declarations", () => {
        expect(rules.any(files)).toEqual([]);
    });
});

// Seeded violations: each rule must find its own.
describe("the guard's rules, on seeded violations", () => {
    const file = (source: string, path = "src/seeded/seeded.ts") => [
        { path, source },
    ];

    it("finds a runtime dependency", () => {
        expect(rules.dependencies({ dependencies: { d3: "7.0.0" } })).toEqual([
            "d3",
        ]);
        expect(
            rules.dependencies({ peerDependencies: { react: "^19" } }),
        ).toEqual(["react"]);
        expect(rules.dependencies({ devDependencies: { x: "1" } })).toEqual([]);
    });

    it("finds a framework import", () => {
        expect(
            rules.framework(file('import { useState } from "react";')),
        ).toHaveLength(1);
        expect(
            rules.framework(file('import type { Ref } from "vue";')),
        ).toHaveLength(1);
        expect(
            rules.framework(file('import { x } from "./reactive.ts";')),
        ).toEqual([]);
    });

    it("finds a global, but not a member, a parameter, a comment or a string", () => {
        expect(
            rules.globals(file("const el = document.createElement('g');")),
        ).toHaveLength(1);
        expect(
            rules.globals(file("requestAnimationFrame(tick);")),
        ).toHaveLength(1);
        expect(
            rules.globals(file("const observer = new ResizeObserver(cb);")),
        ).toHaveLength(1);
        expect(rules.globals(file("crypto.randomUUID();"))).toHaveLength(1);
        // idle and chunk scheduling goes through the host too (Epic E)
        expect(rules.globals(file("requestIdleCallback(build);"))).toHaveLength(
            1,
        );
        expect(rules.globals(file("setTimeout(next, 0);"))).toHaveLength(1);
        expect(
            rules.globals(
                file(
                    "view.requestAnimationFrame(tick); view.requestIdleCallback(f); function f(window: Window) {}",
                ),
            ),
        ).toEqual([]);
        expect(
            rules.globals(file('// the window\nconst kind = "document";')),
        ).toEqual([]);
    });

    it("finds a style write outside the structural-style file", () => {
        expect(rules.style(file("element.style.color = 'red';"))).toHaveLength(
            1,
        );
        expect(
            rules.style(file('element.style.setProperty("opacity", "0");')),
        ).toHaveLength(1);
        expect(
            rules.style(file('element.setAttribute("style", "fill: red");')),
        ).toHaveLength(1);
        expect(rules.style(file("const same = a.style === b.style;"))).toEqual(
            [],
        );
        expect(
            rules.style(
                file(
                    'element.style.setProperty("touch-action", "none");',
                    STRUCTURAL_STYLE_FILE,
                ),
            ),
        ).toEqual([]);
        expect(
            rules.structuralProperties(
                file(
                    'element.style.setProperty("color", "red");',
                    STRUCTURAL_STYLE_FILE,
                ),
            ),
        ).toEqual(["color"]);
    });

    it("finds `any` in an exported declaration only", () => {
        expect(
            rules.any(file("export type X = any;\nconst y: any = 1;")),
        ).toHaveLength(1);
        expect(
            rules.any(file("export interface P {\n    value: any;\n}\n")),
        ).toHaveLength(1);
        expect(rules.any(file("export type Y = unknown;"))).toEqual([]);
    });
});
