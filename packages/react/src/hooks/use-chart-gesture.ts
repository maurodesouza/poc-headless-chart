import { useEngineValue } from "./internal.ts";

/** The gesture under way, from the engine's view state. */
export interface ChartGesture {
    readonly panning: boolean;
    readonly brushing: boolean;
    readonly zooming: boolean;
}

const IDLE: ChartGesture = Object.freeze({
    panning: false,
    brushing: false,
    zooming: false,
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
    if (!panning && !brushing && !zooming) return IDLE;
    return { panning, brushing, zooming };
}
