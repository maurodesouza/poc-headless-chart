import { brushSchema } from "../schema/chart-schema.ts";
import { applied, defineCommand, fail, nextState } from "./define-command.ts";

export const brushSet = defineCommand({
    name: "brush.set",
    description:
        "Brush a range on an axis ([start, end] in its units; given in either order, kept ascending). Replaces the previous brush.",
    payloadSchema: brushSchema,
    resultSchema: brushSchema,
    reduce: (state, payload) => {
        if (!state.axes.some((axis) => axis.id === payload.axisId)) {
            return fail("not_found", `No axis "${payload.axisId}"`, "/axisId");
        }
        const [a, b] = payload.range;
        const brush = Object.freeze({
            axisId: payload.axisId,
            range: Object.freeze([Math.min(a, b), Math.max(a, b)] as const),
        });
        return applied(brush, nextState(state, { brush }));
    },
});

export const brushClear = defineCommand({
    name: "brush.clear",
    description: "Remove the brush.",
    payloadSchema: { type: "object", additionalProperties: false },
    resultSchema: { type: "null" },
    reduce: (state) =>
        applied(null, state.brush ? nextState(state, { brush: null }) : state),
});
