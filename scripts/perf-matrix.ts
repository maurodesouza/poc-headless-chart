// The perf matrix as a table (Epic H, #44): reads docs/reports/data/<scenario>.json (or the files
// named) and prints, per scenario, interaction and CPU throttling, the best Fragiola renderer
// beside the best ECharts or ECharts GL page under the report's comparison rule (performance.md, "The comparison
// rule"): presented fps for zoom and pan, dropped frames for hover, the median first render for
// load; worse means the Fragiola runs' best is worse than the baseline runs' worst. When both
// medians are at the display's rate (57 fps or more), the dropped frames decide (more than 5
// more is worse): at 60 Hz a frame or two of 300 is noise. A report
// only: it never fails (AGENTS.md rule 8). `node scripts/perf-matrix.ts [file.json ...]`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface Run {
    readonly renderer: string;
    readonly interaction: string;
    readonly cpuThrottling: number;
    readonly firstRenderMs: number;
    readonly presented: {
        readonly fps: number;
        readonly droppedFrames: number;
    };
}

const DATA = join(import.meta.dirname, "..", "docs", "reports", "data");
const files = process.argv.slice(2).length
    ? process.argv.slice(2)
    : readdirSync(DATA)
          .filter((name) => /^[a-z0-9-]+\.json$/.test(name))
          .map((name) => join(DATA, name));

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? (sorted[middle] as number)
        : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};
const round = (value: number) => Math.round(value * 10) / 10;
/** 95 % of 60 Hz: both sides presenting at the display's rate */
const CEILING_FPS = 57;

type Measure = "fps" | "dropped" | "load";
const measured = (run: Run, measure: Measure) =>
    measure === "fps"
        ? run.presented.fps
        : measure === "dropped"
          ? run.presented.droppedFrames
          : run.firstRenderMs;
/** higher is better for fps; lower for dropped frames and load */
const better = (measure: Measure, a: number, b: number) =>
    measure === "fps" ? a > b : a < b;

/** the renderer whose median is best, and its runs' values */
function best(runs: readonly Run[], measure: Measure) {
    const byRenderer = new Map<string, number[]>();
    for (const run of runs) {
        const values = byRenderer.get(run.renderer) ?? [];
        values.push(measured(run, measure));
        byRenderer.set(run.renderer, values);
    }
    let chosen:
        | { renderer: string; values: number[]; median: number }
        | undefined;
    for (const [renderer, values] of byRenderer) {
        const m = median(values);
        if (!chosen || better(measure, m, chosen.median))
            chosen = { renderer, values, median: m };
    }
    return chosen;
}

const rows: string[] = [
    "| scenario | case | CPU | Fragiola | baseline | verdict |",
    "| --- | --- | --- | --- | --- | --- |",
];
let worse = 0;
for (const file of files) {
    let report: { scenario: string; runs: Run[] };
    try {
        report = JSON.parse(readFileSync(file, "utf8"));
    } catch {
        continue;
    }
    if (!Array.isArray(report.runs)) continue;
    const ours = (run: Run) => run.renderer.startsWith("fragiola");
    const cases = new Set(
        report.runs.map((run) => `${run.interaction}|${run.cpuThrottling}`),
    );
    const sections: [string, number, Measure, Run[]][] = [];
    for (const key of [...cases].sort()) {
        const [interaction, cpu] = key.split("|") as [string, string];
        const runs = report.runs.filter(
            (run) =>
                run.interaction === interaction &&
                run.cpuThrottling === Number(cpu),
        );
        sections.push([
            interaction,
            Number(cpu),
            interaction === "pointer-sweep" ? "dropped" : "fps",
            runs,
        ]);
    }
    for (const cpu of new Set(report.runs.map((run) => run.cpuThrottling))) {
        sections.unshift([
            "load",
            cpu,
            "load",
            report.runs.filter((run) => run.cpuThrottling === cpu),
        ]);
    }
    for (const [label, cpu, measure, runs] of sections) {
        const mine = best(runs.filter(ours), measure);
        // the Epic's bar is ECharts (or ECharts GL); uPlot's runs stay in the JSONs
        const theirs = best(
            runs.filter((run) => run.renderer.startsWith("echarts")),
            measure,
        );
        if (!mine) continue;
        const unit =
            measure === "fps"
                ? " fps"
                : measure === "load"
                  ? " ms"
                  : " dropped";
        const cell = (side: NonNullable<typeof mine>) =>
            `${round(side.median)}${unit} (${side.renderer})`;
        let verdict = "no baseline";
        if (theirs) {
            const ourBest = mine.values.reduce((a, b) =>
                better(measure, a, b) ? a : b,
            );
            const theirWorst = theirs.values.reduce((a, b) =>
                better(measure, a, b) ? b : a,
            );
            const isWorse =
                mine.values.length > 1 && theirs.values.length > 1
                    ? better(measure, theirWorst, ourBest)
                    : measure === "fps"
                      ? ourBest < theirWorst * 0.9
                      : measure === "dropped"
                        ? ourBest > theirWorst + 5
                        : ourBest > theirWorst * 1.1;
            // both at the display's rate (60 Hz): a frame or two of 300 is the trace's noise, not a
            // cost; the dropped frames then tell them apart, so they decide
            const ceiling =
                measure === "fps" &&
                mine.median >= CEILING_FPS &&
                theirs.median >= CEILING_FPS;
            const dropped = (side: Run[]) =>
                median(side.map((run) => run.presented.droppedFrames));
            const ceilingWorse =
                ceiling &&
                dropped(runs.filter((run) => run.renderer === mine.renderer)) >
                    dropped(
                        runs.filter((run) => run.renderer === theirs.renderer),
                    ) +
                        5;
            const verdictWorse = ceiling ? ceilingWorse : isWorse;
            verdict = verdictWorse
                ? "**worse**"
                : ceiling
                  ? "not worse (both at 60 Hz)"
                  : "not worse";
            if (verdictWorse) worse += 1;
        }
        rows.push(
            `| ${report.scenario} | ${label} | ${cpu}× | ${cell(mine)} | ${
                theirs ? cell(theirs) : "–"
            } | ${verdict} |`,
        );
    }
}
console.log(rows.join("\n"));
console.log(`\n${worse} case(s) worse than the baseline.`);
