// Q5: the chart driven by untrusted JSON, as an assistant's tool calls would send it. The tools
// are the model's own catalogue (`get("commands")`: names, descriptions, JSON Schemas); every
// envelope goes through `dispatch`, and a refusal comes back as data (code, path), never a
// throw. A middleware, the permission boundary, vetoes hiding the last visible series.
import {
    type ChartModel,
    type CommandResult,
    createChartModel,
    dataExtentOf,
    type Middleware,
} from "@poc/chart-react";
import { useEffect, useState } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { DaysChart } from "../../kit/days-chart.tsx";

const ASSISTANT_META = { source: "assistant" } as const;

/** Never leave the chart with nothing drawn: the app's rule, not the library's. */
const keepOneVisible: Middleware = (context, next) => {
    const hides =
        context.command === "series.hide" ||
        (context.command === "series.toggle" &&
            !context.get("series-by", {
                id: (context.payload as { seriesId: string }).seriesId,
            })?.hidden);
    if (!hides) return next();
    const { seriesId } = context.payload as { seriesId: string };
    const visible = context.get("visible-series");
    if (visible.length === 1 && visible[0]?.id === seriesId) {
        return {
            ok: false,
            error: {
                code: "vetoed",
                message: "The last visible series cannot be hidden",
                path: "/seriesId",
            },
        };
    }
    return next();
};

/** The index of a series' largest value: what an assistant reads before "select the maximum". */
function maximumOf(data: ReturnType<typeof dataset.days>, seriesId: string) {
    const stored = data.get(seriesId);
    let best = 0;
    if (!stored) return best;
    for (let i = 1; i < stored.length; i++) {
        if ((stored.y[i] as number) > (stored.y[best] as number)) best = i;
    }
    return best;
}

interface Preset {
    readonly label: string;
    readonly text: (data: ReturnType<typeof dataset.days>) => string;
}

const PRESETS: readonly Preset[] = [
    {
        label: "Zoom to Q3",
        text: () =>
            JSON.stringify({
                command: "viewport.zoom",
                payload: {
                    axisId: "time",
                    domain: [Date.UTC(2025, 6, 1), Date.UTC(2025, 9, 1)],
                },
            }),
    },
    {
        label: "Hide Porto",
        text: () =>
            JSON.stringify({
                command: "series.hide",
                payload: { seriesId: "day-2" },
            }),
    },
    {
        label: "Hide Lisbon",
        text: () =>
            JSON.stringify({
                command: "series.hide",
                payload: { seriesId: "day-1" },
            }),
    },
    {
        label: "Select the maximum",
        text: (data) =>
            JSON.stringify({
                command: "selection.set",
                payload: {
                    points: [
                        { seriesId: "day-1", index: maximumOf(data, "day-1") },
                    ],
                },
            }),
    },
    {
        label: "Malformed: a domain as text",
        text: () =>
            JSON.stringify({
                command: "viewport.zoom",
                payload: { axisId: "time", domain: "Q3" },
            }),
    },
    {
        label: "Unknown command",
        text: () => JSON.stringify({ command: "chart.delete", payload: {} }),
    },
    { label: "Not JSON", text: () => "zoom to Q3 please" },
];

interface LogEntry {
    readonly id: number;
    readonly input: string;
    readonly result:
        | CommandResult
        | {
              ok: false;
              error: { code: "invalid_json"; message: string; path?: string };
          };
}

/** Runs one tool call: parse, then `dispatch`. A parse error is the app's; the rest, the model's. */
function runToolCall(model: ChartModel, input: string): LogEntry["result"] {
    let envelope: unknown;
    try {
        envelope = JSON.parse(input);
    } catch {
        return {
            ok: false,
            error: { code: "invalid_json", message: "The input is not JSON" },
        };
    }
    return model.dispatch(envelope, { meta: ASSISTANT_META });
}

export default function AiDriven() {
    const [data] = useState(() => dataset.days());
    const [model] = useState(() =>
        createChartModel(dataset.daysDocument, {
            extentOf: dataExtentOf(data),
        }),
    );
    useEffect(() => model.use(keepOneVisible), [model]);
    const [input, setInput] = useState(PRESETS[0]?.text(data) ?? "");
    const [log, setLog] = useState<readonly LogEntry[]>([]);
    const tools = model.get("commands");

    const send = (text: string) => {
        const result = runToolCall(model, text);
        setLog((entries) => [
            { id: (entries[0]?.id ?? 0) + 1, input: text, result },
            ...entries,
        ]);
    };

    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
                An assistant's tool calls, as untrusted JSON envelopes. Pick one
                or write your own; the chart runs it through{" "}
                <code>dispatch</code>.
            </p>
            <DaysChart
                model={model}
                data={data}
                label="Daily values, driven by tool calls"
            />
            <div className="grid gap-3 md:grid-cols-2">
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1">
                        {PRESETS.map((preset) => (
                            <button
                                key={preset.label}
                                type="button"
                                onClick={() => setInput(preset.text(data))}
                                className="rounded border border-line px-2 py-0.5 text-xs hover:bg-soft"
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>
                    <label className="flex flex-col gap-1 text-sm">
                        Tool call
                        <textarea
                            data-testid="envelope"
                            value={input}
                            onChange={(event) => setInput(event.target.value)}
                            rows={4}
                            className="rounded border border-line bg-base p-2 font-mono text-xs"
                        />
                    </label>
                    <button
                        type="button"
                        data-testid="send"
                        onClick={() => send(input)}
                        className="self-start rounded border border-line px-3 py-1 text-sm hover:bg-soft"
                    >
                        Run
                    </button>
                    <details className="text-sm">
                        <summary className="cursor-pointer text-muted">
                            {tools.length} tools, from the model's catalogue
                        </summary>
                        <ul className="mt-1 flex flex-col gap-1 text-xs">
                            {tools.map((tool) => (
                                <li key={tool.name}>
                                    <code>{tool.name}</code>: {tool.description}
                                </li>
                            ))}
                        </ul>
                    </details>
                </div>
                <ol data-testid="log" className="flex flex-col gap-1 text-xs">
                    {log.map((entry) => (
                        <li
                            key={entry.id}
                            data-ok={entry.result.ok}
                            className="rounded border border-line p-1.5"
                        >
                            <code className="block truncate text-muted">
                                {entry.input}
                            </code>
                            {entry.result.ok ? (
                                <span>applied</span>
                            ) : (
                                <span
                                    data-testid="refusal"
                                    className="font-medium"
                                >
                                    {entry.result.error.code}
                                    {entry.result.error.path
                                        ? ` at ${entry.result.error.path}`
                                        : ""}
                                    : {entry.result.error.message}
                                </span>
                            )}
                        </li>
                    ))}
                </ol>
            </div>
        </div>
    );
}
