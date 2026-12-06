// The palette's colours as values, for a canvas the app styles itself (`ChartMarksCanvas`): read
// from the theme's custom properties, again whenever the theme changes.
import { useMemo, useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
    const observer = new MutationObserver(notify);
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "class"],
    });
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", notify);
    return () => {
        observer.disconnect();
        query.removeEventListener("change", notify);
    };
};
const snapshot = () =>
    `${document.documentElement.getAttribute("data-theme") ?? ""}|${window.matchMedia("(prefers-color-scheme: dark)").matches}`;

export interface Palette {
    readonly series: readonly string[];
    /** the sequential ramp, low to high (nine steps) */
    readonly sequential: readonly string[];
    readonly line: string;
    readonly contrast: string;
    readonly base: string;
}

export function usePalette(): Palette {
    const theme = useSyncExternalStore(subscribe, snapshot, () => "");
    return useMemo(() => {
        void theme;
        const style = getComputedStyle(document.documentElement);
        const read = (name: string) => style.getPropertyValue(name).trim();
        return {
            series: [1, 2, 3, 4, 5, 6].map((n) => read(`--color-series-${n}`)),
            sequential: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
                read(`--color-seq-${n}`),
            ),
            line: read("--color-line"),
            contrast: read("--color-contrast"),
            base: read("--color-base"),
        };
    }, [theme]);
}
