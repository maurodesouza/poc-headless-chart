import { describe, expect, it } from "vitest";
import { createProjection } from "../../src/geo/create-projection.ts";

const RAD = Math.PI / 180;

/** a lon/lat cell's area on the plane, by the shoelace over its sampled outline */
function cellArea(
    kind: "equal-earth" | "equirectangular",
    lon: number,
    lat: number,
    size: number,
) {
    const projection = createProjection(kind);
    const points: [number, number][] = [];
    const edge = (from: [number, number], to: [number, number]) => {
        for (let i = 0; i < 20; i++) {
            const t = i / 20;
            points.push(
                projection.project(
                    from[0] + (to[0] - from[0]) * t,
                    from[1] + (to[1] - from[1]) * t,
                ) as [number, number],
            );
        }
    };
    edge([lon, lat], [lon + size, lat]);
    edge([lon + size, lat], [lon + size, lat + size]);
    edge([lon + size, lat + size], [lon, lat + size]);
    edge([lon, lat + size], [lon, lat]);
    let area = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i] as [number, number];
        const [xj, yj] = points[j] as [number, number];
        area += xj * yi - xi * yj;
    }
    return Math.abs(area) / 2;
}

describe("projections", () => {
    it("equirectangular: degrees to radians, and back", () => {
        const projection = createProjection("equirectangular");
        const [x, y] = projection.project(90, 45) as [number, number];
        expect(x).toBeCloseTo(Math.PI / 2, 12);
        expect(y).toBeCloseTo(Math.PI / 4, 12);
        expect(projection.invert(Math.PI / 2, Math.PI / 4)?.[0]).toBeCloseTo(
            90,
            9,
        );
        expect(projection.invert(4, 0)).toBeNull();
        expect(projection.clip).toBe("antimeridian");
    });

    it("mercator: the conformal latitude, clamped to the square world", () => {
        const projection = createProjection("mercator");
        expect(projection.project(0, 45)?.[1]).toBeCloseTo(
            Math.log(Math.tan((67.5 * Math.PI) / 180)),
            9,
        );
        expect(projection.project(0, 89.9)?.[1]).toBeCloseTo(Math.PI, 9);
        const [lon, lat] = projection.invert(
            ...(projection.project(-73, 40.7) as [number, number]),
        ) as [number, number];
        expect(lon).toBeCloseTo(-73, 9);
        expect(lat).toBeCloseTo(40.7, 9);
    });

    it("equal earth: round trips, and keeps areas (cells of equal sphere area match)", () => {
        const projection = createProjection("equal-earth");
        const [x0, y0, x1, y1] = projection.bounds;
        expect(x1).toBeCloseTo(2.7066, 3);
        expect(x0).toBe(-x1);
        expect(y1).toBeCloseTo(1.3173, 3);
        expect(y0).toBe(-y1);
        const [lon, lat] = projection.invert(
            ...(projection.project(120, -35) as [number, number]),
        ) as [number, number];
        expect(lon).toBeCloseTo(120, 6);
        expect(lat).toBeCloseTo(-35, 6);
        // a cell's sphere area is size·(sin φ1 − sin φ0): equal-area keeps the ratio
        const sphere = (lat0: number) =>
            Math.sin((lat0 + 10) * RAD) - Math.sin(lat0 * RAD);
        const ratio =
            cellArea("equal-earth", 0, 60, 10) /
            cellArea("equal-earth", 0, 0, 10);
        expect(ratio).toBeCloseTo(sphere(60) / sphere(0), 2);
        // the plate carrée does not
        const flat =
            cellArea("equirectangular", 0, 60, 10) /
            cellArea("equirectangular", 0, 0, 10);
        expect(flat).toBeCloseTo(1, 6);
    });

    it("orthographic: the near hemisphere on the unit disc, the far one hidden", () => {
        const globe = createProjection("orthographic");
        expect(globe.project(0, 0)).toEqual([0, 0]);
        expect(globe.project(90, 0)?.[0]).toBeCloseTo(1, 9);
        expect(globe.project(180, 0)).toBeNull();
        expect(globe.invert(1.2, 0)).toBeNull();
        const turned = createProjection("orthographic", { rotate: [100, 40] });
        const [x, y] = turned.project(100, 40) as [number, number];
        expect(x).toBeCloseTo(0, 9);
        expect(y).toBeCloseTo(0, 9);
        const [lon, lat] = turned.invert(0.3, -0.2) as [number, number];
        const back = turned.project(lon, lat) as [number, number];
        expect(back[0]).toBeCloseTo(0.3, 9);
        expect(back[1]).toBeCloseTo(-0.2, 9);
        expect(turned.clip).toBe("hemisphere");
    });

    it("a flat map's rotation moves its centre and its cut", () => {
        const pacific = createProjection("equirectangular", {
            rotate: [150, 0],
        });
        expect(pacific.project(150, 0)?.[0]).toBeCloseTo(0, 9);
        expect(Math.abs(pacific.project(-30, 0)?.[0] as number)).toBeCloseTo(
            Math.PI,
            9,
        );
        expect(pacific.invert(0, 0)?.[0]).toBeCloseTo(150, 9);
        expect(pacific.project(Number.NaN, 0)).toBeNull();
    });
});
