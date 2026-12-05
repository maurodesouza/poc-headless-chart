import { defineConfig } from "vitest/config";

// The core runs in plain Node: no DOM environment (the engine's tests bring a fake host). The
// host's zone is forced to one with DST, so "local" time ticks meet a DST day in every run.
export default defineConfig({
    test: {
        name: "core",
        environment: "node",
        include: ["tests/**/*.test.ts"],
        env: { TZ: "America/New_York" },
    },
});
