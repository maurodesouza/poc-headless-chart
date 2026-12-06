// A hierarchy as the app gives it (`{ id, parentId, value }` rows) and as the data store keeps it
// (typed arrays: a row's value in `y`, its parent's row index in the `parent` field, -1 for a
// root), and the tree the layouts walk, built once per stored series.
import type { CommandResult } from "../../commands/command-types.ts";
import type { StoredSeries } from "../../data/create-chart-data.ts";
import type { SeriesData } from "../../data/series-data.ts";

/** One node of a hierarchy, as the app has it. */
export interface HierarchyRow {
    readonly id: string;
    /** the parent's id; null (or absent) for a root */
    readonly parentId?: string | null;
    /** a leaf's value; a parent's value is its children's sum (its own when larger) */
    readonly value?: number;
}

/** The tree over a stored hierarchy series. */
export interface HierarchyTree {
    readonly size: number;
    /** each node's children, in row order */
    readonly children: readonly (readonly number[])[];
    readonly parent: Int32Array;
    /** the roots, in row order */
    readonly roots: readonly number[];
    /** each node's value: its own for a leaf, its subtree's sum for a parent */
    readonly sums: Float64Array;
    /** 1 for a root */
    readonly depth: Int32Array;
}

/** The rows as a data store series (`data.set(id, values)`), with each row's id by index. */
export function hierarchyData(rows: readonly HierarchyRow[]): CommandResult<{
    readonly values: SeriesData;
    readonly ids: readonly string[];
}> {
    const indexOf = new Map<string, number>();
    rows.forEach((row, index) => {
        if (!indexOf.has(row.id)) indexOf.set(row.id, index);
    });
    const parent = new Float64Array(rows.length);
    const y = new Float64Array(rows.length);
    for (let index = 0; index < rows.length; index++) {
        const row = rows[index] as HierarchyRow;
        if (indexOf.get(row.id) !== index) {
            return {
                ok: false,
                error: {
                    code: "invalid_payload",
                    message: `duplicates the id "${row.id}"`,
                    path: `/${index}/id`,
                },
            };
        }
        const parentId = row.parentId ?? null;
        const parentIndex = parentId === null ? -1 : indexOf.get(parentId);
        if (parentIndex === undefined) {
            return {
                ok: false,
                error: {
                    code: "not_found",
                    message: `names no row ("${parentId}")`,
                    path: `/${index}/parentId`,
                },
            };
        }
        parent[index] = parentIndex;
        y[index] = row.value ?? 0;
    }
    // a parent chain that never reaches a root is a cycle
    for (let index = 0; index < rows.length; index++) {
        let at = index;
        for (let steps = 0; at >= 0; steps++) {
            if (steps > rows.length) {
                return {
                    ok: false,
                    error: {
                        code: "refused",
                        message: `"${rows[index]?.id}" is its own ancestor`,
                        path: `/${index}/parentId`,
                    },
                };
            }
            at = parent[at] as number;
        }
    }
    return {
        ok: true,
        value: {
            values: {
                x: Float64Array.from(rows, (_, index) => index),
                y,
                fields: { parent },
            },
            ids: Object.freeze(rows.map((row) => row.id)),
        },
    };
}

const trees = new WeakMap<StoredSeries, HierarchyTree>();

/** The tree of a stored hierarchy series (its `parent` field), built once per stored series. */
export function hierarchyOf(stored: StoredSeries): HierarchyTree {
    let tree = trees.get(stored);
    if (tree) return tree;
    const size = stored.length;
    const parentField = stored.fields?.parent;
    const parent = new Int32Array(size);
    const children: number[][] = Array.from({ length: size }, () => []);
    const roots: number[] = [];
    for (let index = 0; index < size; index++) {
        const raw = parentField ? (parentField[index] as number) : -1;
        const at =
            Number.isInteger(raw) && raw >= 0 && raw < size && raw !== index
                ? raw
                : -1;
        parent[index] = at;
        if (at < 0) roots.push(index);
        else (children[at] as number[]).push(index);
    }
    const sums = new Float64Array(size);
    const depth = new Int32Array(size);
    // depth-first from the roots: nodes off every root's subtree (a cycle) stay at depth 0
    const order: number[] = [];
    const stack: Array<readonly [number, number]> = roots
        .map((root) => [root, 1] as const)
        .reverse();
    while (stack.length > 0) {
        const [node, level] = stack.pop() as readonly [number, number];
        depth[node] = level;
        order.push(node);
        const list = children[node] as number[];
        for (let i = list.length - 1; i >= 0; i--) {
            stack.push([list[i] as number, level + 1]);
        }
    }
    for (let i = order.length - 1; i >= 0; i--) {
        const node = order[i] as number;
        const own = stored.y[node] as number;
        const value = Number.isFinite(own) && own > 0 ? own : 0;
        let sum = 0;
        for (const child of children[node] as number[])
            sum += sums[child] as number;
        sums[node] =
            (children[node] as number[]).length > 0
                ? Math.max(sum, value)
                : value;
    }
    tree = Object.freeze({ size, children, parent, roots, sums, depth });
    trees.set(stored, tree);
    return tree;
}

/** A node's ancestors' indexes, from the top. */
export function ancestorsOf(tree: HierarchyTree, node: number): number[] {
    const path: number[] = [];
    for (
        let at = tree.parent[node] as number;
        at >= 0;
        at = tree.parent[at] as number
    ) {
        path.unshift(at);
        if (path.length > tree.size) break;
    }
    return path;
}
