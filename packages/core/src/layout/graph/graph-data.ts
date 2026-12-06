// A graph as the app gives it (nodes with ids, links between ids) and as the data store keeps
// it: a `node` series (a row per node, its value in `y`) and a `link` series (a row per link, its
// value in `y`, its ends' node rows in the `source` and `target` fields). The sankey and the
// network layouts read the same two series.
import type { CommandResult } from "../../commands/command-types.ts";
import type { ChartData } from "../../data/create-chart-data.ts";
import type { SeriesData } from "../../data/series-data.ts";
import type { ChartState } from "../../model/chart-types.ts";

export interface GraphNodeRow {
    readonly id: string;
    readonly value?: number;
}

export interface GraphLinkRow {
    readonly source: string;
    readonly target: string;
    readonly value?: number;
}

/** The two series of a graph, with each node's id by row. */
export function graphData(
    nodes: readonly GraphNodeRow[],
    links: readonly GraphLinkRow[],
): CommandResult<{
    readonly nodes: SeriesData;
    readonly links: SeriesData;
    readonly ids: readonly string[];
}> {
    const indexOf = new Map<string, number>();
    const x = new Float64Array(nodes.length);
    const y = new Float64Array(nodes.length);
    for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index] as GraphNodeRow;
        if (indexOf.has(node.id)) {
            return {
                ok: false,
                error: {
                    code: "invalid_payload",
                    message: `duplicates the id "${node.id}"`,
                    path: `/nodes/${index}/id`,
                },
            };
        }
        indexOf.set(node.id, index);
        x[index] = index;
        y[index] = node.value ?? 0;
    }
    const lx = new Float64Array(links.length);
    const ly = new Float64Array(links.length);
    const source = new Float64Array(links.length);
    const target = new Float64Array(links.length);
    for (let index = 0; index < links.length; index++) {
        const link = links[index] as GraphLinkRow;
        for (const end of ["source", "target"] as const) {
            if (!indexOf.has(link[end])) {
                return {
                    ok: false,
                    error: {
                        code: "not_found",
                        message: `links to an unknown node "${link[end]}"`,
                        path: `/links/${index}/${end}`,
                    },
                };
            }
        }
        lx[index] = index;
        ly[index] = link.value ?? 1;
        source[index] = indexOf.get(link.source) as number;
        target[index] = indexOf.get(link.target) as number;
    }
    return {
        ok: true,
        value: Object.freeze({
            nodes: { x, y },
            links: { x: lx, y: ly, fields: { source, target } },
            ids: Object.freeze(nodes.map((node) => node.id)),
        }),
    };
}

/** The first visible node and link series of a state, with their stored data. */
export function graphSeriesOf(state: ChartState, data: ChartData) {
    const nodeSeries = state.series.find(
        (entry) => entry.kind === "node" && !entry.hidden,
    );
    const linkSeries = state.series.find(
        (entry) => entry.kind === "link" && !entry.hidden,
    );
    const nodes = nodeSeries ? data.get(nodeSeries.id) : undefined;
    const links = linkSeries ? data.get(linkSeries.id) : undefined;
    if (!nodeSeries || !nodes) return undefined;
    return {
        nodeId: nodeSeries.id,
        nodes,
        linkId: linkSeries && links ? linkSeries.id : undefined,
        links: linkSeries && links ? links : undefined,
    };
}
