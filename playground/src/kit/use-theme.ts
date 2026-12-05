// The theme switch: "system" follows prefers-color-scheme; "light" and "dark" set data-theme on
// <html> (src/theme/theme.css). The choice is kept in localStorage.
import { useState } from "react";

export type Theme = "system" | "light" | "dark";

const KEY = "poc-theme";
const NEXT: Record<Theme, Theme> = {
    system: "light",
    light: "dark",
    dark: "system",
};

function read(): Theme {
    const value = document.documentElement.dataset.theme;
    return value === "light" || value === "dark" ? value : "system";
}

function apply(theme: Theme): void {
    if (theme === "system") {
        delete document.documentElement.dataset.theme;
    } else {
        document.documentElement.dataset.theme = theme;
    }
    try {
        if (theme === "system") {
            localStorage.removeItem(KEY);
        } else {
            localStorage.setItem(KEY, theme);
        }
    } catch {
        // storage refused (private mode): the switch still works for this page
    }
}

/** The current theme and a function that moves to the next one. */
export function useTheme(): [Theme, () => void] {
    const [theme, setTheme] = useState<Theme>(read);
    const cycle = () => {
        const next = NEXT[theme];
        apply(next);
        setTheme(next);
    };
    return [theme, cycle];
}
