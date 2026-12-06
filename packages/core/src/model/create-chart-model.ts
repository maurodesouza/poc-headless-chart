// The chart model: the Fragiola model API (guidelines, architecture/model-api.md) over the
// chart's interaction state. Written fresh, after Dockable's shape (fragiola/dockable,
// packages/core/src/commands/ and state/queries.ts): one immutable state, every change a command
// through a bus with middleware and events, every read a key on `get` / `is`. Series values are
// not here: they live in the data store (AGENTS.md rule 5).
import { COMMANDS } from "../commands/catalogue.ts";
import type {
    CommandEnvelope,
    CommandName,
    CommandResult,
    PayloadOf,
    ResultOf,
} from "../commands/command-types.ts";
import {
    type Applied,
    type CommandDefinition,
    type Failure,
    fail,
    type ReduceContext,
} from "../commands/define-command.ts";
import type { Range } from "../scale/range.ts";
import { validateSchema } from "../schema/validate-schema.ts";
import type {
    ChartGetKey,
    ChartGetMap,
    ChartIsKey,
    ChartIsMap,
    CommandInfo,
} from "./chart-queries.ts";
import type {
    ChartDocument,
    ChartState,
    PinnedNode,
    PointRef,
    SeriesDescriptor,
} from "./chart-types.ts";
import { loadDocument } from "./load-document.ts";

export interface RunOptions {
    /** a step of a continuous gesture (a wheel zoom, a drag): listeners may skip it */
    readonly transient?: boolean;
    /** free-form data for middleware and listeners */
    readonly meta?: Readonly<Record<string, unknown>>;
}

/** What a middleware sees, and may change (`payload`, re-validated after the chain). */
export interface CommandContext {
    readonly command: string;
    payload: unknown;
    /** the state the command applies to (inside a batch: the batch's working state) */
    readonly state: ChartState;
    readonly get: ChartModel["get"];
    readonly meta: Readonly<Record<string, unknown>>;
    readonly transient: boolean;
    /** `can` / `check`: no side effects */
    readonly dryRun: boolean;
}

export type Middleware = (
    context: CommandContext,
    next: () => CommandResult,
) => CommandResult;

/** One commit, as listeners get it. */
export interface CommandEvent {
    readonly command: string;
    readonly payload: unknown;
    readonly result: CommandResult;
    readonly before: ChartState;
    readonly after: ChartState;
    readonly transient: boolean;
    readonly meta: Readonly<Record<string, unknown>>;
    /** a batch's commands, in order */
    readonly commands?: readonly {
        readonly command: string;
        readonly payload: unknown;
        readonly result: unknown;
    }[];
}

export interface ChartModelOptions {
    /** ids for axes and series the document leaves without one */
    readonly createId?: (kind: "axis" | "series") => string;
    /** the clock (no rule reads it yet; injectable as every Fragiola model's) */
    readonly now?: () => number;
    /**
     * An axis' full domain when its descriptor has no `extent`: the data's extent
     * (`dataExtentOf(data)`). Without it, such an axis has no bounds.
     */
    readonly extentOf?: (
        axisId: string,
        state: ChartState,
    ) => Range | undefined;
    /**
     * The commands a family adds (its entry exports them: `POLAR_COMMANDS`, ...). A command no
     * installed family adds answers `unknown_command`.
     */
    readonly commands?: readonly CommandDefinition[];
}

export interface ChartModel {
    run<C extends CommandName>(
        command: C,
        payload: PayloadOf<C>,
        options?: RunOptions,
    ): CommandResult<ResultOf<C>>;
    can<C extends CommandName>(command: C, payload: PayloadOf<C>): boolean;
    check<C extends CommandName>(
        command: C,
        payload: PayloadOf<C>,
    ): CommandResult<ResultOf<C>>;
    get<K extends ChartGetKey>(
        ...args: ChartGetMap[K]["payload"] extends undefined
            ? [key: K, payload?: undefined]
            : [key: K, payload: ChartGetMap[K]["payload"]]
    ): ChartGetMap[K]["value"];
    is<K extends ChartIsKey>(
        ...args: undefined extends ChartIsMap[K]
            ? [key: K, payload?: ChartIsMap[K]]
            : [key: K, payload: ChartIsMap[K]]
    ): boolean;
    /** runs untrusted JSON (`{ command, payload }`): the envelope and the payload are validated */
    dispatch(envelope: unknown, options?: RunOptions): CommandResult;
    use(middleware: Middleware): () => void;
    subscribe(listener: (event: CommandEvent) => void): () => void;
}

const envelopeSchema = {
    type: "object",
    properties: {
        command: { type: "string", minLength: 1 },
        payload: {},
        transient: { type: "boolean" },
    },
    required: ["command"],
    additionalProperties: false,
} as const;

