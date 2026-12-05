// What a measured page exposes to the harness (playground/src/kit/probe.ts, baseline/src/kit/probe.ts).

/** One chart frame: the core's view time and the whole render up to commit. */
export interface FrameSample {
    readonly coreMs: number;
    readonly totalMs: number;
}

declare global {
    interface Window {
        __pocFirstRender?: number;
        __pocFrames?: FrameSample[];
    }
}
