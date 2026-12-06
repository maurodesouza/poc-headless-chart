import {
    applied,
    defineCommand,
    fail,
    nextState,
} from "../commands/define-command.ts";
import { pointRefSchema } from "../schema/chart-schema.ts";

const same = (
    a: { seriesId: string; index: number },
    b: { seriesId: string; index: number },
) => a.seriesId === b.seriesId && a.index === b.index;

/** `slice.explode`: pull a pie slice out of its pie (or put it back); toggles when `exploded` is absent. */
export const sliceExplode = defineCommand({
    name: "slice.explode",
    description:
        "Pull a pie slice out of its pie, or put it back: `exploded` true or false, or absent to toggle. Only a pie series' slices.",
    payloadSchema: {
        type: "object",
        properties: {
            seriesId: { type: "string", minLength: 1 },
            index: { type: "integer", minimum: 0 },
            exploded: { type: "boolean" },
        },
        required: ["seriesId", "index"],
        additionalProperties: false,
    },
    resultSchema: {
        type: "object",
        properties: { points: { type: "array", items: pointRefSchema } },
        required: ["points"],
        additionalProperties: false,
    },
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
        if (series.kind !== "pie") {
            return fail(
                "refused",
                `Series "${payload.seriesId}" is a ${series.kind}, not a pie`,
                "/seriesId",
            );
        }
        const current = state.exploded ?? [];
        const point = { seriesId: payload.seriesId, index: payload.index };
        const isOut = current.some((entry) => same(entry, point));
        const wanted = payload.exploded ?? !isOut;
        if (wanted === isOut) return applied({ points: current }, state);
        const exploded = Object.freeze(
            wanted
                ? [...current, Object.freeze(point)]
                : current.filter((entry) => !same(entry, point)),
        );
        return applied({ points: exploded }, nextState(state, { exploded }));
    },
});
