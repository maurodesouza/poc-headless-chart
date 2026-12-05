import type { ChartState } from "../model/chart-types.ts";
import { applied, defineCommand, fail, nextState } from "./define-command.ts";

const payloadSchema = {
    type: "object",
    properties: { seriesId: { type: "string", minLength: 1 } },
    required: ["seriesId"],
    additionalProperties: false,
} as const;

const resultSchema = {
    type: "object",
    properties: {
        seriesId: { type: "string" },
        hidden: { type: "boolean" },
    },
    required: ["seriesId", "hidden"],
    additionalProperties: false,
} as const;

/** Sets a series' hidden flag; hiding the focused point's series blurs it. */
function setHidden(
    state: ChartState,
    seriesId: string,
    hidden: boolean | "toggle",
) {
    const index = state.series.findIndex((entry) => entry.id === seriesId);
    const current = state.series[index];
    if (!current) {
        return fail("not_found", `No series "${seriesId}"`, "/seriesId");
    }
    const next = hidden === "toggle" ? !current.hidden : hidden;
    if (next === current.hidden) {
        return applied({ seriesId, hidden: next }, state);
    }
    const series = state.series.map((entry, i) =>
        i === index ? Object.freeze({ ...entry, hidden: next }) : entry,
    );
    return applied(
        { seriesId, hidden: next },
        nextState(state, {
            series: Object.freeze(series),
            ...(next && state.focusedPoint?.seriesId === seriesId
                ? { focusedPoint: null }
                : {}),
        }),
    );
}

export const seriesHide = defineCommand({
    name: "series.hide",
    description:
        "Hide a series: it is no longer drawn, hit-tested or focusable (its data and its selection are kept). Blurs its focused point.",
    payloadSchema,
    resultSchema,
    reduce: (state, payload) => setHidden(state, payload.seriesId, true),
});

export const seriesShow = defineCommand({
    name: "series.show",
    description: "Show a hidden series again.",
    payloadSchema,
    resultSchema,
    reduce: (state, payload) => setHidden(state, payload.seriesId, false),
});

export const seriesToggle = defineCommand({
    name: "series.toggle",
    description:
        "Hide a visible series or show a hidden one (a legend item's action).",
    payloadSchema,
    resultSchema,
    reduce: (state, payload) => setHidden(state, payload.seriesId, "toggle"),
});
