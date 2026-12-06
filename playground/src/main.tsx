import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, preloadScenario } from "./app/app.tsx";
import "./theme/theme.css";

const container = document.getElementById("root");
// the route's scenario first, so its first render is not held by a Suspense reveal
const route = window.location.pathname.replace(/^\/+|\/+$/g, "");
if (container) {
    await preloadScenario(route).catch(() => undefined);
    createRoot(container).render(
        <StrictMode>
            <App />
        </StrictMode>,
    );
}
