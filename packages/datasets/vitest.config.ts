import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        name: "datasets",
        environment: "node",
        include: ["tests/**/*.test.ts"],
    },
});
