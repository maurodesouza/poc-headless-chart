// The flow family's sankey (Q8): the nodes of a `node` series as columns of bars, the links of a
// `link` series as bands. Keyboard: Up/Down walk a column, the inline arrows move between columns
// (keeping the rank), `>` goes from a node to its first outgoing link and from a link to its target,
// `<` from a node to its first incoming link and from a link to its source. A cycle is refused by
// the layout: nothing is drawn and `error()` says why.
import type { CommandError } from "../../commands/command-types.ts";
import type { AnnouncedChange } from "../../keyboard/announcement.ts";
import type { KeymapEntry } from "../../keyboard/keymap.ts";
import { keymapOf } from "../../keyboard/keymap.ts";
import { navigateGroups } from "../../keyboard/navigate-groups.ts";
import type { ChartLayout, LayoutInput } from "../../marks/chart-layout.ts";
import {
    createLayoutView,
    type LayoutView,
} from "../../marks/create-layout-view.ts";
import type { LayoutFrame, Mark } from "../../marks/mark.ts";
import type { PointRef } from "../../model/chart-types.ts";
import { graphSeriesOf } from "../graph/graph-data.ts";
import { layoutSankey, type SankeyGraph } from "./layout-sankey.ts";

export interface SankeyLayoutOptions {
    readonly nodeWidth?: number;
    readonly nodePadding?: number;
    readonly iterations?: number;
}

export interface SankeyChartLayout extends ChartLayout {
    /** why the last view drew nothing (a cycle, a link to no node), or null */
    error(): CommandError | null;
}

interface Drawn {
    readonly nodeId: string;
    readonly linkId: string | undefined;
    readonly graph: SankeyGraph;
    readonly columns: PointRef[][];
}

