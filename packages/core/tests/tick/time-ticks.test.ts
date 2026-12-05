import { describe, expect, it } from "vitest";
import { timeTickInterval, timeTicks } from "../../src/tick/time-ticks.ts";
import { resolveTimeZone } from "../../src/time-zone/resolve-time-zone.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The wall clock of an instant in a zone, `YYYY-MM-DD HH:mm:ss.SSS` (for readable expectations). */
function wall(at: number, timeZone: string): string {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
            timeZone,
            hourCycle: "h23",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            fractionalSecondDigits: 3,
        })
            .formatToParts(at)
            .map((part) => [part.type, part.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond}`;
}

describe("timeTicks at every level, in UTC", () => {
    const start = Date.UTC(2026, 4, 17, 13, 27, 41, 123);

    it.each([
        [800, "millisecond", 100],
        [12 * SECOND, "second", 2],
        [7 * MINUTE, "minute", 1],
        [3 * HOUR, "minute", 30],
        [20 * HOUR, "hour", 3],
        [5 * DAY, "day", 1],
        [9 * DAY, "day", 2],
        [75 * DAY, "month", 1],
        [400 * DAY, "month", 2],
        [3000 * DAY, "year", 1],
        [40_000 * DAY, "year", 20],
    ] as const)("a span of %i ms ticks every %s × %i", (span, unit, step) => {
        const ticks = timeTicks(start, start + span, 6, "UTC");
        expect(ticks.interval).toEqual({ unit, step });
        expect(ticks.values.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < ticks.values.length; i++) {
            const value = ticks.values[i] as number;
            expect(value).toBeGreaterThanOrEqual(start);
            expect(value).toBeLessThanOrEqual(start + span);
            if (i > 0) {
                expect(value).toBeGreaterThan(ticks.values[i - 1] as number);
            }
        }
    });

    it("aligns to the calendar: midnight, month starts, January 1", () => {
        const days = timeTicks(start, start + 9 * DAY, 9, "UTC");
        for (const value of days.values) {
            expect(wall(value, "UTC")).toMatch(/ 00:00:00\.000$/);
        }
        const months = timeTicks(start, start + 200 * DAY, 6, "UTC");
        expect(months.interval.unit).toBe("month");
        for (const value of months.values) {
            expect(wall(value, "UTC")).toMatch(/-01 00:00:00\.000$/);
        }
        const years = timeTicks(start, start + 3000 * DAY, 6, "UTC");
        for (const value of years.values) {
            expect(wall(value, "UTC")).toMatch(/-01-01 00:00:00\.000$/);
        }
        const hours = timeTicks(start, start + 20 * HOUR, 6, "UTC");
        for (const value of hours.values) {
            expect(Number(wall(value, "UTC").slice(11, 13)) % 3).toBe(0);
        }
    });

    it("picks the interval nearest the target", () => {
        expect(timeTickInterval(DAY, 24)).toEqual({ unit: "hour", step: 1 });
        expect(timeTickInterval(DAY, 4)).toEqual({ unit: "hour", step: 6 });
        expect(timeTickInterval(365 * DAY, 12)).toEqual({
            unit: "month",
            step: 1,
        });
    });

    it("returns nothing for a non-finite domain", () => {
        expect(timeTicks(0, Number.NaN, 5).values).toEqual([]);
    });
});

describe("timeTicks across DST, in a zone that has it", () => {
    const zone = "America/New_York";

    it("puts day ticks at midnight on both DST days (23 h and 25 h days)", () => {
        const spring = timeTicks(
            Date.UTC(2026, 2, 6),
            Date.UTC(2026, 2, 12),
            6,
            zone,
        );
        expect(spring.interval).toEqual({ unit: "day", step: 1 });
        expect(spring.values.map((value) => wall(value, zone))).toEqual([
            "2026-03-06 00:00:00.000",
            "2026-03-07 00:00:00.000",
            "2026-03-08 00:00:00.000",
            "2026-03-09 00:00:00.000",
            "2026-03-10 00:00:00.000",
            "2026-03-11 00:00:00.000",
        ]);
        // 2026-03-08 lasts 23 hours
        expect(
            (spring.values[3] as number) - (spring.values[2] as number),
        ).toBe(23 * HOUR);
        const fall = timeTicks(
            Date.UTC(2026, 9, 31, 12),
            Date.UTC(2026, 10, 3, 12),
            3,
            zone,
        );
        expect(fall.values.map((value) => wall(value, zone))).toEqual([
            "2026-11-01 00:00:00.000",
            "2026-11-02 00:00:00.000",
            "2026-11-03 00:00:00.000",
        ]);
        expect((fall.values[1] as number) - (fall.values[0] as number)).toBe(
            25 * HOUR,
        );
    });

    it("skips the hour the clocks jump and keeps hour ticks unique and ascending", () => {
        // 2026-03-08: 02:00 does not exist in New York
        const ticks = timeTicks(
            Date.UTC(2026, 2, 8, 5),
            Date.UTC(2026, 2, 8, 10),
            5,
            zone,
        );
        expect(ticks.interval).toEqual({ unit: "hour", step: 1 });
        expect(
            ticks.values.map((value) => wall(value, zone).slice(11, 16)),
        ).toEqual(["00:00", "01:00", "03:00", "04:00", "05:00", "06:00"]);
        // 2026-11-01: 01:00 happens twice; the hour ticks stay one hour apart or more
        const fall = timeTicks(
            Date.UTC(2026, 10, 1, 4),
            Date.UTC(2026, 10, 1, 9),
            5,
            zone,
        );
        for (let i = 1; i < fall.values.length; i++) {
            expect(
                (fall.values[i] as number) - (fall.values[i - 1] as number),
            ).toBeGreaterThanOrEqual(HOUR);
        }
    });

    it('follows the host\'s zone for "local" (TZ forced in vitest.config.ts)', () => {
        expect(resolveTimeZone("local")).toBe("America/New_York");
        const local = timeTicks(
            Date.UTC(2026, 2, 6),
            Date.UTC(2026, 2, 12),
            6,
            "local",
        );
        const explicit = timeTicks(
            Date.UTC(2026, 2, 6),
            Date.UTC(2026, 2, 12),
            6,
            zone,
        );
        expect(local).toEqual(explicit);
    });

    it("aligns months in a zone with an offset", () => {
        const ticks = timeTicks(
            Date.UTC(2026, 0, 15),
            Date.UTC(2026, 6, 15),
            6,
            zone,
        );
        expect(ticks.values.map((value) => wall(value, zone))).toEqual([
            "2026-02-01 00:00:00.000",
            "2026-03-01 00:00:00.000",
            "2026-04-01 00:00:00.000",
            "2026-05-01 00:00:00.000",
            "2026-06-01 00:00:00.000",
            "2026-07-01 00:00:00.000",
        ]);
    });
});
