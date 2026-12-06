// The polar family (Q8): pie and donut (nested rings for several series), radar, gauge, polar
// bars and the rose (Nightingale), placed through the polar coordinate system. Marks are arcs
// (slices, bars, the gauge's value) and circles (a radar's vertices); guides are the rings,
// spokes, bands, ticks, the radar's areas and the gauge's needle. Keyboard: the arrows walk a
// series' points, Down/Up change series (the default group navigation).
import { createPolar } from "../coord/create-polar.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import type { KeymapEntry } from "../keyboard/keymap.ts";
import { keymapOf } from "../keyboard/keymap.ts";
import { navigateGroups } from "../keyboard/navigate-groups.ts";
import type { ChartLayout, LayoutInput } from "../marks/chart-layout.ts";
import {
    createLayoutView,
    type LayoutView,
} from "../marks/create-layout-view.ts";
import type { Guide, LayoutFrame, Mark } from "../marks/mark.ts";
import type { PointRef, SeriesDescriptor } from "../model/chart-types.ts";
import { niceLinearDomain } from "../scale/create-linear-scale.ts";
import { linearTicks } from "../tick/linear-ticks.ts";
import { sliceExplode } from "./slice-explode.ts";

export interface PolarLayoutOptions {
    /** a donut's hole, as a share of the radius (default 0: a pie) */
    readonly innerRadius?: number;
    /** the gap between slices and bars, radians (default 0) */
    readonly padAngle?: number;
    /** the sweep, radians clockwise from 12 o'clock (default a full turn; a gauge: ±135°) */
    readonly startAngle?: number;
    readonly endAngle?: number;
    /** pixels kept between the outer radius and the plot's edge (default 8) */
    readonly margin?: number;
    /** how far an exploded slice moves out, pixels (default 10) */
    readonly explodeOffset?: number;
    /** radar and polar bars: the radius' top value (default: the data's, widened to a tick) */
    readonly max?: number;
    /** radar and polar bars: about this many rings (default 4) */
    readonly rings?: number;
    /** polar bars: `"sqrt"` makes a rose, whose petal areas follow the values */
    readonly radiusScale?: "linear" | "sqrt";
    /** gauge: the value range (default 0 to 100) and the ends of its bands */
    readonly min?: number;
    readonly gaugeMax?: number;
    readonly bands?: readonly number[];
    /** gauge: the value arc's thickness, as a share of the radius (default 0.18) */
    readonly thickness?: number;
}

const TAU = Math.PI * 2;
const GAUGE_SWEEP = (Math.PI * 3) / 4;

/** The values of a series that count (finite, not negative for a pie). */
function valuesOf(data: ChartData, seriesId: string): Float64Array {
    return data.get(seriesId)?.y ?? new Float64Array();
}

function polarFrame(
    input: LayoutInput,
    margin: number,
    inner: number,
): LayoutFrame {
    const { plot } = input;
    const radius = Math.max(0, Math.min(plot.width, plot.height) / 2 - margin);
    return Object.freeze({
        ...plot,
        cx: plot.x + plot.width / 2,
        cy: plot.y + plot.height / 2,
        radius,
        innerRadius: radius * inner,
    });
}

const arcMark = (
    seriesId: string,
    index: number,
    cx: number,
    cy: number,
    inner: number,
    outer: number,
    start: number,
    end: number,
    value: number,
    fields?: Mark["fields"],
): Mark => {
    const middle = (start + end) / 2;
    const anchor = (inner + outer) / 2;
    return Object.freeze({
        seriesId,
        index,
        shape: Object.freeze({
            type: "arc" as const,
            cx,
            cy,
            innerRadius: inner,
            outerRadius: outer,
            startAngle: start,
            endAngle: end,
        }),
        x: cx + anchor * Math.sin(middle),
        y: cy - anchor * Math.cos(middle),
        value,
        ...(fields ? { fields: Object.freeze(fields) } : {}),
    });
};

const ringGuide = (
    kind: string,
    index: number,
    cx: number,
    cy: number,
    radius: number,
    value: number,
): Guide =>
    Object.freeze({
        kind,
        index,
        shape: Object.freeze({
            type: "arc" as const,
            cx,
            cy,
            innerRadius: 0,
            outerRadius: radius,
            startAngle: 0,
            endAngle: TAU,
        }),
        x: cx,
        y: cy - radius,
        value,
    });

