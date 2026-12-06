import {
    applied,
    defineCommand,
    fail,
    nextState,
} from "../../commands/define-command.ts";
import { pointRefSchema } from "../../schema/chart-schema.ts";

const HIERARCHY_KINDS = new Set(["treemap", "sunburst", "icicle"]);

/** `hierarchy.drill`: show a node as the root of its hierarchy, or (null) the whole tree. */
export const hierarchyDrill = defineCommand({
    name: "hierarchy.drill",
    description:
        "Show a node of a treemap, sunburst or icicle as its root (drill down), or pass null to show the whole hierarchy again. The point's index is the node's row.",
    payloadSchema: {
        type: "object",
        properties: {
            point: { oneOf: [pointRefSchema, { type: "null" }] },
        },
        required: ["point"],
        additionalProperties: false,
    },
    resultSchema: {
        type: "object",
        properties: {
            point: { oneOf: [pointRefSchema, { type: "null" }] },
        },
        required: ["point"],
        additionalProperties: false,
    },
    reduce: (state, payload) => {
        const point = payload.point;
        if (point) {
            const series = state.series.find(
                (entry) => entry.id === point.seriesId,
            );
            if (!series) {
                return fail(
                    "not_found",
                    `No series "${point.seriesId}"`,
                    "/point/seriesId",
                );
            }
            if (!HIERARCHY_KINDS.has(series.kind)) {
                return fail(
                    "refused",
                    `Series "${point.seriesId}" is a ${series.kind}, not a hierarchy`,
                    "/point/seriesId",
                );
            }
        }
        const drill = point
            ? Object.freeze({ seriesId: point.seriesId, index: point.index })
            : null;
        const same =
            (state.drill ?? null) === drill ||
            (drill !== null &&
                state.drill?.seriesId === drill.seriesId &&
                state.drill.index === drill.index);
        return applied(
            { point: drill },
            same ? state : nextState(state, { drill }),
        );
    },
});
