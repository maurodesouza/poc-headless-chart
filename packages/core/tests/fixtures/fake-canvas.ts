import type { CanvasHost, TokenSource } from "../../src/canvas/canvas-host.ts";
import type { PainterCanvas } from "../../src/canvas/create-canvas-painter.ts";

/** One call on the fake context, with the style it was made under. */
export interface ContextCall {
    readonly name: string;
    readonly args: readonly unknown[];
    readonly fillStyle: unknown;
    readonly strokeStyle: unknown;
    readonly globalAlpha: number;
    readonly lineWidth: number;
}

/** A 2D context stand-in that records every call and keeps the style state with save/restore. */
export function fakeContext(options: { pixels?: boolean } = {}) {
    const calls: ContextCall[] = [];
    const stack: Record<string, unknown>[] = [];
    const state: Record<string, unknown> = {
        fillStyle: "#000",
        strokeStyle: "#000",
        globalAlpha: 1,
        lineWidth: 1,
        lineJoin: "miter",
        lineCap: "butt",
    };
    const record =
        (name: string) =>
        (...args: unknown[]) => {
            calls.push({
                name,
                args,
                fillStyle: state.fillStyle,
                strokeStyle: state.strokeStyle,
                globalAlpha: state.globalAlpha as number,
                lineWidth: state.lineWidth as number,
            });
        };
    const context = new Proxy(state, {
        get(target, key: string) {
            if (key === "save") return () => stack.push({ ...target });
            if (key === "restore")
                return () => Object.assign(target, stack.pop() ?? {});
            if (key in target) return target[key];
            if (key === "createImageData" && options.pixels) {
                return (width: number, height: number) => {
                    record(key)(width, height);
                    return {
                        width,
                        height,
                        data: new Uint8ClampedArray(width * height * 4),
                    };
                };
            }
            return record(key);
        },
        set(target, key: string, value) {
            target[key] = value;
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;
    return {
        context,
        calls,
        /** the calls named `name` */
        named: (name: string) => calls.filter((call) => call.name === name),
        clear: () => {
            calls.length = 0;
        },
    };
}

/** A canvas stand-in for Node: its size attributes and the fake context. */
export function fakeCanvas(options: { pixels?: boolean } = {}) {
    const recorder = fakeContext(options);
    const canvas = Object.assign(new EventTarget(), {
        width: 300,
        height: 150,
        getContext: () => recorder.context,
    }) as unknown as PainterCanvas;
    return { canvas, ...recorder };
}

/** A style whose custom properties the test sets. */
export function fakeStyle(values: Record<string, string>): TokenSource {
    return { getPropertyValue: (name) => values[name] ?? "" };
}

/** A canvas host whose frames, pixel ratio and theme the test drives. */
export function fakeCanvasHost(style: Record<string, string> = {}) {
    let ratio = 1;
    let nextId = 1;
    const frames = new Map<number, (time: number) => void>();
    const ratioListeners = new Set<() => void>();
    const themeListeners = new Set<() => void>();
    let reads = 0;
    const host: CanvasHost = {
        requestFrame: (callback) => {
            const id = nextId++;
            frames.set(id, callback);
            return id;
        },
        cancelFrame: (id) => {
            frames.delete(id);
        },
        now: () => 0,
        pixelRatio: () => ratio,
        observePixelRatio: (callback) => {
            ratioListeners.add(callback);
            return () => ratioListeners.delete(callback);
        },
        observeTheme: (callback) => {
            themeListeners.add(callback);
            return () => themeListeners.delete(callback);
        },
        readStyle: () => {
            reads++;
            return fakeStyle(style);
        },
    };
    return {
        host,
        style,
        /** how many times the computed style was read */
        reads: () => reads,
        frame() {
            const pending = [...frames.values()];
            frames.clear();
            for (const callback of pending) callback(0);
        },
        pendingFrames: () => frames.size,
        setRatio(next: number) {
            ratio = next;
            for (const listener of [...ratioListeners]) listener();
        },
        changeTheme(values: Record<string, string>) {
            Object.assign(style, values);
            for (const listener of [...themeListeners]) listener();
        },
        listeners: () => ratioListeners.size + themeListeners.size,
    };
}
