// A force-directed layout after Fruchterman and Reingold ("Graph drawing by force-directed
// placement", 1991): with an ideal edge length k, every pair of nodes repels with k² / d, every
// link attracts with d² / k, and each step moves a node along its summed force by at most the
// current temperature, which falls linearly to zero over `ticks` steps. The pairwise repulsion
// is summed through a Barnes-Hut quadtree (Barnes and Hut, 1986), so a step is n log n. The
// graph is kept centred by translating it, not by a force. Deterministic: the start is a Halton
// sequence (bases 2 and 3) over a square sized for k, not random. Pinning a node fixes it and
// warms the layout again. Written from the papers; no library code (AGENTS.md rule 6).

export interface ForceOptions {
    /** the ideal edge length k, in the layout's units (default 30) */
    readonly idealLength?: number;
    /** Barnes-Hut accuracy: a cell acts as one body when its size over its distance is below (default 0.8) */
    readonly theta?: number;
    /** steps from hot to cold (default 300) */
    readonly ticks?: number;
}

export interface ForceSimulation {
    readonly size: number;
    /** positions, in the simulation's space (centred on 0) */
    readonly x: Float64Array;
    readonly y: Float64Array;
    /** the heat left, 1 (hot) to 0 (cold) */
    alpha(): number;
    /** one step; false once cold */
    step(): boolean;
    /** fix a node at a position (NaN, NaN frees it); warms the simulation */
    pin(index: number, x: number, y: number): void;
    /** warm the simulation again (a pin moved, a drag) */
    reheat(alpha?: number): void;
    /** how many times the positions have moved so far (a step, a pin, positions from a worker) */
    moves(): number;
    /** lets the simulation go (a worker's is dropped there); optional */
    stop?(): void;
}

/** Makes a simulation of a graph: in the page (`createForceSimulation`) or in a worker. */
export type ForceSimulationFactory = (
    size: number,
    links: { readonly source: Float64Array; readonly target: Float64Array },
    options?: ForceOptions,
) => ForceSimulation;

interface Cell {
    x0: number;
    y0: number;
    size: number;
    mass: number;
    cx: number;
    cy: number;
    /** a leaf's body (-1: none or an inner cell) */
    body: number;
    children: (Cell | undefined)[] | undefined;
}

/** The radical inverse of `index` in `base` (the Halton sequence's term). */
function halton(index: number, base: number): number {
    let result = 0;
    let fraction = 1 / base;
    let rest = index;
    while (rest > 0) {
        result += (rest % base) * fraction;
        rest = Math.floor(rest / base);
        fraction /= base;
    }
    return result;
}

