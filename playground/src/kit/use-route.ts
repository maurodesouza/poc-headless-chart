// The playground's router: the path is the scenario id (`/line-1m`); links push history.
import { useSyncExternalStore } from "react";

function subscribe(listener: () => void): () => void {
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
}

/** The current scenario id ("" on the index), and a function to go to another. */
export function useRoute(): [string, (id: string) => void] {
    const path = useSyncExternalStore(
        subscribe,
        () => window.location.pathname,
    );
    const navigate = (id: string) => {
        window.history.pushState(null, "", `/${id}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
    };
    return [path.replace(/^\/+|\/+$/g, ""), navigate];
}
