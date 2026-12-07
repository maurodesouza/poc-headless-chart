// @poc/chart/layout: the hierarchy, flow and network families (Q8), an opt-in entry like
// `@poc/chart/polar` (decisions 41, 43): treemap, sunburst and icicle with drilling; the sankey; a
// force-directed network with pinned nodes. The main entry never imports it
// (tests/layout/entry.test.ts).
export {
    createForceSimulation,
    type ForceOptions,
    type ForceSimulation,
    type ForceSimulationFactory,
} from "./layout/force/create-force-simulation.ts";
export {
    createGraphLayout,
    type GraphLayoutOptions,
} from "./layout/force/create-graph-layout.ts";
export { nodePin, nodeUnpin } from "./layout/force/node-pin.ts";
export {
    type GraphLinkRow,
    type GraphNodeRow,
    graphData,
} from "./layout/graph/graph-data.ts";
export {
    createHierarchyLayout,
    type HierarchyLayoutOptions,
} from "./layout/hierarchy/create-hierarchy-layout.ts";
export {
    type HierarchyRow,
    type HierarchyTree,
    hierarchyData,
    hierarchyOf,
} from "./layout/hierarchy/hierarchy-data.ts";
export { hierarchyDrill } from "./layout/hierarchy/hierarchy-drill.ts";
export {
    layoutPartition,
    type PartitionCell,
} from "./layout/partition/layout-partition.ts";
export {
    createSankeyLayout,
    type SankeyChartLayout,
    type SankeyLayoutOptions,
} from "./layout/sankey/create-sankey-layout.ts";
export {
    layoutSankey,
    type SankeyGraph,
    type SankeyLink,
    type SankeyLinkInput,
    type SankeyNode,
    type SankeyOptions,
} from "./layout/sankey/layout-sankey.ts";
export {
    layoutTreemap,
    type TreemapOptions,
    type TreemapRect,
} from "./layout/treemap/layout-treemap.ts";

import { nodePin, nodeUnpin } from "./layout/force/node-pin.ts";

export { ancestorsOf } from "./layout/hierarchy/ancestors-of.ts";

import { hierarchyDrill } from "./layout/hierarchy/hierarchy-drill.ts";

/** The layout families' commands, for `createChartModel(document, { commands })`. */
export const LAYOUT_COMMANDS = Object.freeze([
    hierarchyDrill,
    nodePin,
    nodeUnpin,
]);
