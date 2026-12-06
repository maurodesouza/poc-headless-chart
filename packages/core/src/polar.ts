// @poc/chart/polar: the polar family (Q8), an opt-in entry like `@poc/chart/canvas` (decision
// 41): pie, donut, radar, gauge, polar bars and rose. The main entry never imports it
// (tests/polar/entry.test.ts).
export {
    createPolar,
    type PolarCoordinates,
    type PolarOptions,
} from "./coord/create-polar.ts";
export {
    createPolarLayout,
    type PolarLayoutOptions,
} from "./polar/create-polar-layout.ts";
export { sliceExplode } from "./polar/slice-explode.ts";

import { sliceExplode } from "./polar/slice-explode.ts";

/** The polar family's commands, for `createChartModel(document, { commands })`. */
export const POLAR_COMMANDS = Object.freeze([sliceExplode]);
