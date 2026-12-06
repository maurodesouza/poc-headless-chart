// Which GPU a perf run drew on (Epic E, #26). The browser's WebGL renderer string decides it: a
// software rasterizer (SwiftShader, llvmpipe, ...) is never counted as a GPU, so a software run
// can never pass as a GPU number (decision 39 measured every WebGL row in software). Every perf
// JSON carries `renderer` and `gpu`; `pnpm perf:gpu` refuses to measure on software unless told
// to (PERF_GPU_ALLOW_SOFTWARE=1), and then writes its files apart.
import type { Browser } from "@playwright/test";
import { within } from "./deadline.ts";

export interface GpuInfo {
    /** the unmasked WebGL renderer string (or the masked one, or "none" without WebGL) */
    readonly renderer: string;
    readonly vendor: string;
    /** true only for a hardware renderer */
    readonly gpu: boolean;
}

/** Renderer strings of software rasterizers (Chromium, Mesa, ANGLE, Windows, macOS). */
const SOFTWARE = [
    /swiftshader/i,
    /llvmpipe/i,
    /lavapipe/i,
    /softpipe/i,
    /\bsoftware\b/i,
    /microsoft basic render/i,
    /apple software renderer/i,
    /subzero/i,
];

/** Whether a WebGL renderer string names a hardware GPU (unknown or empty: not a GPU). */
export function isHardwareRenderer(renderer: string): boolean {
    const value = renderer.trim();
    if (value === "" || value === "none" || /^webkit webgl$/i.test(value))
        return false;
    return !SOFTWARE.some((pattern) => pattern.test(value));
}

/** The message a GPU run prints when the browser reached no hardware GPU. */
export function softwareMessage(info: GpuInfo): string {
    return [
        `No hardware GPU: the browser's WebGL renderer is "${info.renderer}" (software).`,
        "A GPU run on software would say nothing about WebGL on users' machines, so it is not run.",
        'On Linux with NVIDIA, check `nvidia-smi`: "Driver/library version mismatch" means the',
        "driver was updated and the machine needs a reboot. Then run `pnpm perf:gpu` again.",
        "To measure anyway (the files go to docs/reports/data/gpu/*.software.json, marked gpu: false),",
        "set PERF_GPU_ALLOW_SOFTWARE=1.",
    ].join("\n");
}

/** Reads the WebGL renderer of a fresh page of `browser`. */
export async function probeGpu(browser: Browser): Promise<GpuInfo> {
    const page = await browser.newPage();
    try {
        const { renderer, vendor } = await within(
            "the GPU probe",
            60_000,
            page.evaluate(() => {
                const canvas = document.createElement("canvas");
                const gl =
                    canvas.getContext("webgl2") ?? canvas.getContext("webgl");
                if (!gl) return { renderer: "none", vendor: "none" };
                const debug = gl.getExtension("WEBGL_debug_renderer_info");
                return {
                    renderer: String(
                        gl.getParameter(
                            debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
                        ),
                    ),
                    vendor: String(
                        gl.getParameter(
                            debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR,
                        ),
                    ),
                };
            }),
        );
        return { renderer, vendor, gpu: isHardwareRenderer(renderer) };
    } finally {
        await page.close();
    }
}

/** The renderers that draw with WebGL: on a software rasterizer their frames measure the CPU. */
export const WEBGL_RENDERERS: readonly string[] = [
    "fragiola-webgl",
    "echarts-gl",
];

/**
 * The renderers to run at 5 M and 10 M points (decision 68): on a software rasterizer the WebGL
 * ones on both sides are left out (a gesture there runs for minutes and says nothing about a
 * GPU), unless `PERF_SOFTWARE_WEBGL=1`; on a GPU (`pnpm perf:gpu`) every one runs.
 */
export async function withoutSoftwareWebgl<
    T extends { readonly renderer: string },
>(
    browser: Browser,
    renderers: readonly T[],
): Promise<{ renderers: readonly T[]; skipped: readonly string[] }> {
    const info = await probeGpu(browser);
    if (info.gpu || process.env.PERF_SOFTWARE_WEBGL) {
        return { renderers, skipped: [] };
    }
    return {
        renderers: renderers.filter(
            (entry) => !WEBGL_RENDERERS.includes(entry.renderer),
        ),
        skipped: renderers
            .map((entry) => entry.renderer)
            .filter((name) => WEBGL_RENDERERS.includes(name)),
    };
}
