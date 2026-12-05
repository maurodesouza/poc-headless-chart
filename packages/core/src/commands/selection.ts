import type { ChartState, PointRef } from "../model/chart-types.ts";
import { pointRefSchema } from "../schema/chart-schema.ts";
import {
    applied,
    defineCommand,
    type Failure,
    fail,
    nextState,
} from "./define-command.ts";

const payloadSchema = {
    type: "object",
    properties: { points: { type: "array", items: pointRefSchema } },
    required: ["points"],
    additionalProperties: false,
} as const;

const resultSchema = payloadSchema;

/** The first point a selection may not hold: an unknown series (not found) or a hidden one. */
function refusal(
    state: ChartState,
    points: readonly PointRef[],
): Failure | undefined {
    for (let i = 0; i < points.length; i++) {
        const point = points[i] as PointRef;
        const series = state.series.find(
            (entry) => entry.id === point.seriesId,
        );
        if (!series) {
            return fail(
                "not_found",
                `No series "${point.seriesId}"`,
                `/points/${i}/seriesId`,
            );
        }
        if (series.hidden) {
            return fail(
                "refused",
                `Series "${point.seriesId}" is hidden`,
                `/points/${i}/seriesId`,
            );
        }
    }
    return undefined;
}

/** Points without repeats, in order of first appearance, frozen. */
function unique(points: readonly PointRef[]): readonly PointRef[] {
    const seen = new Set<string>();
    const result: PointRef[] = [];
    for (const point of points) {
        const key = `${point.seriesId}\u0000${point.index}`;
        if (!seen.has(key)) {
            seen.add(key);
            result.push(
                Object.freeze({ seriesId: point.seriesId, index: point.index }),
            );
        }
    }
    return Object.freeze(result);
}

export const selectionSet = defineCommand({
    name: "selection.set",
    description:
        "Replace the selection with these points (series id and index in the series' data). Points of hidden series are refused.",
    payloadSchema,
    resultSchema,
    reduce: (state, payload) => {
        const refused = refusal(state, payload.points);
        if (refused) return refused;
        const points = unique(payload.points);
        return applied({ points }, nextState(state, { selection: points }));
    },
});

export const selectionAdd = defineCommand({
    name: "selection.add",
    description:
        "Add points to the selection (points already selected stay once).",
    payloadSchema,
    resultSchema,
    reduce: (state, payload) => {
        const refused = refusal(state, payload.points);
        if (refused) return refused;
        const points = unique([...state.selection, ...payload.points]);
        return applied({ points }, nextState(state, { selection: points }));
    },
});

export const selectionClear = defineCommand({
    name: "selection.clear",
    description: "Select nothing.",
    payloadSchema: { type: "object", additionalProperties: false },
    resultSchema,
    reduce: (state) => {
        const points: readonly PointRef[] = Object.freeze([]);
        return applied(
            { points },
            state.selection.length === 0
                ? state
                : nextState(state, { selection: points }),
        );
    },
});
