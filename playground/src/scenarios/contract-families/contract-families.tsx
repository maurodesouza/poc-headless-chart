// The contract page of the Q8 families (hidden): one bare chart per family, every part with no
// class and no children of the app's, so the e2e contract test can check that each rendered
// element carries `data-chart-part`, writes no text and no name, and styles only structurally.
import {
    Chart,
    type ChartData,
    type ChartDocument,
    type ChartLayout,
    createChartData,
} from "@poc/chart-react";
import { createPolarLayout } from "@poc/chart-react/polar";
import { useMemo } from "react";

const silent = () => "";

function values(entries: Record<string, readonly number[]>): ChartData {
    const data = createChartData();
    for (const [id, list] of Object.entries(entries)) {
        data.set(id, {
            x: Float64Array.from(list, (_, index) => index),
            y: Float64Array.from(list),
        });
    }
    return data;
}

function Bare(props: {
    id: string;
    document: ChartDocument;
    data: ChartData;
    layout: ChartLayout;
}) {
    return (
        <div data-testid={`contract-${props.id}`} className="h-64 w-96">
            <Chart.Root
                document={props.document}
                data={props.data}
                layout={props.layout}
            >
                <Chart.Plot>
                    <Chart.Guides />
                    <Chart.Marks />
                    <Chart.Marks selected />
                    <Chart.FocusIndicator />
                </Chart.Plot>
                <Chart.LiveRegion format={silent} />
            </Chart.Root>
        </div>
    );
}

export default function ContractFamilies() {
    const charts = useMemo(
        () => [
            {
                id: "polar",
                document: {
                    version: 1,
                    axes: [],
                    series: [
                        { id: "a", kind: "radar" },
                        { id: "g", kind: "gauge" },
                        { id: "p", kind: "pie" },
                    ],
                } satisfies ChartDocument,
                data: values({ a: [3, 5, 2, 4], g: [40], p: [1, 2, 3] }),
                layout: createPolarLayout({ bands: [50, 100] }),
            },
        ],
        [],
    );
    return (
        <div className="flex flex-wrap gap-4">
            {charts.map((chart) => (
                <Bare key={chart.id} {...chart} />
            ))}
        </div>
    );
}
