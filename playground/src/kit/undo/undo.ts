// Undo and redo of a chart's viewport, brush, selection and camera, as app code (copy it and change it
// freely): the packages ship no undo, because what counts as a step is the app's policy.
//
// It listens to the model's commits: a whole gesture (its transient steps, then its last commit)
// is one step, and a commit that moves none of the three (a hover, a focus, a hidden series) is
// none. Each step keeps the state it goes back to; undo and redo restore it with one `batch`
// through `dispatch`, tagged so it is not recorded again.
import type { ChartModel, ChartState } from "@poc/chart-react";
import { type Interaction, interaction } from "../interaction/interaction.ts";

/** The meta of the commands undo and redo run. */
const UNDO_META = { source: "undo" } as const;

export interface UndoSnapshot {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly steps: number;
}

export interface Undo {
    undo(): boolean;
    redo(): boolean;
    /** the same object until something changes (for `useSyncExternalStore`) */
    getSnapshot(): UndoSnapshot;
    subscribe(listener: () => void): () => void;
    destroy(): void;
}

const moved = (a: ChartState, b: ChartState) =>
    a.viewport !== b.viewport ||
    a.brush !== b.brush ||
    a.selection !== b.selection ||
    a.camera !== b.camera;

export function createUndo(model: ChartModel, limit = 100): Undo {
    const past: Interaction[] = [];
    const future: Interaction[] = [];
    const listeners = new Set<() => void>();
    /** the state before the gesture under way */
    let gestureStart: ChartState | null = null;
    let snapshot: UndoSnapshot = { canUndo: false, canRedo: false, steps: 0 };

    const changed = () => {
        snapshot = {
            canUndo: past.length > 0,
            canRedo: future.length > 0,
            steps: past.length,
        };
        for (const listener of listeners) listener();
    };

    const stop = model.subscribe((event) => {
        if (event.meta.source === UNDO_META.source) return;
        if (event.transient) {
            gestureStart ??= event.before;
            return;
        }
        const before = gestureStart ?? event.before;
        gestureStart = null;
        if (!moved(before, event.after)) return;
        past.push(interaction.of(before));
        if (past.length > limit) past.shift();
        future.length = 0;
        changed();
    });

    /** Moves the model to `target`, keeping where it was on `other`. */
    const travel = (from: Interaction[], to: Interaction[]) => {
        const target = from.pop();
        if (!target) return false;
        const state = model.get("chart-state");
        to.push(interaction.of(state));
        const envelope = interaction.batchTo(state, target);
        if (envelope) model.dispatch(envelope, { meta: UNDO_META });
        changed();
        return true;
    };

    return {
        undo: () => travel(past, future),
        redo: () => travel(future, past),
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        destroy() {
            stop();
            listeners.clear();
        },
    };
}
