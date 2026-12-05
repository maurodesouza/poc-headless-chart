import { random } from "../random/random.ts";

/** A small categorical set: one value per category and series. */
export interface CategorySet {
    readonly categories: readonly string[];
    /** `values[s][c]`: series `s`, category `c` */
    readonly values: readonly Float64Array[];
}

export interface CategorySeriesOptions {
    readonly categories: number;
    readonly series: number;
    readonly seed: number;
}

const MONTHS = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
];

/** Values in [10, 100), integer, for bar charts; categories are ids (the app labels them). */
export function categorySeries(options: CategorySeriesOptions): CategorySet {
    const source = random.create(options.seed);
    const categories = Array.from(
        { length: options.categories },
        (_, index) => MONTHS[index % 12] + (index >= 12 ? `-${index}` : ""),
    );
    const values = Array.from({ length: options.series }, () => {
        const row = new Float64Array(options.categories);
        for (let c = 0; c < row.length; c++) {
            row[c] = 10 + Math.floor(source.next() * 90);
        }
        return row;
    });
    return { categories, values };
}
