import type { HierarchyTree } from "./hierarchy-data.ts";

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
