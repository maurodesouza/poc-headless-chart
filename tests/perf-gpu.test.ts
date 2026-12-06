import { describe, expect, it } from "vitest";
import { summarizeProfile } from "../e2e/src/perf/cpu-profile.ts";
import { isHardwareRenderer, softwareMessage } from "../e2e/src/perf/gpu.ts";

describe("isHardwareRenderer", () => {
    it.each([
        "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
        "ANGLE (Mesa, llvmpipe (LLVM 19.1.7, 256 bits), OpenGL 4.5)",
        "llvmpipe (LLVM 19.1.7, 256 bits)",
        "Google SwiftShader",
        "lavapipe (LLVM 18.1.0, 256 bits)",
        "softpipe",
        "Microsoft Basic Render Driver",
        "Apple Software Renderer",
        "",
        "none",
        "WebKit WebGL",
    ])("a software or unknown renderer is not a GPU: %s", (renderer) => {
        expect(isHardwareRenderer(renderer)).toBe(false);
    });

    it.each([
        "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)",
        "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3070/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 595.112)",
        "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)",
        "ANGLE (AMD, AMD Radeon RX 6800 (radeonsi, navi21, LLVM 17.0.6, DRM 3.54), OpenGL 4.6)",
        "Apple M2",
    ])("a hardware renderer is a GPU: %s", (renderer) => {
        expect(isHardwareRenderer(renderer)).toBe(true);
    });

    it("says what was found and what to do", () => {
        const message = softwareMessage({
            renderer: "llvmpipe (LLVM 19.1.7, 256 bits)",
            vendor: "Mesa",
            gpu: false,
        });
        expect(message).toContain("llvmpipe");
        expect(message).toContain("reboot");
        expect(message).toContain("PERF_GPU_ALLOW_SOFTWARE=1");
    });
});

describe("summarizeProfile", () => {
    const frame = (functionName: string, url = "", lineNumber = 0) => ({
        functionName,
        url,
        lineNumber,
    });

    it("splits idle, program, GC and script, and ranks functions by self time", () => {
        const summary = summarizeProfile({
            nodes: [
                { id: 1, callFrame: frame("(root)") },
                { id: 2, callFrame: frame("(idle)") },
                { id: 3, callFrame: frame("(program)") },
                { id: 4, callFrame: frame("(garbage collector)") },
                {
                    id: 5,
                    callFrame: frame(
                        "projectPoints",
                        "http://localhost:5310/assets/index-abc.js?v=1",
                        41,
                    ),
                },
                {
                    id: 6,
                    callFrame: frame("", "http://localhost/assets/a.js", 9),
                },
            ],
            // each sample lasts until the next one: 1 ms each (the last has no next)
            samples: [5, 5, 2, 3, 4, 6, 5, 2],
            timeDeltas: [0, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
        });
        expect(summary).toEqual({
            totalMs: 7,
            idleMs: 1,
            programMs: 1,
            gcMs: 1,
            scriptMs: 4,
            top: [
                { name: "projectPoints (index-abc.js:42)", selfMs: 3 },
                { name: "(anonymous) (a.js:10)", selfMs: 1 },
            ],
        });
    });

    it("reads an empty profile as nothing", () => {
        expect(summarizeProfile({ nodes: [] })).toEqual({
            totalMs: 0,
            idleMs: 0,
            programMs: 0,
            gcMs: 0,
            scriptMs: 0,
            top: [],
        });
    });
});
