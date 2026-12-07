// The network family (Q8): a `node` series and a `link` series placed by a force simulation that
// steps on the host's frames until it cools. A press on a node drags it (transient `node.pin`
// steps, one `node.pin` at the end: undoable, in the URL); `node.unpin` frees it. Keyboard: the
// inline arrows walk the nodes in row order, ArrowDown goes on to a neighbour of the focused node
// (each press the next one), ArrowUp or Backspace goes back to the node focused before.

import { affineTransform } from "../../coord/view-transform.ts";
import type { StoredSeries } from "../../data/create-chart-data.ts";
import type { KeymapEntry } from "../../keyboard/keymap.ts";
import { keymapOf } from "../../keyboard/keymap.ts";
import { navigateGroups } from "../../keyboard/navigate-groups.ts";
import type {
    BufferLayout,
    ChartLayout,
    LayoutInput,
    LayoutPress,
} from "../../marks/chart-layout.ts";
import type { LayoutFrame } from "../../marks/mark.ts";
import { emptyMarkBuffers, type MarkRun } from "../../marks/mark-buffers.ts";
import type { PointRef } from "../../model/chart-types.ts";
import { graphSeriesOf } from "../graph/graph-data.ts";
import {
    createForceSimulation,
    type ForceOptions,
    type ForceSimulation,
    type ForceSimulationFactory,
} from "./create-force-simulation.ts";
import { nodePin, nodeUnpin } from "./node-pin.ts";

export interface GraphLayoutOptions extends ForceOptions {
    /** a node's radius, pixels, before its value adds to it (default 3) */
    readonly radius?: number;
    /** simulation steps per frame (default 1) */
    readonly stepsPerFrame?: number;
    /**
     * where the simulation runs: in the page (default, `createForceSimulation`) or in a worker
     * (`forceWorkerSimulation` of `@poc/chart/worker`: the main thread never steps it)
     */
    readonly simulation?: ForceSimulationFactory;
}

interface Transform {
    readonly cx: number;
    readonly cy: number;
    readonly scale: number;
}

const EMPTY = new Float64Array(0);

