// The sankey layout: nodes in columns by their longest path from a source (sinks pushed to the
// last column), a height by their flow, then a few relaxation passes that move each node towards
// the flow-weighted centre of its neighbours and resolve overlaps; each link a band whose
// thickness is its value. Written from the layered-drawing method (Sugiyama, Tagawa and Toda,
// 1981: layers by longest path, then barycentre sweeps down and up the layers), weighted by flow;
// no library code (AGENTS.md rule 6). A cycle has no columns: the layout refuses it, as a typed
// result.
import type { CommandResult } from "../../commands/command-types.ts";

export interface SankeyLinkInput {
    readonly source: number;
    readonly target: number;
    readonly value: number;
}

export interface SankeyOptions {
    readonly width: number;
    readonly height: number;
    /** a node's width, pixels (default 12) */
    readonly nodeWidth?: number;
    /** the gap between two nodes of a column, pixels (default 8) */
    readonly nodePadding?: number;
    /** relaxation passes (default 6) */
    readonly iterations?: number;
}

export interface SankeyNode {
    readonly index: number;
    readonly layer: number;
    readonly value: number;
    readonly x0: number;
    readonly x1: number;
    readonly y0: number;
    readonly y1: number;
}

export interface SankeyLink {
    /** the link's row in its series */
    readonly index: number;
    readonly source: number;
    readonly target: number;
    readonly value: number;
    /** the band's centre at the source and at the target */
    readonly y0: number;
    readonly y1: number;
    readonly thickness: number;
}

export interface SankeyGraph {
    readonly nodes: readonly SankeyNode[];
    readonly links: readonly SankeyLink[];
    readonly layers: number;
}

interface Box {
    layer: number;
    value: number;
    y0: number;
    y1: number;
}

