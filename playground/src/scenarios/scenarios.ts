// The scenario manifest: every scenario folder (`./<id>/<id>.tsx`) is listed here, and nothing
// else (tests/playground-manifest.test.ts). A scenario is served at `/<id>`.
import type { ComponentType } from "react";

export interface Scenario {
    /** the folder and the route: `/<id>` */
    readonly id: string;
    readonly title: string;
    /** the question of docs/plan.md it answers (Q1–Q6), or none for a harness page */
    readonly question?: string;
    /** a harness page: served, never listed in the sidebar */
    readonly hidden?: boolean;
    readonly load: () => Promise<{ default: ComponentType }>;
}

export const SCENARIOS: readonly Scenario[] = [
    {
        id: "perf-placeholder",
        title: "Harness placeholder",
        hidden: true,
        load: () => import("./perf-placeholder/perf-placeholder.tsx"),
    },
];
