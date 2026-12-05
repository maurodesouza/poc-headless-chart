import type { ChartState } from "../model/chart-types.ts";
import { applied, defineCommand, fail } from "./define-command.ts";

export const batch = defineCommand({
    name: "batch",
    description:
        "Run several commands as one atomic step: all apply or none does, and listeners get one event. A batch cannot hold a batch.",
    payloadSchema: {
        type: "object",
        properties: {
            commands: {
                type: "array",
                items: {
                    type: "object",
                    properties: {
                        command: { type: "string", minLength: 1 },
                        payload: {},
                    },
                    required: ["command"],
                    additionalProperties: false,
                },
            },
        },
        required: ["commands"],
        additionalProperties: false,
    },
    resultSchema: {
        type: "object",
        properties: { results: { type: "array", items: {} } },
        required: ["results"],
        additionalProperties: false,
    },
    reduce: (state, payload, context) => {
        let working: ChartState = state;
        const results: unknown[] = [];
        for (let i = 0; i < payload.commands.length; i++) {
            const entry = payload.commands[
                i
            ] as (typeof payload.commands)[number];
            if (entry.command === "batch") {
                return fail(
                    "refused",
                    "A batch cannot hold a batch",
                    `/commands/${i}/command`,
                );
            }
            const outcome = context.runInBatch(
                entry.command,
                entry.payload ?? {},
                `/commands/${i}`,
                working,
            );
            if (!outcome.ok) {
                return outcome;
            }
            working = outcome.state;
            results.push(outcome.value);
        }
        return applied({ results }, working);
    },
});
