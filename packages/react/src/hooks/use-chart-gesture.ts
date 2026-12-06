import { useEngineValue } from "./internal.ts";

/** The gesture under way, from the engine's view state. */
export interface ChartGesture {
    readonly panning: boolean;
    readonly brushing: boolean;
    readonly zooming: boolean;
    /** a layout's own drag (a map's pan, a globe's turn): `engine.is("pressing")` */
    readonly pressing: boolean;
}

const IDLE: ChartGesture = Object.freeze({
    panning: false,
    brushing: false,
    zooming: false,
    pressing: false,
});

/** The gesture under way; re-renders only when it starts or ends. */
export function useChartGesture(): ChartGesture {
    const panning = useEngineValue(["gesture", "view"], (engine) =>
        engine.is("panning"),
    );
    const brushing = useEngineValue(["gesture", "view"], (engine) =>
        engine.is("brushing"),
    );
    const zooming = useEngineValue(["gesture", "view"], (engine) =>
        engine.is("zooming"),
    );
    const pressing = useEngineValue(["gesture", "view"], (engine) =>
        engine.is("pressing"),
    );
    if (!panning && !brushing && !zooming && !pressing) return IDLE;
    return { panning, brushing, zooming, pressing };
}
