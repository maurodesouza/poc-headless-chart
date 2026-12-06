// The JSON Schemas of the chart document and of the pieces commands reuse. The document stays
// whole: the fields of every family (exploded slices, the drilled node, pinned nodes, the camera)
// are described here, while their commands ship with the family's entry.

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
        scale: { enum: ["linear", "time", "band", "log"] },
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
        kind: {
            enum: [
                "line",
                "area",
                "scatter",
                "bar",
                "histogram",
                "box",
                "violin",
                "candlestick",
                "ohlc",
                "heatmap",
                "pie",
                "radar",
                "gauge",
                "polar-bar",
                "treemap",
                "sunburst",
                "icicle",
                "node",
                "link",
                "calendar",
                "region",
                "geo-point",
                "scatter-3d",
                "surface",
            ],
        },
        xAxisId: {
            type: "string",
            minLength: 1,
            description: "required for a cartesian kind",
        },
        yAxisId: {
            type: "string",
            minLength: 1,
            description: "required for a cartesian kind",
        },
        hidden: { type: "boolean" },
    },
    required: ["kind"],
    additionalProperties: false,
} as const;

export const pinnedNodeSchema = {
    type: "object",
    description: "a node pinned at a position in the layout's space",
    properties: {
        seriesId: { type: "string", minLength: 1 },
        index: { type: "integer", minimum: 0 },
        x: { type: "number" },
        y: { type: "number" },
    },
    required: ["seriesId", "index", "x", "y"],
    additionalProperties: false,
} as const;

export const cameraSchema = {
    type: "object",
    description:
        "an orbit camera: yaw and pitch in radians, distance from the target, the target point",
    properties: {
        yaw: { type: "number" },
        pitch: { type: "number", minimum: -1.5, maximum: 1.5 },
        distance: { type: "number", exclusiveMinimum: 0 },
        target: {
            type: "array",
            prefixItems: [
                { type: "number" },
                { type: "number" },
                { type: "number" },
            ],
            items: false,
            minItems: 3,
        },
    },
    required: ["yaw", "pitch", "distance", "target"],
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
        exploded: { type: "array", items: pointRefSchema },
        drill: { oneOf: [pointRefSchema, { type: "null" }] },
        pinned: { type: "array", items: pinnedNodeSchema },
        camera: cameraSchema,
    },
    required: ["version", "axes", "series"],
    additionalProperties: false,
} as const;
