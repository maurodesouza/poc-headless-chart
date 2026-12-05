import { describe, expect, it } from "vitest";
import { chartSchema } from "../../src/schema/chart-schema.ts";
import { validateSchema } from "../../src/schema/validate-schema.ts";

describe("validateSchema", () => {
    it("checks types, required keys, unknown keys, items, tuples, enums and bounds", () => {
        const schema = {
            type: "object",
            properties: {
                name: { type: "string", minLength: 1 },
                count: { type: "integer", minimum: 0 },
                pair: {
                    type: "array",
                    prefixItems: [{ type: "number" }, { type: "number" }],
                    items: false,
                    minItems: 2,
                },
                kind: { enum: ["a", "b"] },
                factor: { type: "number", exclusiveMinimum: 0 },
            },
            required: ["name"],
            additionalProperties: false,
        } as const;
        expect(
            validateSchema(schema, {
                name: "x",
                count: 2,
                pair: [1, 2],
                kind: "a",
            }),
        ).toEqual([]);
        expect(validateSchema(schema, {}).map((issue) => issue.path)).toEqual([
            "/name",
        ]);
        expect(
            validateSchema(schema, { name: "", count: -1.5 }).map(
                (issue) => issue.path,
            ),
        ).toEqual(["/name", "/count"]);
        expect(validateSchema(schema, { name: "x", pair: [1] })[0]?.path).toBe(
            "/pair",
        );
        expect(
            validateSchema(schema, { name: "x", pair: [1, 2, 3] })[0]?.path,
        ).toBe("/pair/2");
        expect(validateSchema(schema, { name: "x", kind: "c" })[0]?.path).toBe(
            "/kind",
        );
        expect(validateSchema(schema, { name: "x", factor: 0 })[0]?.path).toBe(
            "/factor",
        );
        expect(validateSchema(schema, { name: "x", other: 1 })[0]?.path).toBe(
            "/other",
        );
        expect(validateSchema(schema, null)[0]?.path).toBe("/");
        expect(validateSchema(schema, "text")[0]?.message).toBe(
            "must be a object",
        );
    });

    it("rejects non-finite numbers", () => {
        expect(validateSchema({ type: "number" }, Number.NaN)).toHaveLength(1);
        expect(
            validateSchema({ type: "number" }, Number.POSITIVE_INFINITY),
        ).toHaveLength(1);
    });

    it("needs exactly one oneOf option, and reports the closest one's issues", () => {
        const schema = {
            oneOf: [
                {
                    type: "object",
                    properties: { a: { type: "number" } },
                    required: ["a"],
                    additionalProperties: false,
                },
                {
                    type: "object",
                    properties: { b: { type: "number" } },
                    required: ["b"],
                    additionalProperties: false,
                },
            ],
        } as const;
        expect(validateSchema(schema, { a: 1 })).toEqual([]);
        expect(validateSchema(schema, { b: "x" })).toEqual([
            { path: "/b", message: "must be a number" },
        ]);
    });

    it("validates records through additionalProperties, with escaped pointers", () => {
        const schema = {
            type: "object",
            additionalProperties: { type: "number" },
        } as const;
        expect(validateSchema(schema, { "a/b": 1 })).toEqual([]);
        expect(validateSchema(schema, { "a/b": "x" })[0]?.path).toBe("/a~1b");
    });

    it("never throws, whatever the value", () => {
        for (const value of [
            undefined,
            null,
            0,
            "",
            [],
            {},
            [null],
            { version: {} },
            () => 1,
        ]) {
            expect(() => validateSchema(chartSchema, value)).not.toThrow();
        }
    });
});
