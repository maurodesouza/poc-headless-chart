// @poc/chart/geo: the geographic family (Q8), an opt-in entry like `@poc/chart/polar` (decisions
// 41, 47): projections, GeoJSON to plane rings (holes, antimeridian and hemisphere cuts), ring
// simplification, point-in-polygon on a spatial index, and the map layout (choropleth, points
// and bubbles, flat maps and a globe). The app gives the geometry: the library ships none. The
// main entry never imports it (tests/geo/entry.test.ts).
export {
    type CameraLimits,
    cameraOf,
    clampCamera,
    createCameraCommands,
    MAX_PITCH,
} from "./camera/camera-commands.ts";
export {
    createGeoIndex,
    type GeoIndex,
    type GeoIndexOptions,
} from "./geo/create-geo-index.ts";
export {
    createGeoLayout,
    type GeoChartLayout,
    type GeoLayoutOptions,
} from "./geo/create-geo-layout.ts";
export {
    createProjection,
    type Projection,
    type ProjectionClip,
    type ProjectionKind,
    type ProjectionOptions,
} from "./geo/create-projection.ts";
export {
    type GeoFeature,
    type GeoFeatureCollection,
    type GeoGeometry,
    type GeoPosition,
    polygonsOf,
} from "./geo/geo-json.ts";
export { geoPath, projectRing } from "./geo/geo-path.ts";
export {
    createGeoPlane,
    featureAnchors,
    type GeoPlane,
} from "./geo/geo-plane.ts";
export { simplifyRing } from "./geo/simplify-ring.ts";
