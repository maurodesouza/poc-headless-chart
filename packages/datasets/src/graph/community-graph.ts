// A seeded graph of communities: nodes in groups, most links inside a group, a few between
// groups, every node linked at least once. For the network scenarios and their measurements.
import { random } from "../random/random.ts";

export interface CommunityGraph {
    readonly nodes: readonly {
        readonly id: string;
        readonly group: number;
        readonly value: number;
    }[];
    readonly links: readonly {
        readonly source: string;
        readonly target: string;
    }[];
}

export interface CommunityGraphOptions {
    readonly seed?: number;
    readonly nodes?: number;
    readonly groups?: number;
    /** links per node, on average (default 1.5) */
    readonly density?: number;
}

export function communityGraph(
    options: CommunityGraphOptions = {},
): CommunityGraph {
    const rng = random.create(options.seed ?? 11);
    const count = options.nodes ?? 200;
    const groups = Math.max(1, options.groups ?? 8);
    const density = options.density ?? 1.5;
    const nodes = Array.from({ length: count }, (_, index) => ({
        id: `n${index}`,
        group: index % groups,
        value: 1 + Math.floor(rng.next() * 9),
    }));
    const links: { source: string; target: string }[] = [];
    // a spanning chain per group, then random links (90% inside a group)
    for (let index = groups; index < count; index++) {
        links.push({ source: `n${index - groups}`, target: `n${index}` });
    }
    const extra = Math.max(0, Math.round(count * density) - links.length);
    for (let i = 0; i < extra; i++) {
        const a = Math.floor(rng.next() * count);
        let b: number;
        if (rng.next() < 0.9) {
            const step =
                1 +
                Math.floor(
                    rng.next() * Math.max(1, Math.floor(count / groups) - 1),
                );
            b = (a + step * groups) % count;
        } else {
            b = Math.floor(rng.next() * count);
        }
        if (a !== b) links.push({ source: `n${a}`, target: `n${b}` });
    }
    return { nodes, links };
}
