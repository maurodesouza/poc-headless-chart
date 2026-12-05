/** The subset of JSON Schema (2020-12) the core writes and validates: enough for its documents and commands. */
export interface JsonSchema {
    readonly $schema?: string;
    readonly title?: string;
    readonly description?: string;
    readonly type?:
        | "object"
        | "array"
        | "string"
        | "number"
        | "integer"
        | "boolean"
        | "null";
    readonly properties?: { readonly [key: string]: JsonSchema };
    readonly required?: readonly string[];
    /** `false`: no other key; a schema: every other key's value */
    readonly additionalProperties?: boolean | JsonSchema;
    readonly items?: JsonSchema | false;
    readonly prefixItems?: readonly JsonSchema[];
    readonly minItems?: number;
    readonly maxItems?: number;
    readonly enum?: readonly (string | number | boolean | null)[];
    readonly const?: string | number | boolean | null;
    readonly oneOf?: readonly JsonSchema[];
    readonly anyOf?: readonly JsonSchema[];
    readonly minimum?: number;
    readonly maximum?: number;
    readonly exclusiveMinimum?: number;
    readonly minLength?: number;
}

/** What is wrong with a value, and where (a JSON Pointer: `/series/0/id`). */
export interface ValidationIssue {
    readonly path: string;
    readonly message: string;
}
