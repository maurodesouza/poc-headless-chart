import type { AnnounceFormatter } from "@poc/chart";
import * as React from "react";
import { useChartContext } from "../hooks/internal.ts";
import {
    dataAttributes,
    type HtmlPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The live region's state: the text it holds now. */
export interface ChartLiveRegionState {
    readonly text: string;
}

export type ChartLiveRegionProps = HtmlPartProps<
    ChartLiveRegionState,
    HTMLDivElement,
    "aria-live" | "aria-atomic"
> & {
    /** the app's sentence for each announcement record (an empty string says nothing) */
    format: AnnounceFormatter;
    /** at most one announcement per this many milliseconds, the first and the last kept (300) */
    throttleMs?: number;
};

const DEFAULT_THROTTLE = 300;

/**
 * `Chart.LiveRegion`: a polite, atomic `div` (`role="status"`) holding the app's text for the
 * last announcement (a keyboard focus, a selection, a keyboard zoom or pan). The library writes
 * none of the text: `format` turns each record into the app's sentence. Bursts (a key held down)
 * are throttled: the first is said at once, the last when the burst settles. Hiding it visually
 * (`sr-only`) is the app's class; it is always rendered, so screen readers know it before it
 * speaks.
 */
export function ChartLiveRegion(
    props: ChartLiveRegionProps,
): React.ReactElement {
    const { format, throttleMs = DEFAULT_THROTTLE, ...rest } = props;
    const { engine } = useChartContext();
    const [text, setText] = React.useState("");
    const formatRef = React.useRef(format);
    formatRef.current = format;

    React.useEffect(() => {
        let last = Number.NEGATIVE_INFINITY;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const say = () => {
            timer = undefined;
            last = Date.now();
            const announcement = engine.get("announcement");
            if (!announcement) return;
            const next = formatRef.current(announcement);
            // the same sentence twice is said again: an assistive technology skips an
            // unchanged region, so a repeat is a new string (a trailing no-break space toggles)
            if (next) setText((now) => (now === next ? `${next} ` : next));
        };
        const stop = engine.subscribe((change) => {
            if (change !== "announcement" || timer !== undefined) return;
            const wait = last + throttleMs - Date.now();
            if (wait <= 0) say();
            else timer = setTimeout(say, wait);
        });
        return () => {
            stop();
            if (timer !== undefined) clearTimeout(timer);
        };
    }, [engine, throttleMs]);

    return useRenderElement("div", rest, {
        state: { text },
        props: {
            ...dataAttributes({ "chart-part": "live-region" }),
            role: "status",
            "aria-live": "polite",
            "aria-atomic": true,
            children: text,
        },
    });
}
