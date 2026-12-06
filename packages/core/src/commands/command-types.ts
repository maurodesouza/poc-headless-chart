import type {
    Brush,
    Camera,
    PinnedNode,
    PointRef,
} from "../model/chart-types.ts";
import type { Range } from "../scale/range.ts";
import type { ValidationIssue } from "../schema/json-schema.ts";

/** An empty payload or result object. */
export type Empty = { readonly [key: string]: never };

/** Zoom an axis to a domain, or by a factor around a value (< 1 zooms in). */
export type ViewportZoomPayload =
    | { readonly axisId: string; readonly domain: Range }
    | {
          readonly axisId: string;
          readonly factor: number;
          readonly around: number;
      };

/** An axis' zoomed domain after a viewport command; `null` when it shows its whole extent. */
export interface ViewportResult {
    readonly axisId: string;
    readonly domain: Range | null;
}

export interface SelectionPayload {
    readonly points: readonly PointRef[];
}

export interface SelectionResult {
    readonly points: readonly PointRef[];
}

/** One command of a batch, as JSON. */
export interface CommandEnvelope {
    readonly command: string;
    readonly payload?: unknown;
}

/** Every command: its payload and its result. Keys are `<entity>.<verb>`. */
export interface CommandMap {
    "series.hide": {
        payload: { readonly seriesId: string };
        result: { readonly seriesId: string; readonly hidden: boolean };
    };
    "series.show": {
        payload: { readonly seriesId: string };
        result: { readonly seriesId: string; readonly hidden: boolean };
    };
    "series.toggle": {
        payload: { readonly seriesId: string };
        result: { readonly seriesId: string; readonly hidden: boolean };
    };
    "viewport.zoom": { payload: ViewportZoomPayload; result: ViewportResult };
    "viewport.pan": {
        payload: { readonly axisId: string; readonly by: number };
        result: ViewportResult;
    };
    "viewport.reset": {
        payload: { readonly axisId?: string };
        result: { readonly axisIds: readonly string[] };
    };
    "brush.set": { payload: Brush; result: Brush };
    "brush.clear": { payload: Empty; result: null };
    "selection.set": { payload: SelectionPayload; result: SelectionResult };
    "selection.add": { payload: SelectionPayload; result: SelectionResult };
    "selection.clear": { payload: Empty; result: SelectionResult };
    "point.focus": { payload: PointRef; result: PointRef };
    "point.blur": { payload: Empty; result: null };
    batch: {
        payload: { readonly commands: readonly CommandEnvelope[] };
        result: { readonly results: readonly unknown[] };
    };
    // The families' commands: typed here (types cost nothing), shipped by each family's entry and
    // installed through `createChartModel(document, { commands })` (decision 41).
    /** polar (`@poc/chart/polar`) */
    "slice.explode": {
        payload: PointRef & { readonly exploded?: boolean };
        result: { readonly points: readonly PointRef[] };
    };
    /** hierarchy (`@poc/chart/layout`): the node to show as the root, or null for the whole tree */
    "hierarchy.drill": {
        payload: { readonly point: PointRef | null };
        result: { readonly point: PointRef | null };
    };
    /** network (`@poc/chart/layout`) */
    "node.pin": { payload: PinnedNode; result: PinnedNode };
    "node.unpin": {
        payload: Partial<PointRef>;
        result: { readonly pinned: readonly PinnedNode[] };
    };
    /** 3D (`@poc/chart/webgl`) */
    "camera.set": { payload: Camera; result: Camera };
    "camera.orbit": {
        payload: { readonly yaw?: number; readonly pitch?: number };
        result: Camera;
    };
    "camera.zoom": { payload: { readonly factor: number }; result: Camera };
    "camera.pan": {
        payload: { readonly by: readonly [number, number, number] };
        result: Camera;
    };
    "camera.reset": { payload: Empty; result: Camera | null };
}

export type CommandName = keyof CommandMap;
export type PayloadOf<C extends CommandName> = CommandMap[C]["payload"];
export type ResultOf<C extends CommandName> = CommandMap[C]["result"];

/** Why a command did not apply. */
export type CommandErrorCode =
    | "unknown_command"
    | "invalid_payload"
    | "not_found"
    | "refused"
    | "vetoed"
    | "middleware_error";

export interface CommandError {
    readonly code: CommandErrorCode;
    readonly message: string;
    /** the JSON Pointer of the payload field at fault, when there is one */
    readonly path?: string;
    readonly issues?: readonly ValidationIssue[];
}

/** What every command (and every engine action) returns: never a throw. */
export type CommandResult<R = unknown> =
    | { readonly ok: true; readonly value: R }
    | { readonly ok: false; readonly error: CommandError };
