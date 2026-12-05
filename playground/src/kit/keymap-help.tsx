// The chart's keys, listed from the engine's own keymap (`engine.get("keymap")`) with the app's
// words for each action: the help can never drift from what the keys do.
import { useChart } from "@poc/chart-react";
import { announce } from "./announce/announce.ts";

export function KeymapHelp() {
    const { engine } = useChart();
    const rows = announce.keyHelp(engine.get("keymap"));
    return (
        <details className="text-sm" data-testid="keymap-help">
            <summary className="cursor-pointer text-muted">
                Keyboard: Tab to the chart, then
            </summary>
            <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                {rows.map((row) => (
                    <div key={row.action} className="contents">
                        <dt className="font-mono text-xs">{row.keys}</dt>
                        <dd className="text-muted">{row.action}</dd>
                    </div>
                ))}
            </dl>
        </details>
    );
}
