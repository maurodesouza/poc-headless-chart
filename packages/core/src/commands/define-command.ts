import type { ChartState } from "../model/chart-types.ts";
import type { Range } from "../scale/range.ts";
import type { JsonSchema, ValidationIssue } from "../schema/json-schema.ts";
import type {
    CommandError,
    CommandErrorCode,
    CommandName,
    PayloadOf,
    ResultOf,
} from "./command-types.ts";

/** Why a reducer did not apply. */
export type Failure = { readonly ok: false; readonly error: CommandError };

/** A reducer's success: its result and the next state. */
export interface Applied<R> {
    readonly ok: true;
    readonly value: R;
    readonly state: ChartState;
}

/** What a reducer can use besides the state. */
export interface ReduceContext {
    /** an axis' full domain: its `extent`, else the data's (the model's `extentOf` option) */
    extentOf(axisId: string, state: ChartState): Range | undefined;
    /** runs one command of a batch on the working state, through the middleware chain */
    runInBatch(
        command: string,
        payload: unknown,
        path: string,
        state: ChartState,
    ): Applied<unknown> | Failure;
}

/** A command: its description (written for an assistant choosing a tool), schemas and reducer. */
export interface CommandDefinition<C extends CommandName = CommandName> {
    readonly name: C;
    readonly description: string;
    readonly payloadSchema: JsonSchema;
    readonly resultSchema: JsonSchema;
    // a method, so a family's definition of one command is a `CommandDefinition` of any
    reduce(
        state: ChartState,
        payload: PayloadOf<C>,
        context: ReduceContext,
    ): Applied<ResultOf<C>> | Failure;
}

export function applied<R>(value: R, state: ChartState): Applied<R> {
    return { ok: true, value, state };
}

export function fail(
    code: CommandErrorCode,
    message: string,
    path?: string,
    issues?: readonly ValidationIssue[],
): Failure {
    return {
        ok: false,
        error: {
            code,
            message,
            ...(path !== undefined ? { path } : {}),
            ...(issues !== undefined ? { issues } : {}),
        },
    };
}

/** A new frozen state from the old one and the changed fields. */
export function nextState(
    state: ChartState,
    changes: Partial<ChartState>,
): ChartState {
    return Object.freeze({ ...state, ...changes });
}

/** Declares a command, keeping its schemas' literal types (the type tests read them). */
export function defineCommand<
    C extends CommandName,
    const P extends JsonSchema,
    const R extends JsonSchema,
>(
    definition: CommandDefinition<C> & {
        readonly payloadSchema: P;
        readonly resultSchema: R;
    },
): CommandDefinition<C> & {
    readonly payloadSchema: P;
    readonly resultSchema: R;
} {
    return definition;
}