const EMPTY_POINTS: readonly PointRef[] = Object.freeze([]);
const EMPTY_PINNED: readonly PinnedNode[] = Object.freeze([]);

/** The state as a document: a copy, without the empty axis ids of a layout's series. */
function documentOf(state: ChartState): ChartDocument {
    const copy = structuredClone(state) as unknown as {
        series: Record<string, unknown>[];
    };
    for (const entry of copy.series) {
        if (entry.xAxisId === "") delete entry.xAxisId;
        if (entry.yAxisId === "") delete entry.yAxisId;
    }
    return copy as unknown as ChartDocument;
}

/** A counter-based id source: `axis-1`, `series-1`, ... */
function counterIds(): (kind: "axis" | "series") => string {
    const counts = { axis: 0, series: 0 };
    return (kind) => `${kind}-${++counts[kind]}`;
}

/** Creates a chart model from a document (`version: 1`); throws `ChartValidationError` if invalid. */
export function createChartModel(
    json: unknown,
    options: ChartModelOptions = {},
): ChartModel {
    let state = loadDocument(json, options.createId ?? counterIds());
    const commands: ReadonlyMap<string, CommandDefinition> = options.commands
        ?.length
        ? new Map([
              ...COMMANDS,
              ...options.commands.map(
                  (definition) => [definition.name, definition] as const,
              ),
          ])
        : COMMANDS;
    const middlewares: Middleware[] = [];
    const listeners = new Set<(event: CommandEvent) => void>();
    const extentOf = (axisId: string, current: ChartState): Range | undefined =>
        current.axes.find((axis) => axis.id === axisId)?.extent ??
        options.extentOf?.(axisId, current);

    let commandList: readonly CommandInfo[] | undefined;
    const visibleCache = new WeakMap<
        readonly SeriesDescriptor[],
        readonly SeriesDescriptor[]
    >();

    function read(current: ChartState, key: string, payload: unknown): unknown {
        const input = (payload ?? {}) as Record<string, unknown>;
        switch (key) {
            case "chart-json":
                return documentOf(current);
            case "chart-state":
                return current;
            case "commands":
                commandList ??= Object.freeze(
                    [...commands.values()].map((definition) =>
                        Object.freeze({
                            name: definition.name,
                            description: definition.description,
                            payloadSchema: definition.payloadSchema,
                            resultSchema: definition.resultSchema,
                        }),
                    ),
                );
                return commandList;
            case "series-by":
                return current.series.find((entry) => entry.id === input.id);
            case "axis-by":
                return current.axes.find((entry) => entry.id === input.id);
            case "visible-series": {
                let visible = visibleCache.get(current.series);
                if (!visible) {
                    visible = Object.freeze(
                        current.series.filter((entry) => !entry.hidden),
                    );
                    visibleCache.set(current.series, visible);
                }
                return visible;
            }
            case "viewport":
                return current.viewport;
            case "brush":
                return current.brush;
            case "selection":
                return current.selection;
            case "focused-point":
                return current.focusedPoint;
            case "exploded":
                return current.exploded ?? EMPTY_POINTS;
            case "drill":
                return current.drill ?? null;
            case "pinned":
                return current.pinned ?? EMPTY_PINNED;
            case "camera":
                return current.camera ?? null;
            default:
                return undefined;
        }
    }

    function ask(current: ChartState, key: string, payload: unknown): boolean {
        const input = (payload ?? {}) as Record<string, unknown>;
        switch (key) {
            case "series-hidden":
                return current.series.some(
                    (entry) => entry.id === input.seriesId && entry.hidden,
                );
            case "point-selected":
                return current.selection.some(
                    (point) =>
                        point.seriesId === input.seriesId &&
                        point.index === input.index,
                );
            case "slice-exploded":
                return (current.exploded ?? EMPTY_POINTS).some(
                    (point) =>
                        point.seriesId === input.seriesId &&
                        point.index === input.index,
                );
            case "node-pinned":
                return (current.pinned ?? EMPTY_PINNED).some(
                    (point) =>
                        point.seriesId === input.seriesId &&
                        point.index === input.index,
                );
            case "viewport-zoomed":
                return input.axisId === undefined
                    ? Object.keys(current.viewport).length > 0
                    : (input.axisId as string) in current.viewport;
            default:
                return false;
        }
    }

    const getOn = (current: ChartState) =>
        ((key: string, payload?: unknown) =>
            read(current, key, payload)) as ChartModel["get"];

    /** Runs a command through the middleware chain on `base`; nothing is committed here. */
    function execute(
        command: string,
        payload: unknown,
        base: ChartState,
        runOptions: RunOptions,
        dryRun: boolean,
        batchLog:
            | { command: string; payload: unknown; result: unknown }[]
            | undefined,
    ): Applied<unknown> | Failure {
        const definition = commands.get(command);
        if (!definition) {
            return fail("unknown_command", `No command "${command}"`);
        }
        let outcome: Applied<unknown> | Failure | undefined;
        const context: CommandContext = {
            command,
            payload,
            state: base,
            get: getOn(base),
            meta: runOptions.meta ?? {},
            transient: runOptions.transient ?? false,
            dryRun,
        };
        const reduceContext: ReduceContext = {
            extentOf,
            runInBatch: (inner, innerPayload, innerPath, working) => {
                const result = execute(
                    inner,
                    innerPayload,
                    working,
                    runOptions,
                    dryRun,
                    undefined,
                );
                if (!result.ok) {
                    // the failure's path, from the batch's payload
                    return {
                        ok: false,
                        error: {
                            ...result.error,
                            path: `${innerPath}${result.error.path ?? ""}`,
                        },
                    };
                }
                batchLog?.push({
                    command: inner,
                    payload: innerPayload,
                    result: result.value,
                });
                return result;
            },
        };
        const core = (): CommandResult => {
            const issues = validateSchema(
                definition.payloadSchema,
                context.payload,
            );
            if (issues.length > 0) {
                const [first] = issues;
                outcome = fail(
                    "invalid_payload",
                    `${first?.path} ${first?.message}`,
                    first?.path === "/" ? undefined : first?.path,
                    issues,
                );
                return outcome;
            }
            outcome = definition.reduce(
                base,
                context.payload as never,
                reduceContext,
            );
            return outcome.ok ? { ok: true, value: outcome.value } : outcome;
        };
        const chain = (index: number): CommandResult => {
            const middleware = middlewares[index];
            if (!middleware) {
                return core();
            }
            return middleware(context, () => chain(index + 1));
        };
        let result: CommandResult;
        try {
            result = chain(0);
        } catch (error) {
            return fail(
                "middleware_error",
                error instanceof Error ? error.message : String(error),
            );
        }
        if (!result.ok) {
            return result;
        }
        if (!outcome?.ok) {
            // a middleware answered without calling next
            return fail(
                "middleware_error",
                `A middleware answered "${command}" without running it`,
            );
        }
        return outcome;
    }

    function commit(
        command: string,
        payload: unknown,
        runOptions: RunOptions,
    ): CommandResult {
        const before = state;
        const batchLog: {
            command: string;
            payload: unknown;
            result: unknown;
        }[] = [];
        const outcome = execute(
            command,
            payload,
            before,
            runOptions,
            false,
            batchLog,
        );
        if (!outcome.ok) {
            return outcome;
        }
        const result: CommandResult = { ok: true, value: outcome.value };
        state = outcome.state;
        const event: CommandEvent = {
            command,
            payload,
            result,
            before,
            after: state,
            transient: runOptions.transient ?? false,
            meta: runOptions.meta ?? {},
            ...(command === "batch" ? { commands: batchLog } : {}),
        };
        for (const listener of [...listeners]) {
            listener(event);
        }
        return result;
    }

    const model: ChartModel = {
        run: ((
            command: string,
            payload: unknown,
            runOptions: RunOptions = {},
        ) => commit(command, payload, runOptions)) as ChartModel["run"],
        check: ((command: string, payload: unknown) => {
            const outcome = execute(
                command,
                payload,
                state,
                {},
                true,
                undefined,
            );
            return outcome.ok ? { ok: true, value: outcome.value } : outcome;
        }) as ChartModel["check"],
        can: ((command: string, payload: unknown) =>
            execute(command, payload, state, {}, true, undefined)
                .ok) as ChartModel["can"],
        get: ((key: string, payload?: unknown) =>
            read(state, key, payload)) as ChartModel["get"],
        is: ((key: string, payload?: unknown) =>
            ask(state, key, payload)) as ChartModel["is"],
        dispatch: (envelope, runOptions = {}) => {
            const issues = validateSchema(envelopeSchema, envelope);
            if (issues.length > 0) {
                const [first] = issues;
                return fail(
                    "invalid_payload",
                    `envelope ${first?.path} ${first?.message}`,
                    first?.path,
                    issues,
                );
            }
            const { command, payload, transient } =
                envelope as CommandEnvelope & {
                    transient?: boolean;
                };
            return commit(command, payload ?? {}, {
                ...runOptions,
                ...(transient !== undefined ? { transient } : {}),
            });
        },
        use: (middleware) => {
            middlewares.push(middleware);
            return () => {
                const index = middlewares.indexOf(middleware);
                if (index >= 0) middlewares.splice(index, 1);
            };
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
    return model;
}

/** A middleware's refusal: return it instead of calling `next`. */
export function veto(message: string): CommandResult<never> {
    return { ok: false, error: { code: "vetoed", message } };
}
