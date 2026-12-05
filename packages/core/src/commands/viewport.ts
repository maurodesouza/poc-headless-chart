import type { ChartState } from "../model/chart-types.ts";
import type { Range } from "../scale/range.ts";
import { rangeSchema } from "../schema/chart-schema.ts";
import type { ViewportResult } from "./command-types.ts";
import {
    applied,
    defineCommand,
    fail,
    nextState,
    type ReduceContext,
} from "./define-command.ts";

/** Below this share of the extent, a zoom is refused unless the axis sets its own `minSpan`. */
const DEFAULT_MIN_SPAN_SHARE = 1e-6;

const resultSchema = {
    type: "object",
    properties: {
        axisId: { type: "string" },
        domain: { oneOf: [rangeSchema, { type: "null" }] },
    },
    required: ["axisId", "domain"],
    additionalProperties: false,
} as const;

/**
 * Applies a requested domain to an axis under its rules: a zoomable axis (not a band), at least
 * its minimum span, kept inside its extent (shifted in when it overlaps an end; the whole extent
 * means "not zoomed").
 */
function applyDomain(
    state: ChartState,
    axisId: string,
    requested: Range,
    context: ReduceContext,
) {
    const axis = state.axes.find((entry) => entry.id === axisId);
    if (!axis) {
        return fail("not_found", `No axis "${axisId}"`, "/axisId");
    }
    if (axis.scale === "band") {
        return fail(
            "refused",
            `Axis "${axisId}" is a band axis: it does not zoom`,
            "/axisId",
        );
    }
    let [start, end] = requested;
    if (!(start < end)) {
        return fail(
            "refused",
            "The domain must be ascending and not empty",
            "/domain",
        );
    }
    const extent = context.extentOf(axisId, state);
    const extentSpan = extent ? extent[1] - extent[0] : undefined;
    const minSpan =
        axis.minSpan ??
        (extentSpan !== undefined ? extentSpan * DEFAULT_MIN_SPAN_SHARE : 0);
    if (end - start < minSpan) {
        return fail(
            "refused",
            `The span is below the axis' minimum (${minSpan})`,
            "/domain",
        );
    }
    let domain: Range | null = [start, end];
    if (extent && extentSpan !== undefined) {
        if (end - start >= extentSpan) {
            domain = null;
        } else {
            if (start < extent[0]) {
                end += extent[0] - start;
                start = extent[0];
            }
            if (end > extent[1]) {
                start -= end - extent[1];
                end = extent[1];
            }
            domain = [start, end];
        }
    }
    const current = state.viewport[axisId];
    const viewport = { ...state.viewport };
    if (domain) {
        viewport[axisId] =
            current && current[0] === domain[0] && current[1] === domain[1]
                ? current
                : Object.freeze(domain);
    } else {
        delete viewport[axisId];
    }
    const result: ViewportResult = { axisId, domain: viewport[axisId] ?? null };
    return applied(
        result,
        nextState(state, { viewport: Object.freeze(viewport) }),
    );
}

export const viewportZoom = defineCommand({
    name: "viewport.zoom",
    description:
        "Zoom an axis: to a domain ([start, end] in the axis' units, epoch ms on a time axis), or by a factor around a value (factor < 1 zooms in, > 1 out). The domain stays inside the axis' extent and above its minimum span; zooming out to the whole extent resets the axis.",
    payloadSchema: {
        oneOf: [
            {
                type: "object",
                properties: {
                    axisId: { type: "string", minLength: 1 },
                    domain: rangeSchema,
                },
                required: ["axisId", "domain"],
                additionalProperties: false,
            },
            {
                type: "object",
                properties: {
                    axisId: { type: "string", minLength: 1 },
                    factor: { type: "number", exclusiveMinimum: 0 },
                    around: { type: "number" },
                },
                required: ["axisId", "factor", "around"],
                additionalProperties: false,
            },
        ],
    },
    resultSchema,
    reduce: (state, payload, context) => {
        if ("domain" in payload) {
            return applyDomain(state, payload.axisId, payload.domain, context);
        }
        const current =
            state.viewport[payload.axisId] ??
            context.extentOf(payload.axisId, state);
        if (!current) {
            return fail(
                "refused",
                `Axis "${payload.axisId}" has no domain to zoom yet`,
                "/axisId",
            );
        }
        const { factor, around } = payload;
        return applyDomain(
            state,
            payload.axisId,
            [
                around + (current[0] - around) * factor,
                around + (current[1] - around) * factor,
            ],
            context,
        );
    },
});

export const viewportPan = defineCommand({
    name: "viewport.pan",
    description:
        "Pan a zoomed axis by a distance in its units (positive moves towards larger values). It stops at the extent's ends; an axis that is not zoomed does not move.",
    payloadSchema: {
        type: "object",
        properties: {
            axisId: { type: "string", minLength: 1 },
            by: { type: "number" },
        },
        required: ["axisId", "by"],
        additionalProperties: false,
    },
    resultSchema,
    reduce: (state, payload, context) => {
        const current = state.viewport[payload.axisId];
        if (!current) {
            if (!state.axes.some((axis) => axis.id === payload.axisId)) {
                return fail(
                    "not_found",
                    `No axis "${payload.axisId}"`,
                    "/axisId",
                );
            }
            return applied({ axisId: payload.axisId, domain: null }, state);
        }
        return applyDomain(
            state,
            payload.axisId,
            [current[0] + payload.by, current[1] + payload.by],
            context,
        );
    },
});

export const viewportReset = defineCommand({
    name: "viewport.reset",
    description:
        "Show an axis' whole extent again, or every axis' when no axis is given.",
    payloadSchema: {
        type: "object",
        properties: { axisId: { type: "string", minLength: 1 } },
        additionalProperties: false,
    },
    resultSchema: {
        type: "object",
        properties: { axisIds: { type: "array", items: { type: "string" } } },
        required: ["axisIds"],
        additionalProperties: false,
    },
    reduce: (state, payload) => {
        if (payload.axisId !== undefined) {
            if (!state.axes.some((axis) => axis.id === payload.axisId)) {
                return fail(
                    "not_found",
                    `No axis "${payload.axisId}"`,
                    "/axisId",
                );
            }
            const { [payload.axisId]: _removed, ...rest } = state.viewport;
            return applied(
                { axisIds: [payload.axisId] },
                nextState(state, { viewport: Object.freeze(rest) }),
            );
        }
        return applied(
            { axisIds: Object.keys(state.viewport) },
            nextState(state, { viewport: Object.freeze({}) }),
        );
    },
});
