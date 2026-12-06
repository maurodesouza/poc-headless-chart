// A force-directed simulation: nodes repel each other (an inverse-distance charge, summed with a
// Barnes-Hut quadtree so a step is n log n), links pull their ends towards a rest length, a weak
// pull keeps the graph centred, and the velocities decay. Its heat (`alpha`) cools each step and
// the simulation stops when it is cold; pinning a node fixes it and warms the graph again.
// Written from the method's public description (Fruchterman-Reingold forces, the Barnes-Hut
// approximation, the force-layout docs of ECharts and d3); nothing copied (AGENTS.md rule 6).
// Deterministic: the start is a phyllotaxis spiral, not random.

export interface ForceOptions {
    /** the charge between two nodes; negative repels (default -30) */
    readonly charge?: number;
    /** a link's rest length (default 30) */
    readonly linkDistance?: number;
    /** Barnes-Hut accuracy: a cell is one body when its size over its distance is below (default 0.9) */
    readonly theta?: number;
    /** the share of velocity kept each step (default 0.6) */
    readonly velocityKeep?: number;
    /** steps from hot to cold (default 300) */
    readonly ticks?: number;
}

export interface ForceSimulation {
    readonly size: number;
    /** positions, in the simulation's space (centred on 0) */
    readonly x: Float64Array;
    readonly y: Float64Array;
    alpha(): number;
    /** one step; false once cold */
    step(): boolean;
    /** fix a node at a position (NaN, NaN frees it); warms the simulation */
    pin(index: number, x: number, y: number): void;
    /** warm the simulation again (a pin moved, a drag) */
    reheat(alpha?: number): void;
}

const ALPHA_MIN = 0.001;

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

export function createForceSimulation(
    size: number,
    links: { readonly source: Float64Array; readonly target: Float64Array },
    options: ForceOptions = {},
): ForceSimulation {
    const charge = options.charge ?? -30;
    const distance = options.linkDistance ?? 30;
    const theta2 = (options.theta ?? 0.9) ** 2;
    const keep = options.velocityKeep ?? 0.6;
    const decay = 1 - ALPHA_MIN ** (1 / (options.ticks ?? 300));
    const x = new Float64Array(size);
    const y = new Float64Array(size);
    const vx = new Float64Array(size);
    const vy = new Float64Array(size);
    const fx = new Float64Array(size).fill(Number.NaN);
    const fy = new Float64Array(size).fill(Number.NaN);
    const angle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < size; i++) {
        const radius = 10 * Math.sqrt(0.5 + i);
        x[i] = radius * Math.cos(i * angle);
        y[i] = radius * Math.sin(i * angle);
    }
    const linkCount = Math.min(links.source.length, links.target.length);
    const degree = new Int32Array(size);
    for (let at = 0; at < linkCount; at++) {
        const s = links.source[at] as number;
        const t = links.target[at] as number;
        if (s >= 0 && s < size && t >= 0 && t < size && s !== t) {
            degree[s] = (degree[s] as number) + 1;
            degree[t] = (degree[t] as number) + 1;
        }
    }
    let alpha = 1;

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

    const repel = (root: Cell, body: number) => {
        const stack: Cell[] = [root];
        const bx = x[body] as number;
        const by = y[body] as number;
        while (stack.length > 0) {
            const cell = stack.pop() as Cell;
            if (
                cell.mass === 0 ||
                (cell.body === body && !cell.children && cell.mass === 1)
            )
                continue;
            const mx = cell.cx / cell.mass;
            const my = cell.cy / cell.mass;
            let dx = mx - bx;
            let dy = my - by;
            let d2 = dx * dx + dy * dy;
            if (cell.children && (cell.size * cell.size) / d2 >= theta2) {
                for (const child of cell.children) if (child) stack.push(child);
                continue;
            }
            // one body, or a far cell taken as one; coincident bodies get a fixed nudge
            let mass = cell.mass;
            if (!cell.children && cell.body === body) mass -= 1;
            if (mass <= 0) continue;
            if (d2 === 0) {
                dx = ((body % 7) - 2.5) * 1e-3;
                dy = ((body % 5) - 2) * 1e-3;
                d2 = dx * dx + dy * dy;
            }
            if (d2 < 1) d2 = Math.sqrt(d2);
            const strength = (charge * alpha * mass) / d2;
            vx[body] = (vx[body] as number) + dx * strength;
            vy[body] = (vy[body] as number) + dy * strength;
        }
    };

    function step(): boolean {
        if (alpha < ALPHA_MIN) return false;
        alpha += (0 - alpha) * decay;
        // links: springs towards the rest length, the lighter end moving more
        for (let at = 0; at < linkCount; at++) {
            const s = links.source[at] as number;
            const t = links.target[at] as number;
            if (!(s >= 0 && s < size && t >= 0 && t < size) || s === t)
                continue;
            let dx =
                (x[t] as number) +
                (vx[t] as number) -
                (x[s] as number) -
                (vx[s] as number);
            let dy =
                (y[t] as number) +
                (vy[t] as number) -
                (y[s] as number) -
                (vy[s] as number);
            let d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
            const strength =
                1 / Math.min(degree[s] as number, degree[t] as number);
            d = ((d - distance) / d) * alpha * strength;
            dx *= d;
            dy *= d;
            const ds = degree[s] as number;
            const dt = degree[t] as number;
            const bias = ds / (ds + dt);
            vx[t] = (vx[t] as number) - dx * bias;
            vy[t] = (vy[t] as number) - dy * bias;
            vx[s] = (vx[s] as number) + dx * (1 - bias);
            vy[s] = (vy[s] as number) + dy * (1 - bias);
        }
        // charge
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
            const side = Math.max(maxX - minX, maxY - minY, 1) * 1.0001;
            const root: Cell = {
                x0: minX,
                y0: minY,
                size: side,
                mass: 0,
                cx: 0,
                cy: 0,
                body: -1,
                children: undefined,
            };
            for (let i = 0; i < size; i++) insert(root, i, 0);
            for (let i = 0; i < size; i++) repel(root, i);
        }
        // move, keep the centre, fix the pinned
        let sx = 0;
        let sy = 0;
        for (let i = 0; i < size; i++) {
            if (Number.isNaN(fx[i] as number)) {
                vx[i] = (vx[i] as number) * keep;
                vy[i] = (vy[i] as number) * keep;
                x[i] = (x[i] as number) + (vx[i] as number);
                y[i] = (y[i] as number) + (vy[i] as number);
            } else {
                x[i] = fx[i] as number;
                y[i] = fy[i] as number;
                vx[i] = 0;
                vy[i] = 0;
            }
            sx += x[i] as number;
            sy += y[i] as number;
        }
        if (size > 0) {
            sx /= size;
            sy /= size;
            for (let i = 0; i < size; i++) {
                if (!Number.isNaN(fx[i] as number)) continue;
                x[i] = (x[i] as number) - sx;
                y[i] = (y[i] as number) - sy;
            }
        }
        return true;
    }

    return Object.freeze({
        size,
        x,
        y,
        alpha: () => alpha,
        step,
        pin(index: number, px: number, py: number) {
            if (index < 0 || index >= size) return;
            fx[index] = px;
            fy[index] = py;
            if (!Number.isNaN(px)) {
                x[index] = px;
                y[index] = py;
            }
            alpha = Math.max(alpha, 0.3);
        },
        reheat(value = 0.3) {
            alpha = Math.max(alpha, value);
        },
    });
}
