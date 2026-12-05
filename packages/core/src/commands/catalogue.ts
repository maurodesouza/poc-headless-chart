import { batch } from "./batch.ts";
import { brushClear, brushSet } from "./brush.ts";
import type { CommandName } from "./command-types.ts";
import type { CommandDefinition } from "./define-command.ts";
import { pointBlur, pointFocus } from "./point.ts";
import { selectionAdd, selectionClear, selectionSet } from "./selection.ts";
import { seriesHide, seriesShow, seriesToggle } from "./series.ts";
import { viewportPan, viewportReset, viewportZoom } from "./viewport.ts";

/** Every command, by name. */
export const COMMANDS: ReadonlyMap<string, CommandDefinition> = new Map(
    (
        [
            seriesHide,
            seriesShow,
            seriesToggle,
            viewportZoom,
            viewportPan,
            viewportReset,
            brushSet,
            brushClear,
            selectionSet,
            selectionAdd,
            selectionClear,
            pointFocus,
            pointBlur,
            batch,
        ] as unknown as CommandDefinition[]
    ).map((definition) => [definition.name as CommandName, definition]),
);
