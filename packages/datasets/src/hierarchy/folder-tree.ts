// A seeded folder tree (a disk's usage): folders of folders down to a depth, leaves with a size.
// Rows as `{ id, parentId, value }`, parents before children, ready for `hierarchyData`.
import { random } from "../random/random.ts";

export interface TreeRow {
    readonly id: string;
    readonly parentId: string | null;
    /** a leaf's size; absent on a folder */
    readonly value?: number;
    readonly name: string;
}

export interface FolderTreeOptions {
    readonly seed?: number;
    /** levels of folders under the root (default 3) */
    readonly depth?: number;
    /** children per folder, at most (default 6) */
    readonly breadth?: number;
}

const NAMES = [
    "src",
    "docs",
    "assets",
    "tests",
    "lib",
    "build",
    "media",
    "data",
    "logs",
    "cache",
];

export function folderTree(options: FolderTreeOptions = {}): TreeRow[] {
    const rng = random.create(options.seed ?? 7);
    const depth = options.depth ?? 3;
    const breadth = options.breadth ?? 6;
    const rows: TreeRow[] = [{ id: "root", parentId: null, name: "disk" }];
    const grow = (parent: string, level: number) => {
        const count = 2 + Math.floor(rng.next() * (breadth - 1));
        for (let i = 0; i < count; i++) {
            const id = `${parent}/${i}`;
            const name = `${NAMES[(i + level) % NAMES.length]}${level > 1 ? `-${i}` : ""}`;
            if (level >= depth || rng.next() < 0.25) {
                // sizes spread over two orders of magnitude, like files
                rows.push({
                    id,
                    parentId: parent,
                    name,
                    value: Math.round(10 ** (1 + 2 * rng.next())),
                });
            } else {
                rows.push({ id, parentId: parent, name });
                grow(id, level + 1);
            }
        }
    };
    grow("root", 1);
    return rows;
}