export function createGraphLayout(
    options: GraphLayoutOptions = {},
): ChartLayout {
    const baseRadius = options.radius ?? 3;
    const stepsPerFrame = options.stepsPerFrame ?? 1;
    const simulate = options.simulation ?? createForceSimulation;
    /** the simulation's moves when the layout last saw it */
    let seenMoves = -1;
    let simulation: ForceSimulation | undefined;
    let builtFrom:
        | { nodes: StoredSeries; links: StoredSeries | undefined }
        | undefined;
    let neighbours: number[][] = [];
    let pinnedNow = new Map<number, string>();
    let revision = 0;
    let transform: Transform = { cx: 0, cy: 0, scale: 1 };
    let held = false;
    let nodeId = "";
    let order: PointRef[] = [];
    // keyboard: the trail of nodes focused through neighbours, and each node's last neighbour visited
    const trail: number[] = [];
    const lastNeighbour = new Map<number, number>();

    const build = (nodes: StoredSeries, links: StoredSeries | undefined) => {
        if (builtFrom && builtFrom.nodes === nodes && builtFrom.links === links)
            return;
        const source = links?.fields?.source ?? EMPTY;
        const target = links?.fields?.target ?? EMPTY;
        simulation?.stop?.();
        simulation = simulate(nodes.y.length, { source, target }, options);
        builtFrom = { nodes, links };
        pinnedNow = new Map();
        neighbours = Array.from({ length: nodes.y.length }, () => []);
        for (let at = 0; at < Math.min(source.length, target.length); at++) {
            const s = source[at] as number;
            const t = target[at] as number;
            if (s === t) continue;
            neighbours[s]?.push(t);
            neighbours[t]?.push(s);
        }
        for (const list of neighbours) list.sort((a, b) => a - b);
        trail.length = 0;
        lastNeighbour.clear();
    };

    /** what the buffers of a graph keep from one step to the next: all but the positions */
    let fixed:
        | {
              readonly nodes: StoredSeries;
              readonly links: StoredSeries | undefined;
              readonly nodeId: string;
              readonly linkId: string | undefined;
              /** the links drawn: their row and ends */
              readonly rows: Float64Array;
              readonly ends: Uint32Array;
              readonly markStart: Uint32Array;
              readonly radius: Float64Array;
              readonly degree: Float64Array;
          }
        | undefined;
    /** the positions the fit was taken from (`moves`), and the fit */
    let fittedAt = -1;

    /** builds the simulation for the data, applies the state's pins, and fits the graph */
    function sync(input: LayoutInput): boolean {
        const series = graphSeriesOf(input.state, input.data);
        if (!series) {
            simulation?.stop?.();
            simulation = undefined;
            builtFrom = undefined;
            fixed = undefined;
            order = [];
            return false;
        }
        build(series.nodes, series.links);
        const sim = simulation as ForceSimulation;
        nodeId = series.nodeId;
        // the pins of the state, applied to the simulation
        const pins = new Map<number, string>();
        for (const pin of input.state.pinned ?? []) {
            if (pin.seriesId !== series.nodeId || pin.index >= sim.size)
                continue;
            const key = `${pin.x},${pin.y}`;
            pins.set(pin.index, key);
            if (pinnedNow.get(pin.index) !== key)
                sim.pin(pin.index, pin.x, pin.y);
        }
        for (const index of pinnedNow.keys()) {
            if (!pins.has(index)) sim.pin(index, Number.NaN, Number.NaN);
        }
        pinnedNow = pins;
        if (fixed?.nodes !== series.nodes || fixed.links !== series.links) {
            const { links } = series;
            const source = links?.fields?.source;
            const target = links?.fields?.target;
            const rows: number[] = [];
            const ends: number[] = [];
            if (series.linkId && links && source && target) {
                for (let at = 0; at < links.y.length; at++) {
                    const s = source[at] as number;
                    const t = target[at] as number;
                    if (s >= sim.size || t >= sim.size) continue;
                    rows.push(at);
                    ends.push(s, t);
                }
            }
            const radius = new Float64Array(sim.size);
            const degree = new Float64Array(sim.size);
            for (let i = 0; i < sim.size; i++) {
                const value = series.nodes.y[i] as number;
                radius[i] =
                    baseRadius +
                    Math.min(
                        6,
                        Math.sqrt(
                            Number.isFinite(value) && value > 0 ? value : 0,
                        ),
                    );
                degree[i] = neighbours[i]?.length ?? 0;
            }
            fixed = {
                nodes: series.nodes,
                links: series.links,
                nodeId: series.nodeId,
                linkId: series.linkId,
                rows: Float64Array.from(rows),
                ends: Uint32Array.from(ends),
                markStart: Uint32Array.from(
                    { length: rows.length + 1 },
                    (_, i) => i * 2,
                ),
                radius,
                degree,
            };
            order = Array.from({ length: sim.size }, (_, index) => ({
                seriesId: series.nodeId,
                index,
            }));
            fittedAt = -1;
        }
        // fit the graph in the plot (frozen while a node is held, so it stays under the pointer)
        const { plot } = input;
        const fitKey = sim.moves() * 1e6 + plot.width * 1e3 + plot.height;
        if (!held && fitKey !== fittedAt) {
            fittedAt = fitKey;
            let extent = 1;
            for (let i = 0; i < sim.size; i++) {
                extent = Math.max(
                    extent,
                    Math.abs(sim.x[i] as number),
                    Math.abs(sim.y[i] as number),
                );
            }
            const room = Math.max(
                1,
                Math.min(plot.width, plot.height) / 2 - baseRadius * 3,
            );
            transform = {
                cx: plot.x + plot.width / 2,
                cy: plot.y + plot.height / 2,
                scale: Math.min(1, room / extent),
            };
        }
        return true;
    }

    /**
     * The graph's marks as buffers in the simulation's own space (Epic H, #42): the links as one
     * polyline run (drawn batched, the ECharts `large` lines idea), then the nodes as one circle
     * run; each step copies the positions in, and the fit is the view transform.
     */
    function buffers(input: LayoutInput): BufferLayout {
        const { plot } = input;
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius: Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        if (!sync(input) || !fixed || !simulation) {
            return { buffers: emptyMarkBuffers(), frame };
        }
        const sim = simulation;
        const { rows, ends, links: linkSeries } = fixed;
        const seriesIds = fixed.linkId
            ? [fixed.linkId, fixed.nodeId]
            : [fixed.nodeId];
        const nodeSeries = seriesIds.length - 1;
        const runs: MarkRun[] = [];
        if (fixed.linkId && linkSeries && rows.length > 0) {
            const xs = new Float64Array(rows.length * 2);
            const ys = new Float64Array(rows.length * 2);
            const anchorX = new Float64Array(rows.length);
            const anchorY = new Float64Array(rows.length);
            const value = new Float64Array(rows.length);
            const sources = new Float64Array(rows.length);
            const targets = new Float64Array(rows.length);
            for (let k = 0; k < rows.length; k++) {
                const s = ends[k * 2] as number;
                const t = ends[k * 2 + 1] as number;
                const x0 = sim.x[s] as number;
                const y0 = sim.y[s] as number;
                const x1 = sim.x[t] as number;
                const y1 = sim.y[t] as number;
                xs[k * 2] = x0;
                ys[k * 2] = y0;
                xs[k * 2 + 1] = x1;
                ys[k * 2 + 1] = y1;
                anchorX[k] = (x0 + x1) / 2;
                anchorY[k] = (y0 + y1) / 2;
                value[k] = linkSeries.y[rows[k] as number] as number;
                sources[k] = s;
                targets[k] = t;
            }
            runs.push(
                Object.freeze({
                    kind: "polyline",
                    length: rows.length,
                    series: 0,
                    index: rows,
                    anchorX,
                    anchorY,
                    value,
                    part: 1,
                    fields: { source: sources, target: targets },
                    xs,
                    ys,
                    markStart: fixed.markStart,
                    width: 1,
                }),
            );
        }
        const cx = sim.x.slice();
        const cy = sim.y.slice();
        const pinned = new Float64Array(sim.size);
        for (const index of pinnedNow.keys()) pinned[index] = 1;
        runs.push(
            Object.freeze({
                kind: "circle",
                length: sim.size,
                series: nodeSeries,
                index: 0,
                anchorX: cx,
                anchorY: cy,
                value:
                    fixed.nodes.y.length === sim.size
                        ? fixed.nodes.y
                        : fixed.nodes.y.slice(0, sim.size),
                part: 2,
                fields: { degree: fixed.degree, pinned },
                cx,
                cy,
                r: fixed.radius,
            }),
        );
        let count = 0;
        for (const run of runs) count += run.length;
        return {
            buffers: Object.freeze({
                runs: Object.freeze(runs),
                seriesIds: Object.freeze(seriesIds),
                parts: Object.freeze(["link", "node"]),
                count,
            }),
            frame,
            slop: 4,
            hittable: (run) => run.kind === "circle",
        };
    }

    const layout: ChartLayout = {
        family: "network",
        commands: [nodePin, nodeUnpin],
        buffers,
        // a pin moves a node and marks it pinned
        layoutKey: (input) => [input.state.pinned],
        transform(input) {
            sync(input);
            return affineTransform(
                transform.scale,
                transform.cx,
                transform.scale,
                transform.cy,
            );
        },
        keymap: (direction): readonly KeymapEntry[] =>
            keymapOf(
                direction,
                [
                    { key: "ArrowDown", action: "next-neighbour" },
                    { key: "ArrowUp", action: "back" },
                    { key: "Backspace", action: "back" },
                ],
                [
                    "pan-forward",
                    "pan-back",
                    "zoom-in",
                    "zoom-out",
                    "next-series",
                    "previous-series",
                ],
            ),
        key: (context) => {
            const focused =
                context.focused?.seriesId === nodeId
                    ? context.focused.index
                    : -1;
            if (context.action === "next-neighbour") {
                if (focused < 0) return order[0] ?? null;
                const list = neighbours[focused] ?? [];
                if (list.length === 0) return null;
                const last = lastNeighbour.get(focused);
                const rank =
                    last === undefined
                        ? 0
                        : (list.indexOf(last) + 1) % list.length;
                const next = list[rank] as number;
                lastNeighbour.set(focused, next);
                trail.push(focused);
                return { seriesId: nodeId, index: next };
            }
            if (context.action === "back") {
                const previous = trail.pop();
                return previous === undefined
                    ? null
                    : { seriesId: nodeId, index: previous };
            }
            const next = navigateGroups(
                [order],
                context.action,
                context.focused,
            );
            if (next) trail.length = 0;
            return next;
        },
        press: (context, _x, _y, hit): LayoutPress | null => {
            if (hit?.part !== "node" || hit.seriesId !== nodeId) return null;
            const { seriesId, index } = hit;
            const before = context.input.state.pinned?.find(
                (pin) => pin.seriesId === seriesId && pin.index === index,
            );
            const at = (px: number, py: number) => ({
                seriesId,
                index,
                x: (px - transform.cx) / transform.scale,
                y: (py - transform.cy) / transform.scale,
            });
            return {
                move(px, py) {
                    held = true;
                    context.run("node.pin", at(px, py), { transient: true });
                },
                end(px, py) {
                    held = false;
                    context.run("node.pin", at(px, py));
                },
                cancel() {
                    // back to the node's pin before the press, transiently: no undo step
                    held = false;
                    if (before)
                        context.run("node.pin", before, { transient: true });
                    else
                        context.run(
                            "node.unpin",
                            { seriesId, index },
                            { transient: true },
                        );
                },
            };
        },
        step: () => {
            if (!simulation) return false;
            let moving = false;
            // a worker's simulation steps there: one call takes its last positions
            const calls = options.simulation ? 1 : stepsPerFrame;
            for (let i = 0; i < calls; i++)
                moving = simulation.step() || moving;
            const moves = simulation.moves();
            if (moves !== seenMoves) {
                seenMoves = moves;
                revision += 1;
            }
            return moving;
        },
        revision: () => revision,
    };
    return Object.freeze(layout);
}
