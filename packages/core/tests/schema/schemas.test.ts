// The command schemas are the types the code uses: `FromSchema` reads a schema's type, and the
// typecheck (pnpm typecheck runs on the tests) fails when one drifts from its TypeScript type.
import { describe, expect, expectTypeOf, it } from "vitest";
import type {
    PayloadOf,
    ResultOf,
    SelectionPayload,
    SelectionResult,
    ViewportResult,
    ViewportZoomPayload,
} from "../../src/commands/command-types.ts";
import {
    type selectionAdd,
    type selectionClear,
    selectionSet,
} from "../../src/commands/selection.ts";
import {
    type viewportPan,
    type viewportReset,
    viewportZoom,
} from "../../src/commands/viewport.ts";
import type { Brush, PointRef, Viewport } from "../../src/model/chart-types.ts";
import type {
    brushSchema,
    pointRefSchema,
    viewportSchema,
} from "../../src/schema/chart-schema.ts";
import type { FromSchema } from "../../src/schema/from-schema.ts";

describe("the schemas equal their TypeScript types", () => {
    it("viewport commands", () => {
        expectTypeOf<
            FromSchema<typeof viewportZoom.payloadSchema>
        >().toEqualTypeOf<ViewportZoomPayload>();
        expectTypeOf<
            FromSchema<typeof viewportZoom.resultSchema>
        >().toEqualTypeOf<ViewportResult>();
        expectTypeOf<
            FromSchema<typeof viewportPan.payloadSchema>
        >().toEqualTypeOf<PayloadOf<"viewport.pan">>();
        expectTypeOf<
            FromSchema<typeof viewportPan.resultSchema>
        >().toEqualTypeOf<ViewportResult>();
        expectTypeOf<
            FromSchema<typeof viewportReset.payloadSchema>
        >().toEqualTypeOf<PayloadOf<"viewport.reset">>();
        expectTypeOf<
            FromSchema<typeof viewportReset.resultSchema>
        >().toEqualTypeOf<ResultOf<"viewport.reset">>();
        expect(viewportZoom.name).toBe("viewport.zoom");
    });

    it("selection commands", () => {
        expectTypeOf<
            FromSchema<typeof selectionSet.payloadSchema>
        >().toEqualTypeOf<SelectionPayload>();
        expectTypeOf<
            FromSchema<typeof selectionSet.resultSchema>
        >().toEqualTypeOf<SelectionResult>();
        expectTypeOf<
            FromSchema<typeof selectionAdd.payloadSchema>
        >().toEqualTypeOf<SelectionPayload>();
        expectTypeOf<
            FromSchema<typeof selectionClear.resultSchema>
        >().toEqualTypeOf<SelectionResult>();
        expect(selectionSet.name).toBe("selection.set");
    });

    it("the document's pieces", () => {
        expectTypeOf<
            FromSchema<typeof pointRefSchema>
        >().toEqualTypeOf<PointRef>();
        expectTypeOf<FromSchema<typeof brushSchema>>().toEqualTypeOf<Brush>();
        expectTypeOf<
            FromSchema<typeof viewportSchema>
        >().toEqualTypeOf<Viewport>();
    });
});
