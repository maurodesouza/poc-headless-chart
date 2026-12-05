// The JSON Schemas of the chart document and of the pieces commands reuse.

export const rangeSchema = {
    type: "array",
    description: "[start, end] in the axis' units (epoch ms for a time axis)",
    prefixItems: [{ type: "number" }, { type: "number" }],
    items: false,
    minItems: 2,
} as const;

export const pointRefSchema = {
    type: "object",
    description: "a point of a series: its index in the series' data",
    properties: {
        seriesId: { type: "string", minLength: 1 },
        index: { type: "integer", minimum: 0 },
    },
    required: ["seriesId", "index"],
    additionalProperties: false,
} as const;

export const viewportSchema = {
    type: "object",
    description: "the zoomed domain of each zoomed axis, by axis id",
    additionalProperties: rangeSchema,
} as const;

export const brushSchema = {
    type: "object",
    properties: {
        axisId: { type: "string", minLength: 1 },
        range: rangeSchema,
    },
    required: ["axisId", "range"],
    additionalProperties: false,
} as const;

const axisSchema = {
    type: "object",
    properties: {
        id: { type: "string", minLength: 1 },
        dimension: { enum: ["x", "y"] },
        scale: { enum: ["linear", "time", "band"] },
        extent: rangeSchema,
        minSpan: { type: "number", exclusiveMinimum: 0 },
        nice: { type: "boolean" },
        timeZone: { type: "string", minLength: 1 },
        categories: { type: "array", items: { type: "string" } },
        barMode: { enum: ["grouped", "stacked"] },
    },
    required: ["dimension", "scale"],
    additionalProperties: false,
} as const;

const seriesSchema = {
    type: "object",
    properties: {
        id: { type: "string", minLength: 1 },
        kind: { enum: ["line", "area", "scatter", "bar"] },
        xAxisId: { type: "string", minLength: 1 },
        yAxisId: { type: "string", minLength: 1 },
        hidden: { type: "boolean" },
    },
    required: ["kind", "xAxisId", "yAxisId"],
    additionalProperties: false,
} as const;

/** The chart document, version 1. */
export const chartSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Chart document",
    type: "object",
    properties: {
        version: { const: 1 },
        axes: { type: "array", items: axisSchema },
        series: { type: "array", items: seriesSchema },
        viewport: viewportSchema,
        brush: { oneOf: [brushSchema, { type: "null" }] },
        selection: { type: "array", items: pointRefSchema },
        focusedPoint: { oneOf: [pointRefSchema, { type: "null" }] },
    },
    required: ["version", "axes", "series"],
    additionalProperties: false,
} as const;