export function createForceSimulation(
    size: number,
    links: { readonly source: Float64Array; readonly target: Float64Array },
    options: ForceOptions = {},
): ForceSimulation {
    const k = options.idealLength ?? 30;
    const k2 = k * k;
    const theta2 = (options.theta ?? 0.8) ** 2;
    const ticks = Math.max(1, options.ticks ?? 300);
    /** the closest two bodies are taken to be, against a division by ~0 */
    const nearest2 = (k * 0.05) ** 2;
    const side = k * Math.sqrt(Math.max(size, 1));
    /** the first step's largest move */
    const hottest = side / 8;
    const x = new Float64Array(size);
    const y = new Float64Array(size);
    const dispX = new Float64Array(size);
    const dispY = new Float64Array(size);
    const fx = new Float64Array(size).fill(Number.NaN);
    const fy = new Float64Array(size).fill(Number.NaN);
    for (let i = 0; i < size; i++) {
        x[i] = (halton(i + 1, 2) - 0.5) * side;
        y[i] = (halton(i + 1, 3) - 0.5) * side;
    }
    const linkCount = Math.min(links.source.length, links.target.length);
    /** steps taken since the last warm-up, out of `ticks` */
    let taken = 0;
    let moved = 0;
    const heat = () => Math.max(0, 1 - taken / ticks);

    const insert = (cell: Cell, body: number, depth: number) => {
        cell.mass += 1;
        cell.cx += x[body] as number;
        cell.cy += y[body] as number;
        if (!cell.children && cell.body < 0) {
            cell.body = body;
            return;
        }
        const half = cell.size / 2;
        if (!cell.children) {
            // a leaf splits, unless its bodies sit on one point (they stay one leaf)
            const other = cell.body;
            if (depth > 40) return;
            cell.children = [undefined, undefined, undefined, undefined];
            cell.body = -1;
            place(cell, other, half, depth);
        }
        place(cell, body, half, depth);
    };
    const place = (cell: Cell, body: number, half: number, depth: number) => {
        const right = (x[body] as number) >= cell.x0 + half ? 1 : 0;
        const down = (y[body] as number) >= cell.y0 + half ? 1 : 0;
        const slot = right + down * 2;
        const children = cell.children as (Cell | undefined)[];
        let child = children[slot];
        if (!child) {
            child = {
                x0: cell.x0 + right * half,
                y0: cell.y0 + down * half,
                size: half,
                mass: 0,
                cx: 0,
                cy: 0,
                body: -1,
                children: undefined,
            };
            children[slot] = child;
        }
        insert(child, body, depth + 1);
    };

    // k² / d away from every other body; a far cell's bodies act as one at their centre
    const repel = (root: Cell, body: number) => {
        const stack: Cell[] = [root];
        const bx = x[body] as number;
        const by = y[body] as number;
        let sumX = 0;
        let sumY = 0;
        while (stack.length > 0) {
            const cell = stack.pop() as Cell;
            let mass = cell.mass;
            if (!cell.children && cell.body === body) mass -= 1;
            if (mass <= 0) continue;
            let dx = bx - cell.cx / cell.mass;
            let dy = by - cell.cy / cell.mass;
            let d2 = dx * dx + dy * dy;
            if (cell.children && cell.size * cell.size >= theta2 * d2) {
                for (const child of cell.children) if (child) stack.push(child);
                continue;
            }
            if (d2 === 0) {
                // coincident bodies: a fixed direction per body, so they part deterministically
                const turn = body * 2.399963;
                dx = Math.cos(turn);
                dy = Math.sin(turn);
                d2 = 1;
            }
            // (dx, dy) / d · k² / d
            const scale = (mass * k2) / Math.max(d2, nearest2);
            sumX += dx * scale;
            sumY += dy * scale;
        }
        dispX[body] = (dispX[body] as number) + sumX;
        dispY[body] = (dispY[body] as number) + sumY;
    };

    function step(): boolean {
        if (taken >= ticks) return false;
        const temperature = hottest * heat();
        taken += 1;
        moved += 1;
        dispX.fill(0);
        dispY.fill(0);
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < size; i++) {
            minX = Math.min(minX, x[i] as number);
            minY = Math.min(minY, y[i] as number);
            maxX = Math.max(maxX, x[i] as number);
            maxY = Math.max(maxY, y[i] as number);
        }
        if (size > 1) {
            const root: Cell = {
                x0: minX,
                y0: minY,
                size: Math.max(maxX - minX, maxY - minY, 1) * 1.0001,
                mass: 0,
                cx: 0,
                cy: 0,
                body: -1,
                children: undefined,
            };
            for (let i = 0; i < size; i++) insert(root, i, 0);
            for (let i = 0; i < size; i++) repel(root, i);
        }
        // d² / k along every link, pulling both ends together
        for (let at = 0; at < linkCount; at++) {
            const s = links.source[at] as number;
            const t = links.target[at] as number;
            if (!(s >= 0 && s < size && t >= 0 && t < size) || s === t)
                continue;
            const dx = (x[s] as number) - (x[t] as number);
            const dy = (y[s] as number) - (y[t] as number);
            // (dx, dy) / d · d² / k
            const d = Math.sqrt(dx * dx + dy * dy);
            const pullX = (dx * d) / k;
            const pullY = (dy * d) / k;
            dispX[s] = (dispX[s] as number) - pullX;
            dispY[s] = (dispY[s] as number) - pullY;
            dispX[t] = (dispX[t] as number) + pullX;
            dispY[t] = (dispY[t] as number) + pullY;
        }
        // each free node moves along its force, at most the temperature; then recentre
        let sx = 0;
        let sy = 0;
        let free = 0;
        for (let i = 0; i < size; i++) {
            if (!Number.isNaN(fx[i] as number)) {
                x[i] = fx[i] as number;
                y[i] = fy[i] as number;
                continue;
            }
            const ddx = dispX[i] as number;
            const ddy = dispY[i] as number;
            const length = Math.sqrt(ddx * ddx + ddy * ddy);
            if (length > 0) {
                const move = Math.min(length, temperature) / length;
                x[i] = (x[i] as number) + ddx * move;
                y[i] = (y[i] as number) + ddy * move;
            }
            sx += x[i] as number;
            sy += y[i] as number;
            free += 1;
        }
        if (free > 0 && free === size) {
            sx /= free;
            sy /= free;
            for (let i = 0; i < size; i++) {
                x[i] = (x[i] as number) - sx;
                y[i] = (y[i] as number) - sy;
            }
        }
        return true;
    }

    const warm = (value: number) => {
        taken = Math.min(taken, Math.floor((1 - value) * ticks));
    };

    return Object.freeze({
        size,
        x,
        y,
        alpha: heat,
        step,
        pin(index: number, px: number, py: number) {
            if (index < 0 || index >= size) return;
            fx[index] = px;
            fy[index] = py;
            if (!Number.isNaN(px)) {
                x[index] = px;
                y[index] = py;
                moved += 1;
            }
            warm(0.3);
        },
        reheat(value = 0.3) {
            warm(value);
        },
        moves: () => moved,
    });
}
