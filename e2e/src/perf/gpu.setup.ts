// `pnpm perf:gpu`'s first step: which WebGL renderer the real-GPU browser reached. A hardware GPU
// lets the measurements run; a software rasterizer stops them with what to do (gpu.ts), unless
// PERF_GPU_ALLOW_SOFTWARE=1, which measures anyway into files marked `gpu: false`.
import { test } from "@playwright/test";
import { probeGpu, softwareMessage } from "./gpu.ts";

test("the real-GPU browser reaches a hardware GPU", async ({ browser }) => {
    const info = await probeGpu(browser);
    console.log(`perf:gpu renderer: ${info.renderer} (${info.vendor})`);
    if (!info.gpu && !process.env.PERF_GPU_ALLOW_SOFTWARE) {
        throw new Error(softwareMessage(info));
    }
});
