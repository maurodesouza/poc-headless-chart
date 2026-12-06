import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
    plugins: [react(), tailwindcss()],
    // every route is the app's (`/<scenario>`): the preview server falls back to index.html
    appType: "spa",
    // `vite build --mode profile`: a production build with its names kept, for the profile
    // (`pnpm perf:profile`); React stays in production mode
    build: { minify: mode !== "profile" },
}));
