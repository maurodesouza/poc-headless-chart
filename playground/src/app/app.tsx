import { type ComponentType, lazy, Suspense, useMemo } from "react";
import { useRoute } from "../kit/use-route.ts";
import { useTheme } from "../kit/use-theme.ts";
import { SCENARIOS } from "../scenarios/scenarios.ts";

const THEME_LABEL = { system: "System", light: "Light", dark: "Dark" };

/** scenarios whose module is already loaded: rendered at once, never through a Suspense reveal */
const loaded = new Map<string, ComponentType>();

/**
 * Loads a scenario's module before the first render (main.tsx, for the route the page opens on):
 * React throttles a Suspense boundary's reveal (about 300 ms), which every page load measured as
 * the scenario's own first render before Epic H.
 */
export async function preloadScenario(id: string): Promise<void> {
    const scenario = SCENARIOS.find((entry) => entry.id === id);
    if (!scenario) return;
    loaded.set(id, (await scenario.load()).default);
}

/** The shell: a sidebar listing the scenarios, the theme switch, and the scenario of the route. */
export function App() {
    const [route, navigate] = useRoute();
    const [theme, cycleTheme] = useTheme();
    const scenario = SCENARIOS.find((entry) => entry.id === route);
    const Scenario = useMemo(
        () =>
            scenario
                ? (loaded.get(scenario.id) ?? lazy(scenario.load))
                : undefined,
        [scenario],
    );
    const listed = SCENARIOS.filter((entry) => !entry.hidden);

    return (
        <div className="flex min-h-screen">
            <nav
                aria-label="Scenarios"
                className="flex w-60 shrink-0 flex-col gap-4 border-e border-line bg-soft p-4"
            >
                <a
                    href="/"
                    onClick={(event) => {
                        event.preventDefault();
                        navigate("");
                    }}
                    className="font-semibold"
                >
                    Headless chart POC
                </a>
                <ul data-testid="scenario-list" className="flex flex-col gap-1">
                    {listed.map((entry) => (
                        <li key={entry.id}>
                            <a
                                href={`/${entry.id}`}
                                aria-current={
                                    entry.id === route ? "page" : undefined
                                }
                                onClick={(event) => {
                                    event.preventDefault();
                                    navigate(entry.id);
                                }}
                                className="block rounded-md px-2 py-1 text-sm hover:bg-base aria-[current=page]:bg-base aria-[current=page]:text-accent"
                            >
                                {entry.title}
                                {entry.question && (
                                    <span className="ms-1 text-muted">
                                        ({entry.question})
                                    </span>
                                )}
                            </a>
                        </li>
                    ))}
                </ul>
                {listed.length === 0 && (
                    <p className="text-sm text-muted">No scenarios yet.</p>
                )}
                <button
                    type="button"
                    data-testid="theme-switch"
                    onClick={cycleTheme}
                    className="mt-auto rounded-md border border-line bg-base px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                >
                    Theme: {THEME_LABEL[theme]}
                </button>
            </nav>
            <main className="min-w-0 flex-1 p-6">
                {Scenario && scenario ? (
                    <Suspense fallback={null}>
                        <h1 className="mb-4 text-lg font-semibold">
                            {scenario.title}
                        </h1>
                        <Scenario />
                    </Suspense>
                ) : (
                    <>
                        <h1 className="mb-4 text-lg font-semibold">
                            Headless chart POC
                        </h1>
                        <p className="text-muted">
                            {route === ""
                                ? "Pick a scenario."
                                : `No scenario "${route}".`}
                        </p>
                    </>
                )}
            </main>
        </div>
    );
}
