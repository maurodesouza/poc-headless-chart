// A minimal JSON Schema validator for the subset in json-schema.ts, zero dependencies. It returns
// every issue with its JSON Pointer path; it never throws, whatever the value.
import type { JsonSchema, ValidationIssue } from "./json-schema.ts";

function typeOf(value: unknown): string {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    return typeof value;
}

function matchesType(
    type: NonNullable<JsonSchema["type"]>,
    value: unknown,
): boolean {
    switch (type) {
        case "integer":
            return typeof value === "number" && Number.isInteger(value);
        case "number":
            return typeof value === "number" && Number.isFinite(value);
        case "object":
            return typeOf(value) === "object";
        default:
            return typeOf(value) === type;
    }
}

const escapeKey = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** Every way `value` breaks `schema` (empty: valid). */
export function validateSchema(
    schema: JsonSchema,
    value: unknown,
    path = "",
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const at = path === "" ? "/" : path;

    if (schema.oneOf || schema.anyOf) {
        const options = (schema.oneOf ?? schema.anyOf) as readonly JsonSchema[];
        const results = options.map((option) =>
            validateSchema(option, value, path),
        );
        const passing = results.filter((result) => result.length === 0).length;
        if (schema.oneOf ? passing !== 1 : passing === 0) {
            if (passing === 0) {
                // the option that got furthest explains it best
                const closest = results.reduce((best, result) =>
                    result.length < best.length ? result : best,
                );
                issues.push(...closest);
            } else {
                issues.push({
                    path: at,
                    message: "matches more than one option",
                });
            }
            return issues;
        }
    }

    if (schema.const !== undefined && value !== schema.const) {
        issues.push({
            path: at,
            message: `must be ${JSON.stringify(schema.const)}`,
        });
        return issues;
    }
    if (schema.enum && !schema.enum.includes(value as never)) {
        issues.push({
            path: at,
            message: `must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(", ")}`,
        });
        return issues;
    }
    if (schema.type && !matchesType(schema.type, value)) {
        issues.push({
            path: at,
            message: `must be ${schema.type === "integer" ? "an integer" : `a ${schema.type}`}`,
        });
        return issues;
    }

    if (typeof value === "number") {
        if (schema.minimum !== undefined && value < schema.minimum) {
            issues.push({ path: at, message: `must be ≥ ${schema.minimum}` });
        }
        if (schema.maximum !== undefined && value > schema.maximum) {
            issues.push({ path: at, message: `must be ≤ ${schema.maximum}` });
        }
        if (
            schema.exclusiveMinimum !== undefined &&
            value <= schema.exclusiveMinimum
        ) {
            issues.push({
                path: at,
                message: `must be > ${schema.exclusiveMinimum}`,
            });
        }
    }
    if (
        typeof value === "string" &&
        schema.minLength !== undefined &&
        value.length < schema.minLength
    ) {
        issues.push({
            path: at,
            message: `must have at least ${schema.minLength} characters`,
        });
    }

    if (Array.isArray(value)) {
        if (schema.minItems !== undefined && value.length < schema.minItems) {
            issues.push({
                path: at,
                message: `must have at least ${schema.minItems} items`,
            });
        }
        if (schema.maxItems !== undefined && value.length > schema.maxItems) {
            issues.push({
                path: at,
                message: `must have at most ${schema.maxItems} items`,
            });
        }
        const prefix = schema.prefixItems ?? [];
        value.forEach((item, index) => {
            const itemSchema = prefix[index] ?? schema.items;
            if (itemSchema === false) {
                issues.push({
                    path: `${path}/${index}`,
                    message: "is not allowed",
                });
            } else if (itemSchema) {
                issues.push(
                    ...validateSchema(itemSchema, item, `${path}/${index}`),
                );
            }
        });
    }

    if (typeOf(value) === "object") {
        const record = value as Record<string, unknown>;
        for (const key of schema.required ?? []) {
            if (!(key in record) || record[key] === undefined) {
                issues.push({
                    path: `${path}/${escapeKey(key)}`,
                    message: "is required",
                });
            }
        }
        for (const [key, item] of Object.entries(record)) {
            if (item === undefined) continue;
            const property = schema.properties?.[key];
            if (property) {
                issues.push(
                    ...validateSchema(
                        property,
                        item,
                        `${path}/${escapeKey(key)}`,
                    ),
                );
            } else if (schema.additionalProperties === false) {
                issues.push({
                    path: `${path}/${escapeKey(key)}`,
                    message: "is not a known property",
                });
            } else if (typeof schema.additionalProperties === "object") {
                issues.push(
                    ...validateSchema(
                        schema.additionalProperties,
                        item,
                        `${path}/${escapeKey(key)}`,
                    ),
                );
            }
        }
    }
    return issues;
}