export function layoutSankey(
    nodeCount: number,
    input: readonly SankeyLinkInput[],
    options: SankeyOptions,
): CommandResult<SankeyGraph> {
    const nodeWidth = options.nodeWidth ?? 12;
    const padding = options.nodePadding ?? 8;
    const iterations = options.iterations ?? 6;
    const outgoing: number[][] = Array.from({ length: nodeCount }, () => []);
    const incoming: number[][] = Array.from({ length: nodeCount }, () => []);
    const links: {
        index: number;
        source: number;
        target: number;
        value: number;
    }[] = [];
    for (let index = 0; index < input.length; index++) {
        const link = input[index] as SankeyLinkInput;
        const { source, target } = link;
        if (
            !Number.isInteger(source) ||
            !Number.isInteger(target) ||
            source < 0 ||
            target < 0 ||
            source >= nodeCount ||
            target >= nodeCount
        ) {
            return {
                ok: false,
                error: {
                    code: "invalid_payload",
                    message: `links node ${source} to ${target}, outside the ${nodeCount} nodes`,
                    path: `/${index}`,
                },
            };
        }
        const value = Number.isFinite(link.value) ? Math.max(link.value, 0) : 0;
        outgoing[source]?.push(links.length);
        incoming[target]?.push(links.length);
        links.push({ index, source, target, value });
    }

    // the columns: Kahn's order, each node one past its deepest source; a node left over is on a cycle
    const pending = incoming.map((list) => list.length);
    const layer = new Int32Array(nodeCount);
    const queue: number[] = [];
    for (let node = 0; node < nodeCount; node++)
        if (pending[node] === 0) queue.push(node);
    let seen = 0;
    while (seen < queue.length) {
        const node = queue[seen++] as number;
        for (const at of outgoing[node] as number[]) {
            const target = (links[at] as { target: number }).target;
            layer[target] = Math.max(
                layer[target] as number,
                (layer[node] as number) + 1,
            );
            pending[target] = (pending[target] as number) - 1;
            if (pending[target] === 0) queue.push(target);
        }
    }
    if (seen < nodeCount) {
        const node = pending.findIndex((count) => count > 0);
        return {
            ok: false,
            error: {
                code: "refused",
                message: `the links form a cycle through node ${node}: a sankey needs a flow without cycles`,
                path: "",
            },
        };
    }
    let layers = 0;
    for (let node = 0; node < nodeCount; node++)
        layers = Math.max(layers, (layer[node] as number) + 1);
    for (let node = 0; node < nodeCount; node++) {
        if (
            (outgoing[node] as number[]).length === 0 &&
            (incoming[node] as number[]).length > 0
        ) {
            layer[node] = layers - 1;
        }
    }

    const boxes: Box[] = [];
    for (let node = 0; node < nodeCount; node++) {
        let into = 0;
        let out = 0;
        for (const at of incoming[node] as number[])
            into += (links[at] as { value: number }).value;
        for (const at of outgoing[node] as number[])
            out += (links[at] as { value: number }).value;
        boxes.push({
            layer: layer[node] as number,
            value: Math.max(into, out),
            y0: 0,
            y1: 0,
        });
    }
    const columns: number[][] = Array.from({ length: layers }, () => []);
    for (let node = 0; node < nodeCount; node++)
        columns[(boxes[node] as Box).layer]?.push(node);

    // one vertical scale for every column: the fullest column fills the height
    let ky = Number.POSITIVE_INFINITY;
    for (const column of columns) {
        let sum = 0;
        for (const node of column) sum += (boxes[node] as Box).value;
        const room = options.height - Math.max(0, column.length - 1) * padding;
        if (sum > 0) ky = Math.min(ky, room / sum);
    }
    if (!Number.isFinite(ky) || ky < 0) ky = 0;
    for (const column of columns) {
        let y = 0;
        for (const node of column) {
            const box = boxes[node] as Box;
            box.y0 = y;
            box.y1 = y + box.value * ky;
            y = box.y1 + padding;
        }
    }

    const resolve = (column: number[]) => {
        column.sort((a, b) => (boxes[a] as Box).y0 - (boxes[b] as Box).y0);
        let y = 0;
        for (const node of column) {
            const box = boxes[node] as Box;
            const shift = y - box.y0;
            if (shift > 0) {
                box.y0 += shift;
                box.y1 += shift;
            }
            y = box.y1 + padding;
        }
        let bottom = options.height;
        for (let i = column.length - 1; i >= 0; i--) {
            const box = boxes[column[i] as number] as Box;
            const shift = box.y1 - bottom;
            if (shift > 0) {
                box.y0 -= shift;
                box.y1 -= shift;
            }
            bottom = box.y0 - padding;
        }
    };
    const centre = (node: number) =>
        ((boxes[node] as Box).y0 + (boxes[node] as Box).y1) / 2;
    const relax = (
        column: number[],
        by: "incoming" | "outgoing",
        alpha: number,
    ) => {
        for (const node of column) {
            const list = (by === "incoming" ? incoming : outgoing)[
                node
            ] as number[];
            let weight = 0;
            let sum = 0;
            for (const at of list) {
                const link = links[at] as {
                    source: number;
                    target: number;
                    value: number;
                };
                const other = by === "incoming" ? link.source : link.target;
                sum += centre(other) * link.value;
                weight += link.value;
            }
            if (weight <= 0) continue;
            const box = boxes[node] as Box;
            const shift = (sum / weight - centre(node)) * alpha;
            box.y0 += shift;
            box.y1 += shift;
        }
    };
    for (let pass = 0; pass < iterations; pass++) {
        // a linear schedule: the first pass moves a node all the way, the last a little
        const alpha = (iterations - pass) / iterations;
        for (let at = 1; at < layers; at++) {
            relax(columns[at] as number[], "incoming", alpha);
            resolve(columns[at] as number[]);
        }
        for (let at = layers - 2; at >= 0; at--) {
            relax(columns[at] as number[], "outgoing", alpha);
            resolve(columns[at] as number[]);
        }
    }

    // the bands, stacked at each end in the order of the node at the other end
    const sourceY = new Float64Array(links.length);
    const targetY = new Float64Array(links.length);
    for (let node = 0; node < nodeCount; node++) {
        const box = boxes[node] as Box;
        const out = [...(outgoing[node] as number[])].sort(
            (a, b) =>
                centre((links[a] as { target: number }).target) -
                centre((links[b] as { target: number }).target),
        );
        let y = box.y0;
        for (const at of out) {
            const thickness = (links[at] as { value: number }).value * ky;
            sourceY[at] = y + thickness / 2;
            y += thickness;
        }
        const into = [...(incoming[node] as number[])].sort(
            (a, b) =>
                centre((links[a] as { source: number }).source) -
                centre((links[b] as { source: number }).source),
        );
        y = box.y0;
        for (const at of into) {
            const thickness = (links[at] as { value: number }).value * ky;
            targetY[at] = y + thickness / 2;
            y += thickness;
        }
    }

    const step = layers > 1 ? (options.width - nodeWidth) / (layers - 1) : 0;
    const nodes: SankeyNode[] = boxes.map((box, index) =>
        Object.freeze({
            index,
            layer: box.layer,
            value: box.value,
            x0: box.layer * step,
            x1: box.layer * step + nodeWidth,
            y0: box.y0,
            y1: box.y1,
        }),
    );
    return {
        ok: true,
        value: Object.freeze({
            nodes: Object.freeze(nodes),
            links: Object.freeze(
                links.map((link, at) =>
                    Object.freeze({
                        index: link.index,
                        source: link.source,
                        target: link.target,
                        value: link.value,
                        y0: sourceY[at] as number,
                        y1: targetY[at] as number,
                        thickness: link.value * ky,
                    }),
                ),
            ),
            layers,
        }),
    };
}
