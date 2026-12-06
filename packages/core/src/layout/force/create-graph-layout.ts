// The network family (Q8): a `node` series and a `link` series placed by a force simulation that
// steps on the host's frames until it cools. A press on a node drags it (transient `node.pin`
// steps, one `node.pin` at the end: undoable, in the URL); `node.unpin` frees it. Keyboard: the
// inline arrows walk the nodes in row order, ArrowDown goes on to a neighbour of the focused node
// (each press the next one), ArrowUp or Backspace goes back to the node focused before.

import type { StoredSeries } from "../../data/create-chart-data.ts";
import type { KeymapEntry } from "../../keyboard/keymap.ts";
import { keymapOf } from "../../keyboard/keymap.ts";
import { navigateGroups } from "../../keyboard/navigate-groups.ts";
import type {
    ChartLayout,
    LayoutInput,
    LayoutPress,
} from "../../marks/chart-layout.ts";
import {
    createLayoutView,
    type LayoutView,
} from "../../marks/create-layout-view.ts";
import type { LayoutFrame, Mark } from "../../marks/mark.ts";
import type { PointRef } from "../../model/chart-types.ts";
import { graphSeriesOf } from "../graph/graph-data.ts";
import {
    createForceSimulation,
    type ForceOptions,
    type ForceSimulation,
} from "./create-force-simulation.ts";
import { nodePin, nodeUnpin } from "./node-pin.ts";

export interface GraphLayoutOptions extends ForceOptions {
    /** a node's radius, pixels, before its value adds to it (default 3) */
    readonly radius?: number;
    /** simulation steps per frame (default 1) */
    readonly stepsPerFrame?: number;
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
        simulation = createForceSimulation(
            nodes.y.length,
            { source, target },
            options,
        );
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

    function view(input: LayoutInput): LayoutView {
        const { plot } = input;
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius: Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        const series = graphSeriesOf(input.state, input.data);
        if (!series) {
            simulation = undefined;
            builtFrom = undefined;
            order = [];
            return createLayoutView({ marks: [], frame });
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

        // fit the graph in the plot (frozen while a node is held, so it stays under the pointer)
        if (!held) {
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
                cx: frame.cx,
                cy: frame.cy,
                scale: Math.min(1, room / extent),
            };
        }
        const { cx, cy, scale } = transform;
        const marks: Mark[] = [];
        const { links } = series;
        const source = links?.fields?.source;
        const target = links?.fields?.target;
        if (series.linkId && links && source && target) {
            for (let at = 0; at < links.y.length; at++) {
                const s = source[at] as number;
                const t = target[at] as number;
                if (s >= sim.size || t >= sim.size) continue;
                const points = new Float64Array([
                    cx + (sim.x[s] as number) * scale,
                    cy + (sim.y[s] as number) * scale,
                    cx + (sim.x[t] as number) * scale,
                    cy + (sim.y[t] as number) * scale,
                ]);
                marks.push({
                    seriesId: series.linkId,
                    index: at,
                    part: "link",
                    shape: { type: "polyline", points, width: 1 },
                    x: ((points[0] as number) + (points[2] as number)) / 2,
                    y: ((points[1] as number) + (points[3] as number)) / 2,
                    value: links.y[at] as number,
                    fields: { source: s, target: t },
                });
            }
        }
        order = [];
        for (let i = 0; i < sim.size; i++) {
            const value = series.nodes.y[i] as number;
            const px = cx + (sim.x[i] as number) * scale;
            const py = cy + (sim.y[i] as number) * scale;
            order.push({ seriesId: series.nodeId, index: i });
            marks.push({
                seriesId: series.nodeId,
                index: i,
                part: "node",
                shape: {
                    type: "circle",
                    cx: px,
                    cy: py,
                    r:
                        baseRadius +
                        Math.min(
                            6,
                            Math.sqrt(
                                Number.isFinite(value) && value > 0 ? value : 0,
                            ),
                        ),
                },
                x: px,
                y: py,
                value,
                fields: {
                    degree: neighbours[i]?.length ?? 0,
                    pinned: pinnedNow.has(i) ? 1 : 0,
                },
            });
        }
        return createLayoutView({
            marks,
            frame,
            slop: 4,
            hittable: (mark) => mark.part === "node",
        });
    }

    const layout: ChartLayout = {
        family: "network",
        commands: [nodePin, nodeUnpin],
        view,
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
            for (let i = 0; i < stepsPerFrame; i++)
                moving = simulation.step() || moving;
            if (moving) revision += 1;
            return moving;
        },
        revision: () => revision,
    };
    return Object.freeze(layout);
}
