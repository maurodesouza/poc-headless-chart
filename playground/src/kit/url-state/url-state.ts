// A chart's interaction state in the URL, as app code: `?view=time:<start>~<end>&hidden=<ids>
// &select=<series>.<index>,...`. Written on each finished commit, read back on load and on
// back/forward. The URL is untrusted input: it is parsed loosely, and the model's `dispatch`
// validates what reaches it.
import type { ChartState, PointRef, Viewport } from "@poc/chart-react";
import type { Interaction } from "../interaction/interaction.ts";
import { interaction } from "../interaction/interaction.ts";

function encode(state: ChartState): string {
    const params = new URLSearchParams();
    const view = Object.entries(state.viewport)
        .map(([axisId, [start, end]]) => `${axisId}:${start}~${end}`)
        .join(",");
    if (view) params.set("view", view);
    const hidden = interaction.hiddenOf(state);
    if (hidden.length > 0) params.set("hidden", hidden.join(","));
    if (state.selection.length > 0) {
        params.set(
            "select",
            state.selection
                .map((point) => `${point.seriesId}.${point.index}`)
                .join(","),
        );
    }
    const search = params.toString();
    return search ? `?${search}` : "";
}

function decode(search: string): Interaction {
    const params = new URLSearchParams(search);
    const viewport: Record<string, [number, number]> = {};
    for (const entry of (params.get("view") ?? "").split(",")) {
        const match = /^([^:]+):(-?[\d.e+-]+)~(-?[\d.e+-]+)$/.exec(entry);
        if (match) {
            viewport[match[1] as string] = [Number(match[2]), Number(match[3])];
        }
    }
    const hidden = (params.get("hidden") ?? "").split(",").filter(Boolean);
    const selection: PointRef[] = [];
    for (const entry of (params.get("select") ?? "").split(",")) {
        const at = entry.lastIndexOf(".");
        if (at > 0) {
            selection.push({
                seriesId: entry.slice(0, at),
                index: Number(entry.slice(at + 1)),
            });
        }
    }
    return {
        viewport: viewport as Viewport,
        hidden,
        selection,
        brush: null,
    };
}

export const urlState = { encode, decode };
