// The geographic entry is opt-in (decisions 41, 47): the main entry reaches none of its modules,
// nor the camera's commands (the globe's and the 3D scene's).
import { describe, expect, it } from "vitest";
import * as geo from "../../src/geo.ts";
import { reachedFrom } from "../fixtures/import-graph.ts";

describe("the geo entry", () => {
    it("is not reached from the main entry", () => {
        expect(
            reachedFrom("index.ts").filter(
                (file) =>
                    file.startsWith("geo/") ||
                    file.startsWith("camera/") ||
                    file === "geo.ts",
            ),
        ).toEqual([]);
    });

    it("offers the projections, the paths, the index and the layout", () => {
        expect(Object.keys(geo).sort()).toEqual([
            "MAX_PITCH",
            "cameraOf",
            "clampCamera",
            "createCameraCommands",
            "createGeoIndex",
            "createGeoLayout",
            "createGeoPlane",
            "createProjection",
            "featureAnchors",
            "geoPath",
            "polygonsOf",
            "projectRing",
            "simplifyRing",
        ]);
    });
});
