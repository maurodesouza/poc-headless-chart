// The orbit camera's projection: the model's `Camera` (yaw, pitch, distance, target) to a
// perspective view of the scene's unit cube, in a rectangle of the page. The same matrix goes to
// the WebGL scene (a uniform) and to the marks, guides and hover (projected on the CPU), so the
// SVG overlay, the focus and the pointer meet the pixels the GPU drew.
import type { Camera } from "../../model/chart-types.ts";

export interface CameraFrame {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface CameraOptions {
    /** the vertical field of view, radians (default 40°) */
    readonly fov?: number;
    readonly near?: number;
    readonly far?: number;
}

export interface SceneCamera {
    readonly camera: Camera;
    /** clip space from the scene, column-major (a WebGL uniform as it is) */
    readonly matrix: Float32Array;
    /** the eye's position in the scene */
    readonly eye: readonly [number, number, number];
    /** a scene position to the frame's pixels and its depth (-1 near, 1 far), or null behind */
    project(x: number, y: number, z: number): [number, number, number] | null;
    /** the distance from the eye to a scene position (draw far marks first) */
    depthOf(x: number, y: number, z: number): number;
}

const cross = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const normalize = (
    v: readonly [number, number, number],
): [number, number, number] => {
    const length = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
};

/** The eye of an orbit camera: on a sphere around the target (y up). */
export function eyeOf(camera: Camera): [number, number, number] {
    const { yaw, pitch, distance, target } = camera;
    return [
        target[0] + distance * Math.cos(pitch) * Math.sin(yaw),
        target[1] + distance * Math.sin(pitch),
        target[2] + distance * Math.cos(pitch) * Math.cos(yaw),
    ];
}

/** A camera's projection in a frame. */
export function createCamera(
    camera: Camera,
    frame: CameraFrame,
    options: CameraOptions = {},
): SceneCamera {
    const fov = options.fov ?? (40 * Math.PI) / 180;
    const near = options.near ?? 0.05;
    const far = options.far ?? 100;
    const eye = eyeOf(camera);
    const forward = normalize([
        camera.target[0] - eye[0],
        camera.target[1] - eye[1],
        camera.target[2] - eye[2],
    ]);
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    // view: world to camera (right, up, -forward), then the perspective
    // biome-ignore format: a matrix reads as its four columns
    const view = [
        right[0], up[0], -forward[0], 0,
        right[1], up[1], -forward[1], 0,
        right[2], up[2], -forward[2], 0,
        -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]),
        -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]),
        forward[0] * eye[0] + forward[1] * eye[1] + forward[2] * eye[2],
        1,
    ];
    // an empty frame (before the first measure) draws nothing, but never NaN
    const aspect =
        frame.width > 0 && frame.height > 0 ? frame.width / frame.height : 1;
    const f = 1 / Math.tan(fov / 2);
    // biome-ignore format: a matrix reads as its four columns
    const perspective = [
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) / (near - far), -1,
        0, 0, (2 * far * near) / (near - far), 0,
    ];
    const matrix = new Float32Array(16);
    const m = new Float64Array(16);
    for (let column = 0; column < 4; column++) {
        for (let row = 0; row < 4; row++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) {
                sum +=
                    (perspective[k * 4 + row] as number) *
                    (view[column * 4 + k] as number);
            }
            m[column * 4 + row] = sum;
            matrix[column * 4 + row] = sum;
        }
    }
    return {
        camera,
        matrix,
        eye,
        project(x: number, y: number, z: number) {
            const w =
                (m[3] as number) * x +
                (m[7] as number) * y +
                (m[11] as number) * z +
                (m[15] as number);
            if (!(w > near * 0.5)) return null;
            const cx =
                (m[0] as number) * x +
                (m[4] as number) * y +
                (m[8] as number) * z +
                (m[12] as number);
            const cy =
                (m[1] as number) * x +
                (m[5] as number) * y +
                (m[9] as number) * z +
                (m[13] as number);
            const cz =
                (m[2] as number) * x +
                (m[6] as number) * y +
                (m[10] as number) * z +
                (m[14] as number);
            return [
                frame.x + ((cx / w + 1) / 2) * frame.width,
                frame.y + ((1 - cy / w) / 2) * frame.height,
                cz / w,
            ];
        },
        depthOf: (x, y, z) => Math.hypot(x - eye[0], y - eye[1], z - eye[2]),
    };
}
