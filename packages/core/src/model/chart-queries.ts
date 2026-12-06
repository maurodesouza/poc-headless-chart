import type { CommandName } from "../commands/command-types.ts";
import type { JsonSchema } from "../schema/json-schema.ts";
import type {
    AxisDescriptor,
    Brush,
    Camera,
    ChartDocument,
    ChartState,
    PinnedNode,
    PointRef,
    SeriesDescriptor,
    Viewport,
} from "./chart-types.ts";

/** A command as `get("commands")` lists it: a tool definition. */
export interface CommandInfo {
    readonly name: CommandName;
    readonly description: string;
    readonly payloadSchema: JsonSchema;
    readonly resultSchema: JsonSchema;
}

/** Every `get` key: its payload and its value. */
export interface ChartGetMap {
    "chart-json": { payload: undefined; value: ChartDocument };
    /** the committed state itself: frozen, the same object while nothing changes */
    "chart-state": { payload: undefined; value: ChartState };
    commands: { payload: undefined; value: readonly CommandInfo[] };
    "series-by": {
        payload: { readonly id: string };
        value: SeriesDescriptor | undefined;
    };
    "axis-by": {
        payload: { readonly id: string };
        value: AxisDescriptor | undefined;
    };
    "visible-series": {
        payload: undefined;
        value: readonly SeriesDescriptor[];
    };
    viewport: { payload: undefined; value: Viewport };
    brush: { payload: undefined; value: Brush | null };
    selection: { payload: undefined; value: readonly PointRef[] };
    "focused-point": { payload: undefined; value: PointRef | null };
    /** polar: the exploded slices */
    exploded: { payload: undefined; value: readonly PointRef[] };
    /** hierarchy: the node shown as the root, or null for the whole tree */
    drill: { payload: undefined; value: PointRef | null };
    /** network: the pinned nodes */
    pinned: { payload: undefined; value: readonly PinnedNode[] };
    /** 3D: the camera, or null for the layout's default */
    camera: { payload: undefined; value: Camera | null };
}

/** Every `is` key and its payload. */
export interface ChartIsMap {
    "series-hidden": { readonly seriesId: string };
    "point-selected": PointRef;
    "slice-exploded": PointRef;
    "node-pinned": PointRef;
    /** one axis, or any axis when none is given */
    "viewport-zoomed": { readonly axisId?: string } | undefined;
}

export type ChartGetKey = keyof ChartGetMap;
export type ChartIsKey = keyof ChartIsMap;
