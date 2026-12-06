import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
    appType: "spa",
    // `vite build --mode profile`: a production build with its names kept, for the profile
    // (`pnpm perf:profile`)
    build: { minify: mode !== "profile" },
}));
