// The orbit camera's commands (`camera.*`): the camera is model state, so a gesture's steps are
// transient commits and its end one finished commit, and undo, the URL and an agent work on it as
// on the viewport. A scene's commands are made for its home view (`createCameraCommands(home)`):
// with no camera in the state, a turn, a zoom or a pan starts from it, and `camera.reset` returns
// to it (the state's camera is removed). A 3D scene and a globe use them.
import {
    applied,
    type CommandDefinition,
    defineCommand,
    fail,
    nextState,
} from "../commands/define-command.ts";
import type { Camera, ChartState } from "../model/chart-types.ts";
import { cameraSchema } from "../schema/chart-schema.ts";

/** The pitch's bound (the schema's): just short of looking straight down or up. */
export const MAX_PITCH = 1.5;

export interface CameraLimits {
    /** the closest and farthest distance (default a tenth and ten times the home's) */
    readonly minDistance?: number;
    readonly maxDistance?: number;
}

const vectorSchema = {
    type: "array",
    prefixItems: [{ type: "number" }, { type: "number" }, { type: "number" }],
    items: false,
    minItems: 3,
} as const;

/** A camera with its pitch and distance inside their bounds. */
export function clampCamera(
    camera: Camera,
    minDistance: number,
    maxDistance: number,
): Camera {
    return Object.freeze({
        yaw: camera.yaw,
        pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch)),
        distance: Math.max(minDistance, Math.min(maxDistance, camera.distance)),
        target: Object.freeze([
            ...camera.target,
        ]) as unknown as Camera["target"],
    });
}

/** The camera a state shows: its own, or the home view. */
export function cameraOf(state: ChartState, home: Camera): Camera {
    return state.camera ?? home;
}

/** The `camera.*` commands of a scene whose home view is `home`. */
export function createCameraCommands(
    home: Camera,
    limits: CameraLimits = {},
): readonly CommandDefinition[] {
    const minDistance = limits.minDistance ?? home.distance / 10;
    const maxDistance = limits.maxDistance ?? home.distance * 10;
    const put = (state: ChartState, camera: Camera) => {
        const next = clampCamera(camera, minDistance, maxDistance);
        return applied(next, nextState(state, { camera: next }));
    };
    const finite = (...values: number[]) =>
        values.every((value) => Number.isFinite(value));

    const cameraSet = defineCommand({
        name: "camera.set",
        description:
            "Place the orbit camera: yaw and pitch (radians), distance, target. The pitch and distance are kept inside the scene's bounds.",
        payloadSchema: cameraSchema,
        resultSchema: cameraSchema,
        reduce: (state, payload) =>
            finite(
                payload.yaw,
                payload.pitch,
                payload.distance,
                ...payload.target,
            )
                ? put(state, payload as Camera)
                : fail(
                      "invalid_payload",
                      "The camera's values must be finite",
                      "/yaw",
                  ),
    });
    const cameraOrbit = defineCommand({
        name: "camera.orbit",
        description:
            "Turn the camera around its target by a yaw and a pitch (radians, added to the current ones).",
        payloadSchema: {
            type: "object",
            properties: { yaw: { type: "number" }, pitch: { type: "number" } },
            additionalProperties: false,
        },
        resultSchema: cameraSchema,
        reduce: (state, payload) => {
            const current = cameraOf(state, home);
            const yaw = current.yaw + (payload.yaw ?? 0);
            const pitch = current.pitch + (payload.pitch ?? 0);
            if (!finite(yaw, pitch))
                return fail(
                    "invalid_payload",
                    "The angles must be finite",
                    "/yaw",
                );
            return put(state, { ...current, yaw, pitch });
        },
    });
    const cameraZoom = defineCommand({
        name: "camera.zoom",
        description:
            "Move the camera towards its target (factor < 1) or away (factor > 1), inside the scene's bounds.",
        payloadSchema: {
            type: "object",
            properties: { factor: { type: "number", exclusiveMinimum: 0 } },
            required: ["factor"],
            additionalProperties: false,
        },
        resultSchema: cameraSchema,
        reduce: (state, payload) => {
            if (!(payload.factor > 0) || !Number.isFinite(payload.factor))
                return fail(
                    "invalid_payload",
                    "The factor must be positive",
                    "/factor",
                );
            const current = cameraOf(state, home);
            return put(state, {
                ...current,
                distance: current.distance * payload.factor,
            });
        },
    });
    const cameraPan = defineCommand({
        name: "camera.pan",
        description:
            "Move the camera's target by a vector of the scene's units.",
        payloadSchema: {
            type: "object",
            properties: { by: vectorSchema },
            required: ["by"],
            additionalProperties: false,
        },
        resultSchema: cameraSchema,
        reduce: (state, payload) => {
            if (!finite(...payload.by))
                return fail(
                    "invalid_payload",
                    "The vector must be finite",
                    "/by",
                );
            const current = cameraOf(state, home);
            const [x, y, z] = current.target;
            return put(state, {
                ...current,
                target: [
                    x + payload.by[0],
                    y + payload.by[1],
                    z + payload.by[2],
                ],
            });
        },
    });
    const cameraReset = defineCommand({
        name: "camera.reset",
        description: "Return the camera to the scene's home view.",
        payloadSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
        },
        resultSchema: { oneOf: [cameraSchema, { type: "null" }] },
        reduce: (state) => {
            if (!state.camera) return applied(null, state);
            const { camera: _removed, ...rest } = state;
            return applied(null, Object.freeze({ ...rest }) as ChartState);
        },
    });
    return Object.freeze([
        cameraSet,
        cameraOrbit,
        cameraZoom,
        cameraPan,
        cameraReset,
    ] as unknown as CommandDefinition[]);
}
