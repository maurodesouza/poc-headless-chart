// The interaction state an app saves, shares or rewinds (the viewport, the brush, the selection,
// the hidden series, a 3D scene's or a globe's camera) and the commands that bring a model back
// to it. Used by the undo stack and
// the URL state: both restore through commands, never by writing state.
import type {
    Brush,
    Camera,
    ChartState,
    CommandEnvelope,
    PointRef,
    Viewport,
} from "@poc/chart-react";

/** The part of a chart's state an app restores; an absent field is left as it is. */
export interface Interaction {
    readonly viewport?: Viewport;
    readonly brush?: Brush | null;
    readonly selection?: readonly PointRef[];
    readonly hidden?: readonly string[];
    /** the orbit camera; null: the scene's home view */
    readonly camera?: Camera | null;
}

const sameRange = (
    a: readonly [number, number] | undefined,
    b: readonly [number, number] | undefined,
) => a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];

const samePoints = (a: readonly PointRef[], b: readonly PointRef[]) =>
    a.length === b.length &&
    a.every(
        (point, index) =>
            point.seriesId === b[index]?.seriesId &&
            point.index === b[index]?.index,
    );

/** The commands that take `state` to `target` (none when it is there already). */
function commandsTo(state: ChartState, target: Interaction): CommandEnvelope[] {
    const commands: CommandEnvelope[] = [];
    if (target.viewport) {
        for (const [axisId, domain] of Object.entries(target.viewport)) {
            if (!sameRange(state.viewport[axisId], domain)) {
                commands.push({
                    command: "viewport.zoom",
                    payload: { axisId, domain },
                });
            }
        }
        for (const axisId of Object.keys(state.viewport)) {
            if (!(axisId in target.viewport)) {
                commands.push({
                    command: "viewport.reset",
                    payload: { axisId },
                });
            }
        }
    }
    if (target.brush !== undefined) {
        const now = state.brush;
        if (target.brush === null) {
            if (now) commands.push({ command: "brush.clear", payload: {} });
        } else if (
            now?.axisId !== target.brush.axisId ||
            !sameRange(now.range, target.brush.range)
        ) {
            commands.push({ command: "brush.set", payload: target.brush });
        }
    }
    if (target.hidden) {
        for (const series of state.series) {
            const hide = target.hidden.includes(series.id);
            if (hide !== series.hidden) {
                commands.push({
                    command: hide ? "series.hide" : "series.show",
                    payload: { seriesId: series.id },
                });
            }
        }
    }
    if (target.camera !== undefined) {
        const now = state.camera;
        if (target.camera === null) {
            if (now) commands.push({ command: "camera.reset", payload: {} });
        } else if (
            !now ||
            now.yaw !== target.camera.yaw ||
            now.pitch !== target.camera.pitch ||
            now.distance !== target.camera.distance ||
            now.target.some((value, i) => value !== target.camera?.target[i])
        ) {
            commands.push({ command: "camera.set", payload: target.camera });
        }
    }
    if (target.selection && !samePoints(state.selection, target.selection)) {
        commands.push({
            command: "selection.set",
            payload: { points: target.selection },
        });
    }
    return commands;
}

export const interaction = {
    /** the viewport, brush, selection and camera of a state (what undo rewinds) */
    of: (state: ChartState): Interaction => ({
        viewport: state.viewport,
        brush: state.brush,
        selection: state.selection,
        camera: state.camera ?? null,
    }),
    /** the ids of the hidden series */
    hiddenOf: (state: ChartState): string[] =>
        state.series
            .filter((series) => series.hidden)
            .map((series) => series.id),
    commandsTo,
    /** one `batch` envelope for `commandsTo`, or null when nothing changes */
    batchTo: (
        state: ChartState,
        target: Interaction,
    ): CommandEnvelope | null => {
        const commands = commandsTo(state, target);
        return commands.length > 0
            ? { command: "batch", payload: { commands } }
            : null;
    },
};
