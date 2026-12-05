import { pointRefSchema } from "../schema/chart-schema.ts";
import { applied, defineCommand, fail, nextState } from "./define-command.ts";

export const pointFocus = defineCommand({
    name: "point.focus",
    description:
        "Focus a point (series id and index): the keyboard's current point. A point of a hidden series cannot be focused.",
    payloadSchema: pointRefSchema,
    resultSchema: pointRefSchema,
    reduce: (state, payload) => {
        const series = state.series.find(
            (entry) => entry.id === payload.seriesId,
        );
        if (!series) {
            return fail(
                "not_found",
                `No series "${payload.seriesId}"`,
                "/seriesId",
            );
        }
        if (series.hidden) {
            return fail(
                "refused",
                `Series "${payload.seriesId}" is hidden`,
                "/seriesId",
            );
        }
        const focusedPoint = Object.freeze({
            seriesId: payload.seriesId,
            index: payload.index,
        });
        return applied(focusedPoint, nextState(state, { focusedPoint }));
    },
});

export const pointBlur = defineCommand({
    name: "point.blur",
    description: "Focus no point.",
    payloadSchema: { type: "object", additionalProperties: false },
    resultSchema: { type: "null" },
    reduce: (state) =>
        applied(
            null,
            state.focusedPoint
                ? nextState(state, { focusedPoint: null })
                : state,
        ),
});
