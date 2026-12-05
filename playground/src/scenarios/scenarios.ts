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
        id: "scatter-300k",
        title: "Scatter, 300 k points on canvas",
        question: "Q2",
        load: () => import("./scatter-300k/scatter-300k.tsx"),
    },
    {
        id: "line-1m-canvas",
        title: "Lines on canvas, 3 × 1 M points",
        question: "Q2",
        load: () => import("./line-1m-canvas/line-1m-canvas.tsx"),
    },
    {
        id: "hybrid-alignment",
        title: "Canvas and SVG aligned",
        question: "Q3",
        load: () => import("./hybrid-alignment/hybrid-alignment.tsx"),
    },
    {
        id: "a11y-line",
        title: "Keyboard and screen readers, SVG",
        question: "Q4",
        load: () => import("./a11y-line/a11y-line.tsx"),
    },
    {
        id: "a11y-scatter",
        title: "Keyboard and screen readers, canvas",
        question: "Q4",
        load: () => import("./a11y-scatter/a11y-scatter.tsx"),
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