/** Creates the polar family's layout. */
export function createPolarLayout(
    options: PolarLayoutOptions = {},
): ChartLayout {
    const margin = options.margin ?? 8;
    const pad = options.padAngle ?? 0;
    const explodeOffset = options.explodeOffset ?? 10;
    const ringCount = options.rings ?? 4;
    let groups: readonly (readonly PointRef[])[] = [];

    function pies(
        input: LayoutInput,
        series: readonly SeriesDescriptor[],
        frame: LayoutFrame,
        marks: Mark[],
        order: PointRef[][],
    ) {
        const start = options.startAngle ?? 0;
        const end = options.endAngle ?? TAU;
        const exploded = input.state.exploded ?? [];
        // several pie series are nested rings, the first innermost
        const band = (frame.radius - frame.innerRadius) / series.length;
        series.forEach((entry, ring) => {
            const values = valuesOf(input.data, entry.id);
            let total = 0;
            for (const value of values) if (value > 0) total += value;
            const inner = frame.innerRadius + band * ring;
            const outer = inner + band;
            const points: PointRef[] = [];
            let angle = start;
            values.forEach((raw, index) => {
                const value = Number.isFinite(raw) ? Math.max(raw, 0) : 0;
                const sweep = total > 0 ? ((end - start) * value) / total : 0;
                if (sweep <= 0) return;
                const padded = Math.min(pad, sweep / 2);
                const out = exploded.some(
                    (point) =>
                        point.seriesId === entry.id && point.index === index,
                );
                const middle = angle + sweep / 2;
                const dx = out ? explodeOffset * Math.sin(middle) : 0;
                const dy = out ? -explodeOffset * Math.cos(middle) : 0;
                marks.push(
                    arcMark(
                        entry.id,
                        index,
                        frame.cx + dx,
                        frame.cy + dy,
                        inner,
                        outer,
                        angle + padded / 2,
                        angle + sweep - padded / 2,
                        value,
                        { share: value / total },
                    ),
                );
                points.push({ seriesId: entry.id, index });
                angle += sweep;
            });
            order.push(points);
        });
    }

    function radiusTicks(top: number): { max: number; ticks: number[] } {
        const [, max] =
            options.max !== undefined
                ? [0, options.max]
                : niceLinearDomain([0, top > 0 ? top : 1], ringCount);
        return {
            max,
            ticks: linearTicks(0, max, ringCount).filter((tick) => tick > 0),
        };
    }

    function radars(
        input: LayoutInput,
        series: readonly SeriesDescriptor[],
        frame: LayoutFrame,
        marks: Mark[],
        guides: Guide[],
        order: PointRef[][],
    ) {
        let count = 0;
        let top = 0;
        for (const entry of series) {
            const values = valuesOf(input.data, entry.id);
            count = Math.max(count, values.length);
            for (const value of values) if (value > top) top = value;
        }
        if (count === 0) return;
        const { max, ticks } = radiusTicks(top);
        const polar = createPolar({
            cx: frame.cx,
            cy: frame.cy,
            angle: { domain: [0, count], range: [0, TAU] },
            radius: { domain: [0, max], range: [0, frame.radius] },
        });
        // rings as polygons through the spokes, then the spokes
        ticks.forEach((tick, index) => {
            const ring = new Float64Array(count * 2);
            for (let i = 0; i < count; i++) {
                const [x, y] = polar.project(i, tick);
                ring[2 * i] = x;
                ring[2 * i + 1] = y;
            }
            guides.push(
                Object.freeze({
                    kind: "ring",
                    index,
                    shape: Object.freeze({
                        type: "polygon" as const,
                        rings: [ring],
                    }),
                    x: ring[0] as number,
                    y: ring[1] as number,
                    value: tick,
                }),
            );
        });
        for (let i = 0; i < count; i++) {
            const [x, y] = polar.project(i, max);
            guides.push(
                Object.freeze({
                    kind: "spoke",
                    index: i,
                    shape: Object.freeze({
                        type: "polyline" as const,
                        points: Float64Array.of(frame.cx, frame.cy, x, y),
                        width: 1,
                    }),
                    x,
                    y,
                    value: i,
                }),
            );
        }
        series.forEach((entry, seriesIndex) => {
            const values = valuesOf(input.data, entry.id);
            const ring = new Float64Array(values.length * 2);
            const points: PointRef[] = [];
            values.forEach((raw, index) => {
                const value = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                const [x, y] = polar.project(index, value);
                ring[2 * index] = x;
                ring[2 * index + 1] = y;
                if (!Number.isFinite(raw)) return;
                marks.push(
                    Object.freeze({
                        seriesId: entry.id,
                        index,
                        shape: Object.freeze({
                            type: "circle" as const,
                            cx: x,
                            cy: y,
                            r: 4,
                        }),
                        x,
                        y,
                        value: raw,
                    }),
                );
                points.push({ seriesId: entry.id, index });
            });
            guides.push(
                Object.freeze({
                    kind: "area",
                    index: seriesIndex,
                    seriesId: entry.id,
                    shape: Object.freeze({
                        type: "polygon" as const,
                        rings: [ring],
                    }),
                    x: frame.cx,
                    y: frame.cy,
                    value: seriesIndex,
                }),
            );
            order.push(points);
        });
    }

    function gauges(
        input: LayoutInput,
        series: readonly SeriesDescriptor[],
        frame: LayoutFrame,
        marks: Mark[],
        guides: Guide[],
        order: PointRef[][],
    ) {
        const start = options.startAngle ?? -GAUGE_SWEEP;
        const end = options.endAngle ?? GAUGE_SWEEP;
        const min = options.min ?? 0;
        const max = options.gaugeMax ?? 100;
        const outer = frame.radius;
        const inner = outer * (1 - (options.thickness ?? 0.18));
        const polar = createPolar({
            cx: frame.cx,
            cy: frame.cy,
            angle: { domain: [min, max], range: [start, end] },
            radius: { domain: [0, 1], range: [0, outer] },
        });
        const clamp = (value: number) => Math.max(min, Math.min(max, value));
        let from = min;
        (options.bands ?? []).forEach((to, index) => {
            guides.push(
                Object.freeze({
                    kind: "band",
                    index,
                    shape: Object.freeze({
                        type: "arc" as const,
                        cx: frame.cx,
                        cy: frame.cy,
                        innerRadius: inner,
                        outerRadius: outer,
                        startAngle: polar.angleOf(clamp(from)),
                        endAngle: polar.angleOf(clamp(to)),
                    }),
                    x: frame.cx,
                    y: frame.cy,
                    value: to,
                }),
            );
            from = to;
        });
        linearTicks(min, max, 5).forEach((tick, index) => {
            const angle = polar.angleOf(tick);
            const r0 = inner - 4;
            const r1 = inner - 10;
            guides.push(
                Object.freeze({
                    kind: "tick",
                    index,
                    shape: Object.freeze({
                        type: "polyline" as const,
                        points: Float64Array.of(
                            frame.cx + r0 * Math.sin(angle),
                            frame.cy - r0 * Math.cos(angle),
                            frame.cx + r1 * Math.sin(angle),
                            frame.cy - r1 * Math.cos(angle),
                        ),
                        width: 1,
                    }),
                    x: frame.cx + (r1 - 12) * Math.sin(angle),
                    y: frame.cy - (r1 - 12) * Math.cos(angle),
                    value: tick,
                }),
            );
        });
        series.forEach((entry) => {
            const raw = valuesOf(input.data, entry.id)[0];
            if (raw === undefined || !Number.isFinite(raw)) return;
            const angle = polar.angleOf(clamp(raw));
            marks.push(
                arcMark(
                    entry.id,
                    0,
                    frame.cx,
                    frame.cy,
                    inner,
                    outer,
                    start,
                    angle,
                    raw,
                    {
                        share: (clamp(raw) - min) / (max - min || 1),
                    },
                ),
            );
            const needle = inner * 0.85;
            guides.push(
                Object.freeze({
                    kind: "needle",
                    index: 0,
                    seriesId: entry.id,
                    shape: Object.freeze({
                        type: "polyline" as const,
                        points: Float64Array.of(
                            frame.cx,
                            frame.cy,
                            frame.cx + needle * Math.sin(angle),
                            frame.cy - needle * Math.cos(angle),
                        ),
                        width: 2,
                    }),
                    x: frame.cx,
                    y: frame.cy,
                    value: raw,
                }),
            );
            order.push([{ seriesId: entry.id, index: 0 }]);
        });
    }

    function polarBars(
        input: LayoutInput,
        series: readonly SeriesDescriptor[],
        frame: LayoutFrame,
        marks: Mark[],
        guides: Guide[],
        order: PointRef[][],
    ) {
        let count = 0;
        const totals: number[] = [];
        for (const entry of series) {
            const values = valuesOf(input.data, entry.id);
            count = Math.max(count, values.length);
            values.forEach((value, index) => {
                totals[index] =
                    (totals[index] ?? 0) +
                    (Number.isFinite(value) ? Math.max(value, 0) : 0);
            });
        }
        if (count === 0) return;
        const { max, ticks } = radiusTicks(Math.max(0, ...totals));
        const start = options.startAngle ?? 0;
        const end = options.endAngle ?? TAU;
        const polar = createPolar({
            cx: frame.cx,
            cy: frame.cy,
            angle: { domain: [0, count], range: [start, end] },
            radius: {
                domain: [0, max],
                range: [frame.innerRadius, frame.radius],
                kind: options.radiusScale ?? "linear",
            },
        });
        ticks.forEach((tick, index) => {
            guides.push(
                ringGuide(
                    "ring",
                    index,
                    frame.cx,
                    frame.cy,
                    polar.radiusOf(tick),
                    tick,
                ),
            );
        });
        for (let i = 0; i < count; i++) {
            const angle = polar.angleOf(i);
            const x = frame.cx + frame.radius * Math.sin(angle);
            const y = frame.cy - frame.radius * Math.cos(angle);
            guides.push(
                Object.freeze({
                    kind: "spoke",
                    index: i,
                    shape: Object.freeze({
                        type: "polyline" as const,
                        points: Float64Array.of(frame.cx, frame.cy, x, y),
                        width: 1,
                    }),
                    x:
                        frame.cx +
                        (frame.radius + 4) * Math.sin(polar.angleOf(i + 0.5)),
                    y:
                        frame.cy -
                        (frame.radius + 4) * Math.cos(polar.angleOf(i + 0.5)),
                    value: i,
                }),
            );
        }
        const stacked: number[] = [];
        series.forEach((entry) => {
            const values = valuesOf(input.data, entry.id);
            const points: PointRef[] = [];
            values.forEach((raw, index) => {
                if (!Number.isFinite(raw) || raw <= 0) return;
                const base = stacked[index] ?? 0;
                stacked[index] = base + raw;
                const a0 = polar.angleOf(index);
                const a1 = polar.angleOf(index + 1);
                const gap = Math.min(pad, (a1 - a0) / 2);
                marks.push(
                    arcMark(
                        entry.id,
                        index,
                        frame.cx,
                        frame.cy,
                        polar.radiusOf(base),
                        polar.radiusOf(base + raw),
                        a0 + gap / 2,
                        a1 - gap / 2,
                        raw,
                    ),
                );
                points.push({ seriesId: entry.id, index });
            });
            order.push(points);
        });
    }

    const layout: ChartLayout = {
        family: "polar",
        commands: [sliceExplode],
        view(input: LayoutInput): LayoutView {
            const visible = input.state.series.filter((entry) => !entry.hidden);
            const kindOf = (kind: string) =>
                visible.filter((entry) => entry.kind === kind);
            const frame = polarFrame(input, margin, options.innerRadius ?? 0);
            const marks: Mark[] = [];
            const guides: Guide[] = [];
            const order: PointRef[][] = [];
            pies(input, kindOf("pie"), frame, marks, order);
            radars(input, kindOf("radar"), frame, marks, guides, order);
            gauges(input, kindOf("gauge"), frame, marks, guides, order);
            polarBars(input, kindOf("polar-bar"), frame, marks, guides, order);
            groups = order;
            return createLayoutView({ marks, guides, frame });
        },
        keymap: (direction): readonly KeymapEntry[] =>
            keymapOf(
                direction,
                [],
                ["zoom-in", "zoom-out", "pan-forward", "pan-back"],
            ),
        key: (context) =>
            navigateGroups(groups, context.action, context.focused),
    };
    return Object.freeze(layout);
}
