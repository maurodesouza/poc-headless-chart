import {
    type ChartData,
    type ChartDocument,
    type ChartEngine,
    type ChartHost,
    type ChartLayout,
    type ChartModel,
    type ChartState,
    type CommandEvent,
    createChartEngine,
    createChartModel,
    type Direction,
    dataExtentOf,
    type Insets,
    type PointRef,
    type Viewport,
} from "@poc/chart";
import * as React from "react";
import {
    ChartContext,
    type ChartContextValue,
    useModelValue,
} from "../hooks/internal.ts";
import { useChartGesture } from "../hooks/use-chart-gesture.ts";
import {
    dataAttributes,
    type HtmlPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The root's state. */
export interface ChartRootState {
    /** an axis is zoomed or panned away from its full extent */
    readonly zoomed: boolean;
    readonly panning: boolean;
    readonly brushing: boolean;
    readonly zooming: boolean;
}

interface ChartRootOwnProps {
    /** the chart's document (`version: 1`), read once; or pass `model` */
    document?: ChartDocument;
    /**
     * a model the app created (to share it, add middleware, or keep it across remounts). With a
     * `layout`, create it with the layout's commands (`createChartModel(document, { commands:
     * layout.commands })`): the root installs them only in a model it creates itself.
     */
    model?: ChartModel;
    // `document`, `model`, `data`, `host`, `zoomAxisId` and `layout` are read on mount only (remount with
    // a `key` to swap them); the data store's own `set` is how data changes.
    /** the series values, keyed by series id */
    data: ChartData;
    /** frames, timers and size; default: the element's window */
    host?: ChartHost;
    /** the axis wheel, drag and brush act on */
    zoomAxisId?: string;
    /**
     * The family's layout (`createPolarLayout()`, `createTreemapLayout()`, ...), read on mount:
     * it places the marks (`Chart.Marks`) and its commands join the model. One layout per chart:
     * a layout keeps its chart's keyboard and hit state, so two roots never share one.
     */
    layout?: ChartLayout;
    /** the space kept around the plot for the axes, in pixels (logical sides) */
    insets?: Partial<Insets>;
    /** the reading direction (default `ltr`): mirrors the x axes */
    dir?: Direction;
    /** controlled viewport: applied by commands when it differs from the model's */
    viewport?: Viewport;
    /** every commit's viewport (gesture steps included) */
    onViewportChange?: (viewport: Viewport, event: CommandEvent) => void;
    /** controlled hidden series: shown and hidden by commands when they differ from the model's */
    hiddenSeries?: readonly string[];
    /** every commit that shows or hides a series */
    onHiddenSeriesChange?: (
        hiddenSeries: readonly string[],
        event: CommandEvent,
    ) => void;
    /** controlled selection: set by `selection.set` when it differs from the model's */
    selection?: readonly PointRef[];
    /** every commit's selection */
    onSelectionChange?: (
        selection: readonly PointRef[],
        event: CommandEvent,
    ) => void;
    /** every commit (`CommandEvent`) */
    onCommit?: (event: CommandEvent) => void;
    children?: React.ReactNode;
}

export type ChartRootProps = ChartRootOwnProps &
    HtmlPartProps<
        ChartRootState,
        HTMLDivElement,
        keyof ChartRootOwnProps | "dir"
    >;

const DEFAULT_INSETS: Insets = { top: 0, bottom: 0, start: 0, end: 0 };

/** Applies a controlled viewport: zoom each differing axis, reset the ones it leaves out. */
function applyViewport(model: ChartModel, viewport: Viewport) {
    const current = model.get("viewport");
    for (const [axisId, range] of Object.entries(viewport)) {
        const now = current[axisId];
        if (!now || now[0] !== range[0] || now[1] !== range[1]) {
            model.run("viewport.zoom", { axisId, domain: range });
        }
    }
    for (const axisId of Object.keys(current)) {
        if (!(axisId in viewport)) model.run("viewport.reset", { axisId });
    }
}

/** The ids of the hidden series of a state. */
function hiddenOf(state: ChartState): string[] {
    return state.series
        .filter((entry) => entry.hidden)
        .map((entry) => entry.id);
}

/** Applies controlled hidden series: hide the listed ones, show the others. */
function applyHidden(model: ChartModel, hidden: readonly string[]) {
    for (const entry of model.get("chart-state").series) {
        const wanted = hidden.includes(entry.id);
        if (wanted !== entry.hidden) {
            model.run(wanted ? "series.hide" : "series.show", {
                seriesId: entry.id,
            });
        }
    }
}

/** Applies a controlled selection when it differs from the model's. */
function applySelection(model: ChartModel, selection: readonly PointRef[]) {
    const current = model.get("selection");
    const same =
        current.length === selection.length &&
        current.every(
            (point, i) =>
                point.seriesId === selection[i]?.seriesId &&
                point.index === selection[i]?.index,
        );
    if (!same) model.run("selection.set", { points: [...selection] });
}

/**
 * `Chart.Root`: a chart. Creates the model (from `document`) and the engine, and gives them to
 * every part. A `div`, the positioning context of the plot and the tooltip.
 */
export function ChartRoot(props: ChartRootProps): React.ReactElement {
    const {
        document: input,
        model: givenModel,
        data,
        host,
        zoomAxisId,
        layout,
        insets,
        dir,
        viewport,
        onViewportChange,
        hiddenSeries,
        onHiddenSeriesChange,
        selection,
        onSelectionChange,
        onCommit,
        children,
        ...rest
    } = props;

    const [context] = React.useState<ChartContextValue>(() => {
        // an axis' full domain: the layout's when it has one (a map's plane), else the data's
        const ofData = dataExtentOf(data);
        const model =
            givenModel ??
            createChartModel(input ?? { version: 1, axes: [], series: [] }, {
                extentOf: (axisId, state) =>
                    layout?.extent?.(axisId, state, data) ??
                    ofData(axisId, state),
                ...(layout?.commands ? { commands: layout.commands } : {}),
            });
        const engine: ChartEngine = createChartEngine({
            model,
            data,
            host,
            zoomAxisId,
            ...(layout ? { layout } : {}),
        });
        return { model, engine, data };
    });
    const { model, engine } = context;

    const top = insets?.top ?? DEFAULT_INSETS.top;
    const bottom = insets?.bottom ?? DEFAULT_INSETS.bottom;
    const start = insets?.start ?? DEFAULT_INSETS.start;
    const end = insets?.end ?? DEFAULT_INSETS.end;
    const direction = dir ?? "ltr";
    // before the first paint, so the first view has its insets
    React.useLayoutEffect(() => {
        engine.adapter.setLayout({
            insets: { top, bottom, start, end },
            direction,
        });
    }, [engine, top, bottom, start, end, direction]);

    // controlled values (semi-controlled: a gesture commits first, the app's next value wins)
    React.useLayoutEffect(() => {
        if (viewport) applyViewport(model, viewport);
    }, [model, viewport]);
    React.useLayoutEffect(() => {
        if (hiddenSeries) applyHidden(model, hiddenSeries);
    }, [model, hiddenSeries]);
    React.useLayoutEffect(() => {
        if (selection) applySelection(model, selection);
    }, [model, selection]);

    const callbacks = React.useRef({
        onViewportChange,
        onHiddenSeriesChange,
        onSelectionChange,
        onCommit,
    });
    callbacks.current = {
        onViewportChange,
        onHiddenSeriesChange,
        onSelectionChange,
        onCommit,
    };
    React.useEffect(
        () =>
            model.subscribe((event) => {
                const {
                    onViewportChange,
                    onHiddenSeriesChange,
                    onSelectionChange,
                    onCommit,
                } = callbacks.current;
                onCommit?.(event);
                if (event.before.viewport !== event.after.viewport) {
                    onViewportChange?.(event.after.viewport, event);
                }
                if (event.before.series !== event.after.series) {
                    const after = hiddenOf(event.after);
                    if (hiddenOf(event.before).join() !== after.join()) {
                        onHiddenSeriesChange?.(after, event);
                    }
                }
                if (event.before.selection !== event.after.selection) {
                    onSelectionChange?.(event.after.selection, event);
                }
            }),
        [model],
    );

    return (
        <ChartContext.Provider value={context}>
            <RootElement {...rest} dir={dir}>
                {children}
            </RootElement>
        </ChartContext.Provider>
    );
}

/** The root's element, inside the context its state is read from. */
function RootElement(
    props: HtmlPartProps<ChartRootState, HTMLDivElement> & {
        dir: Direction | undefined;
        children?: React.ReactNode;
    },
) {
    const { dir, children, ...rest } = props;
    const zoomed = useModelValue(
        (state) => Object.keys(state.viewport).length > 0,
    );
    const gesture = useChartGesture();
    const state: ChartRootState = { zoomed, ...gesture };
    return useRenderElement("div", rest, {
        state,
        props: {
            ...dataAttributes({
                "chart-part": "root",
                zoomed,
                panning: gesture.panning,
                brushing: gesture.brushing,
                zooming: gesture.zooming,
            }),
            dir,
            children,
        },
        style: { position: "relative" },
    });
}
