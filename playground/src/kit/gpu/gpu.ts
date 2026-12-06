// Which painter a scatter page uses by default (Epic E, #28, decision 66). The library never
// switches painters by itself: the app chooses, from what it knows of its data and the machine.
// WebGL draws a zoom or pan step on the GPU with no work per point, but on a software rasterizer
// (SwiftShader, llvmpipe: a browser with no GPU access) every frame is drawn by the CPU, slower
// than the canvas' density frames. So, from `WEBGL_POINTS`, the page draws with WebGL when the
// browser reports a hardware renderer, and on the canvas (its progressive path) otherwise.

/** From this many points the page prefers WebGL on a hardware GPU (the canvas' progressive default). */
const WEBGL_POINTS = 2_000_000;

/** Software rasterizers, by the names browsers report (as the perf harness' `e2e/src/perf/gpu.ts`). */
const SOFTWARE =
    /swiftshader|llvmpipe|lavapipe|softpipe|\bsoftware\b|microsoft basic render|apple software renderer|subzero/i;

let hardware: boolean | undefined;

/** The WebGL renderer's name, from a throwaway context; "" when unknown. */
function rendererName(): string {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!context) return "";
    const info = context.getExtension("WEBGL_debug_renderer_info");
    const name = info
        ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL))
        : String(context.getParameter(context.RENDERER));
    context.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
}

export const gpu = {
    /** Whether the browser draws WebGL on a hardware GPU (read once per page). */
    isHardware(): boolean {
        if (hardware === undefined) {
            const name = rendererName();
            hardware =
                name !== "" && name !== "WebKit WebGL" && !SOFTWARE.test(name);
        }
        return hardware;
    },
    /** The default painter of a scatter of `points`: WebGL when big and on a GPU, else the canvas. */
    scatterRenderer(points: number): "webgl" | "canvas" {
        return points >= WEBGL_POINTS && gpu.isHardware() ? "webgl" : "canvas";
    },
};