export function createSankeyLayout(
    options: SankeyLayoutOptions = {},
): SankeyChartLayout {
    let drawn: Drawn | undefined;
    let error: CommandError | null = null;

    function view(input: LayoutInput): LayoutView {
        const { plot } = input;
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius: Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        drawn = undefined;
        error = null;
        const series = graphSeriesOf(input.state, input.data);
        if (!series) return createLayoutView({ marks: [], frame });
        const { links } = series;
        const source = links?.fields?.source;
        const target = links?.fields?.target;
        const input2 = [];
        if (links && source && target) {
            for (let index = 0; index < links.y.length; index++) {
                input2.push({
                    source: source[index] as number,
                    target: target[index] as number,
                    value: links.y[index] as number,
                });
            }
        }
        const result = layoutSankey(series.nodes.y.length, input2, {
            width: plot.width,
            height: plot.height,
            ...options,
        });
        if (!result.ok) {
            error = result.error;
            return createLayoutView({ marks: [], frame });
        }
        const graph = result.value;
        const marks: Mark[] = [];
        // links first: the nodes paint over their ends
        if (series.linkId) {
            for (const link of graph.links) {
                const from = graph.nodes[link.source];
                const to = graph.nodes[link.target];
                if (!from || !to || link.thickness <= 0) continue;
                const x0 = plot.x + from.x1;
                const x1 = plot.x + to.x0;
                marks.push(
                    Object.freeze({
                        seriesId: series.linkId,
                        index: link.index,
                        part: "link",
                        shape: Object.freeze({
                            type: "ribbon" as const,
                            x0,
                            y0: plot.y + link.y0,
                            x1,
                            y1: plot.y + link.y1,
                            thickness: link.thickness,
                        }),
                        x: (x0 + x1) / 2,
                        y: plot.y + (link.y0 + link.y1) / 2,
                        value: link.value,
                        fields: Object.freeze({
                            source: link.source,
                            target: link.target,
                        }),
                    }),
                );
            }
        }
        const columns: PointRef[][] = Array.from(
            { length: graph.layers },
            () => [],
        );
        const ordered = [...graph.nodes].sort((a, b) => a.y0 - b.y0);
        for (const node of ordered) {
            if (node.value <= 0 && graph.links.length > 0) continue;
            columns[node.layer]?.push({
                seriesId: series.nodeId,
                index: node.index,
            });
            marks.push(
                Object.freeze({
                    seriesId: series.nodeId,
                    index: node.index,
                    part: "node",
                    shape: Object.freeze({
                        type: "rect" as const,
                        x: plot.x + node.x0,
                        y: plot.y + node.y0,
                        width: node.x1 - node.x0,
                        height: Math.max(1, node.y1 - node.y0),
                    }),
                    x: plot.x + (node.x0 + node.x1) / 2,
                    y: plot.y + (node.y0 + node.y1) / 2,
                    value: node.value,
                    fields: Object.freeze({ layer: node.layer }),
                }),
            );
        }
        drawn = {
            nodeId: series.nodeId,
            linkId: series.linkId,
            graph,
            columns,
        };
        return createLayoutView({ marks, frame, slop: 2 });
    }

    const layout: SankeyChartLayout = {
        family: "flow",
        view,
        error: () => error,
        keymap: (direction): readonly KeymapEntry[] => {
            const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
            const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
            return keymapOf(
                direction,
                [
                    { key: "ArrowDown", action: "next-point" },
                    { key: "ArrowUp", action: "previous-point" },
                    { key: forward, shift: false, action: "next-series" },
                    { key: back, shift: false, action: "previous-series" },
                    { key: ">", action: "child" },
                    { key: "<", action: "parent" },
                ],
                ["pan-forward", "pan-back", "zoom-in", "zoom-out"],
            );
        },
        key: (context) => {
            if (!drawn) return null;
            const { graph, nodeId, linkId, columns } = drawn;
            const focused = context.focused;
            if (context.action === "child" || context.action === "parent") {
                if (!focused || !linkId) return null;
                const down = context.action === "child";
                if (focused.seriesId === linkId) {
                    const link = graph.links.find(
                        (entry) => entry.index === focused.index,
                    );
                    return link
                        ? {
                              seriesId: nodeId,
                              index: down ? link.target : link.source,
                          }
                        : null;
                }
                const link = graph.links
                    .filter(
                        (entry) =>
                            (down ? entry.source : entry.target) ===
                            focused.index,
                    )
                    .sort((a, b) => (down ? a.y0 - b.y0 : a.y1 - b.y1))[0];
                return link ? { seriesId: linkId, index: link.index } : null;
            }
            if (focused && focused.seriesId === linkId) {
                // on a link, the arrows walk the links of the same source
                const link = graph.links.find(
                    (entry) => entry.index === focused.index,
                );
                const siblings = graph.links
                    .filter(
                        (entry) =>
                            entry.source === link?.source &&
                            entry.thickness > 0,
                    )
                    .sort((a, b) => a.y0 - b.y0)
                    .map((entry) => ({ seriesId: linkId, index: entry.index }));
                return navigateGroups([siblings], context.action, focused);
            }
            return navigateGroups(columns, context.action, focused);
        },
        announce: (event): AnnouncedChange | undefined => {
            // a focus: the flow (not the stored y, which a node has none of), placed in its column
            // or among its source's links
            const { before, after } = event;
            const point = after.focusedPoint;
            if (
                event.transient ||
                !drawn ||
                !point ||
                point === before.focusedPoint
            )
                return undefined;
            const { graph, nodeId, linkId, columns } = drawn;
            const selected = after.selection.some(
                (entry) =>
                    entry.seriesId === point.seriesId &&
                    entry.index === point.index,
            );
            if (point.seriesId === nodeId) {
                const node = graph.nodes[point.index];
                const column = node ? (columns[node.layer] ?? []) : [];
                const rank = column.findIndex(
                    (entry) => entry.index === point.index,
                );
                if (!node || rank < 0) return undefined;
                return {
                    kind: "focus",
                    seriesId: nodeId,
                    index: point.index,
                    x: point.index,
                    y: node.value,
                    position: rank + 1,
                    count: column.length,
                    selected,
                    fields: { layer: node.layer },
                };
            }
            if (point.seriesId === linkId) {
                const link = graph.links.find(
                    (entry) => entry.index === point.index,
                );
                if (!link) return undefined;
                const siblings = graph.links
                    .filter(
                        (entry) =>
                            entry.source === link.source && entry.thickness > 0,
                    )
                    .sort((a, b) => a.y0 - b.y0);
                return {
                    kind: "focus",
                    seriesId: linkId,
                    index: point.index,
                    x: point.index,
                    y: link.value,
                    position: siblings.indexOf(link) + 1,
                    count: siblings.length,
                    selected,
                    fields: { source: link.source, target: link.target },
                };
            }
            return undefined;
        },
    };
    return Object.freeze(layout);
}
