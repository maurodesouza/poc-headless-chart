// The scenarios' text: tick labels and tooltip values. The chart renders no text of its own, so
// every label here is the app's (AGENTS.md rule 3).
import type { TimeInterval } from "@poc/chart-react";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const COMPACT = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
});

const TIME_FORMATS: Record<TimeInterval["unit"], Intl.DateTimeFormatOptions> = {
    millisecond: {
        minute: "2-digit",
        second: "2-digit",
        fractionalSecondDigits: 3,
    },
    second: {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    },
    minute: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
    hour: { month: "short", day: "numeric", hour: "2-digit", hourCycle: "h23" },
    day: { month: "short", day: "numeric" },
    month: { year: "numeric", month: "short" },
    year: { year: "numeric" },
};

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatter(
    unit: TimeInterval["unit"],
    timeZone: string,
): Intl.DateTimeFormat {
    const key = `${unit}|${timeZone}`;
    let formatter = timeFormatters.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat("en", {
            ...TIME_FORMATS[unit],
            timeZone,
        });
        timeFormatters.set(key, formatter);
    }
    return formatter;
}

const DAY = new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
});

const FULL_TIME = new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
});

export const format = {
    number: (value: number): string => NUMBER.format(value),
    compact: (value: number): string => COMPACT.format(value),
    /** a time tick, at the precision of its interval */
    tick: (
        value: number,
        interval: TimeInterval | undefined,
        timeZone = "UTC",
    ): string => timeFormatter(interval?.unit ?? "day", timeZone).format(value),
    /** an instant in a tooltip */
    instant: (value: number): string => FULL_TIME.format(value),
    /** a day, for a daily series */
    day: (value: number): string => DAY.format(value),
};
