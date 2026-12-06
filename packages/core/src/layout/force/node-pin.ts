import {
    applied,
    defineCommand,
    fail,
    nextState,
} from "../../commands/define-command.ts";
import type { PinnedNode } from "../../model/chart-types.ts";
import { pinnedNodeSchema } from "../../schema/chart-schema.ts";

const pinnedListSchema = {
    type: "object",
    properties: { pinned: { type: "array", items: pinnedNodeSchema } },
    required: ["pinned"],
    additionalProperties: false,
} as const;

/** `node.pin`: fix a network node at a position of the layout's space (a drag ends with it). */
export const nodePin = defineCommand({
    name: "node.pin",
    description:
        "Fix a node of a network (a `node` series) at a position of the layout's space; the simulation moves the other nodes around it. Pinning a pinned node moves it.",
    payloadSchema: pinnedNodeSchema,
    resultSchema: pinnedNodeSchema,
    reduce: (state, payload) => {
        const series = state.series.find(
            (entry) => entry.id === payload.seriesId,
        );
        if (!series)
            return fail(
                "not_found",
                `No series "${payload.seriesId}"`,
                "/seriesId",
            );
        if (series.kind !== "node") {
            return fail(
                "refused",
                `Series "${payload.seriesId}" is a ${series.kind}, not a node series`,
                "/seriesId",
            );
        }
        if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y)) {
            return fail("invalid_payload", "x and y must be finite", "/x");
        }
        const pin: PinnedNode = Object.freeze({
            seriesId: payload.seriesId,
            index: payload.index,
            x: payload.x,
            y: payload.y,
        });
        const rest = (state.pinned ?? []).filter(
            (entry) =>
                entry.seriesId !== pin.seriesId || entry.index !== pin.index,
        );
        return applied(
            pin,
            nextState(state, { pinned: Object.freeze([...rest, pin]) }),
        );
    },
});

/** `node.unpin`: free a pinned node, a series' pinned nodes, or (empty payload) every one. */
export const nodeUnpin = defineCommand({
    name: "node.unpin",
    description:
        "Free pinned network nodes: one (`seriesId` and `index`), a series' (`seriesId`), or every one (an empty payload). Returns the nodes still pinned.",
    payloadSchema: {
        type: "object",
        properties: {
            seriesId: { type: "string", minLength: 1 },
            index: { type: "integer", minimum: 0 },
        },
        additionalProperties: false,
    },
    resultSchema: pinnedListSchema,
    reduce: (state, payload) => {
        const before = state.pinned ?? [];
        const pinned = before.filter(
            (entry) =>
                !(
                    (payload.seriesId === undefined ||
                        entry.seriesId === payload.seriesId) &&
                    (payload.index === undefined ||
                        entry.index === payload.index)
                ),
        );
        if (pinned.length === before.length)
            return applied({ pinned: before }, state);
        return applied(
            { pinned: Object.freeze(pinned) },
            nextState(state, { pinned: Object.freeze(pinned) }),
        );
    },
});
