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
        id: "line-1m",
        title: "Lines, 3 × 1 M points",
        question: "Q1",
        load: () => import("./line-1m/line-1m.tsx"),
    },
    {
        id: "line-1m-area",
        title: "Areas, 3 × 1 M points",
        question: "Q1",
        load: () => import("./line-1m-area/line-1m-area.tsx"),
    },
    {
        id: "bars-composition",
        title: "Bars composed with Tailwind",
        question: "Q6",
        load: () => import("./bars-composition/bars-composition.tsx"),
    },
    {
        id: "custom-render",
        title: "A re-composed line chart",
        question: "Q6",
        load: () => import("./custom-render/custom-render.tsx"),
    },
    {
        id: "contract-bare",
        title: "Contract: bare parts",
        hidden: true,
        load: () => import("./contract-bare/contract-bare.tsx"),
    },
    {
        id: "perf-placeholder",
        title: "Harness placeholder",
        hidden: true,
        load: () => import("./perf-placeholder/perf-placeholder.tsx"),
    },
];
