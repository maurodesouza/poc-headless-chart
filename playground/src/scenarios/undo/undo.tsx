// Q5: undo and redo of the viewport, the brush and the selection, from the model's commit stream
// (kit/undo/undo.ts). A whole gesture is one step; Ctrl+Z / Ctrl+Shift+Z or the buttons.
import { createChartModel, dataExtentOf } from "@poc/chart-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { DaysChart } from "../../kit/days-chart.tsx";
import { createUndo } from "../../kit/undo/undo.ts";

export default function UndoScenario() {
    const [data] = useState(() => dataset.days());
    const [model] = useState(() =>
        createChartModel(dataset.daysDocument, {
            extentOf: dataExtentOf(data),
        }),
    );
    const [undo] = useState(() => createUndo(model));
    useEffect(() => () => undo.destroy(), [undo]);
    const snapshot = useSyncExternalStore(undo.subscribe, undo.getSnapshot);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (
                !(event.ctrlKey || event.metaKey) ||
                event.key.toLowerCase() !== "z"
            )
                return;
            event.preventDefault();
            if (event.shiftKey) undo.redo();
            else undo.undo();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [undo]);

    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
                Zoom, pan, brush (Shift+drag) and select, then undo (Ctrl+Z) and
                redo (Ctrl+Shift+Z). A whole gesture is one step.
            </p>
            <div className="flex items-center gap-2 text-sm">
                <button
                    type="button"
                    data-testid="undo"
                    disabled={!snapshot.canUndo}
                    onClick={() => undo.undo()}
                    className="rounded border border-line px-2 py-1 hover:bg-soft disabled:opacity-50"
                >
                    Undo
                </button>
                <button
                    type="button"
                    data-testid="redo"
                    disabled={!snapshot.canRedo}
                    onClick={() => undo.redo()}
                    className="rounded border border-line px-2 py-1 hover:bg-soft disabled:opacity-50"
                >
                    Redo
                </button>
                <span data-testid="steps" className="text-muted">
                    {snapshot.steps} steps
                </span>
            </div>
            <DaysChart
                model={model}
                data={data}
                label="Daily values, undoable"
            />
        </div>
    );
}
