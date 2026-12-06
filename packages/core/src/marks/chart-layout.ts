// A layout: how a family places its marks when they do not come from two cartesian axes alone
// (Q8, docs/decisions.md 41). The engine stays one: it measures, takes the pointer and the keys,
// and runs commands; a layout given to it (`createChartEngine({ layout })`) answers what depends
// on the coordinate system or the algorithm (where the marks are, which one is under the pointer,
// where a key moves the focus, what a gesture does). Without one, the engine is the cartesian
// engine of Epics A to C, unchanged.
import type { CommandResult } from "../commands/command-types.ts";
import type { CommandDefinition } from "../commands/define-command.ts";
import type { ViewTransform } from "../coord/view-transform.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import type { AxisView, PlotRect } from "../engine/engine-types.ts";
import type { Direction } from "../geometry/inline-range.ts";
import type { AnnouncedChange } from "../keyboard/announcement.ts";
import type { KeyAction, KeymapEntry } from "../keyboard/keymap.ts";
import type { ChartState, PointRef } from "../model/chart-types.ts";
import type { CommandEvent, RunOptions } from "../model/create-chart-model.ts";
import type { Range } from "../scale/range.ts";
import type { BufferViewOptions } from "./create-buffer-view.ts";
import type { LayoutView } from "./create-layout-view.ts";
import type { Mark } from "./mark.ts";

/** What a layout places its marks from. */
export interface LayoutInput {
    readonly state: ChartState;
    readonly data: ChartData;
    readonly plot: PlotRect;
    readonly direction: Direction;
    /** the cartesian axes as drawn now (empty when the document has none) */
    readonly axisBy: { readonly [axisId: string]: AxisView };
}

/** What a layout's key handler reads, and how it acts. */
export interface LayoutKeyContext {
    readonly action: KeyAction;
    /** the focused point, when it is drawn */
    readonly focused: PointRef | null;
    readonly view: LayoutView;
    readonly input: LayoutInput;
    /** runs a command as the keyboard (its commit carries `KEYBOARD_META`) */
    run(command: string, payload: unknown): CommandResult;
}

/** What a layout's gestures read, and how they act. */
export interface LayoutGestureContext {
    readonly view: LayoutView;
    readonly input: LayoutInput;
    run(command: string, payload: unknown, options?: RunOptions): CommandResult;
}

/** A press a layout took: its steps (transient commands) and its end (one finished command). */
export interface LayoutPress {
    move(x: number, y: number): void;
    end(x: number, y: number): void;
    /** the browser cancelled the press (a touch taken for scrolling): undo the steps, commit nothing; without it, a cancel ends the press */
    cancel?(): void;
}

/**
 * A layout's marks as buffers (Epic G): the buffers in the layout's own space, its frame and
 * guides, and how its marks answer a hit. The engine makes one view of it with one index, and
 * every viewport step a view of the same buffers under the step's transform.
 */
export type BufferLayout = Omit<BufferViewOptions, "transform">;

export interface ChartLayout {
    /** the family, for the app and the reports (`"polar"`, `"hierarchy"`, ...) */
    readonly family: string;
    /** the commands the family adds to the model (the root passes them to `createChartModel`) */
    readonly commands?: readonly CommandDefinition[];
    /**
     * the marks as objects: called again when the state, the data, the plot or the layout's
     * revision change (a layout gives this or `buffers`)
     */
    view?(input: LayoutInput): LayoutView;
    /**
     * The render pipeline (Epic G, #38): the marks as buffers in the layout's own space. Called
     * again only when the data, the series, the axes' descriptors, the plot, the direction, the
     * layout's revision or its `layoutKey` change, never on a viewport step: the viewport is
     * `transform`.
     */
    buffers?(input: LayoutInput): BufferLayout;
    /** what else makes `buffers` run again (a level of detail that crossed a step) */
    layoutKey?(input: LayoutInput): readonly unknown[];
    /** the viewport as a transform from the layout's space to pixels (default: the identity) */
    transform?(input: LayoutInput): ViewTransform;
    /** the family's keymap (default: the cartesian one) */
    keymap?(direction: Direction): readonly KeymapEntry[];
    /**
     * A key's action: the point to focus, `null` when the key was handled and moves no focus, or
     * `undefined` to let the engine do its own (select, clear, and a cartesian zoom or pan).
     */
    key?(context: LayoutKeyContext): PointRef | null | undefined;
    /** the announcement of a commit, or `undefined` for the engine's own */
    announce?(
        event: CommandEvent,
        data: ChartData,
    ): AnnouncedChange | null | undefined;
    /** an axis' full domain when the data's extent is not it (a candle axis: lows to highs) */
    extent?(
        axisId: string,
        state: ChartState,
        data: ChartData,
    ): Range | undefined;
    /** the wheel, once a frame with the delta gathered since (true: taken, no cartesian zoom) */
    wheel?(
        context: LayoutGestureContext,
        x: number,
        y: number,
        delta: number,
    ): boolean;
    /** the wheel gesture ended: commit its last step */
    wheelEnd?(context: LayoutGestureContext): void;
    /** a press the layout takes as a drag (a node, an orbit), or null for the engine's own */
    press?(
        context: LayoutGestureContext,
        x: number,
        y: number,
        hit: Mark | null,
    ): LayoutPress | null;
    /** a double click on a mark (drill into a node): true when taken, else the viewport resets */
    activate?(context: LayoutGestureContext, mark: Mark | null): boolean;
    /** an animated layout (a force simulation): one step on a host frame; true while it moves */
    step?(): boolean;
    /** bumped by the layout when its marks moved by themselves (a simulation step) */
    revision?(): number;
}
