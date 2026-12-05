import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [react(), tailwindcss()],
    // every route is the app's (`/<scenario>`): the preview server falls back to index.html
    appType: "spa",
});
