import type { ChartHost, Size } from "../../src/engine/chart-host.ts";

/** A host whose frames and timers run only when the test says so. */
export function createFakeHost() {
    let time = 0;
    let nextId = 1;
    const frames = new Map<number, (time: number) => void>();
    const timers = new Map<number, { at: number; callback: () => void }>();
    let sizeCallback: ((size: Size) => void) | undefined;
    const host: ChartHost = {
        requestFrame: (callback) => {
            const id = nextId++;
            frames.set(id, callback);
            return id;
        },
        cancelFrame: (id) => {
            frames.delete(id);
        },
        setTimer: (callback, ms) => {
            const id = nextId++;
            timers.set(id, { at: time + ms, callback });
            return id;
        },
        clearTimer: (id) => {
            timers.delete(id);
        },
        now: () => time,
        observeSize: (_element, callback) => {
            sizeCallback = callback;
            callback({ width: 1000, height: 400 });
            return () => {
                sizeCallback = undefined;
            };
        },
    };
    return {
        host,
        /** runs the pending frames */
        frame() {
            const pending = [...frames.values()];
            frames.clear();
            for (const callback of pending) callback(time);
        },
        /** moves the clock, running due timers */
        advance(ms: number) {
            const target = time + ms;
            for (;;) {
                const due = [...timers.entries()]
                    .filter(([, timer]) => timer.at <= target)
                    .sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                timers.delete(due[0]);
                time = due[1].at;
                due[1].callback();
            }
            time = target;
        },
        resize(size: Size) {
            sizeCallback?.(size);
        },
    };
}

/** An element stand-in for Node: events, a box at (0, 0) and a style. */
export class FakeElement extends EventTarget {
    readonly style = new Map<string, string>();
    readonly captured = new Set<number>();

    getBoundingClientRect() {
        return { left: 0, top: 0, width: 1000, height: 400 };
    }

    setPointerCapture(id: number) {
        this.captured.add(id);
    }

    releasePointerCapture(id: number) {
        this.captured.delete(id);
    }

    get styleObject() {
        return this.style;
    }
}

/** Patches FakeElement's style to the CSSStyleDeclaration methods the engine calls. */
export function fakeElement(): FakeElement & Element {
    const element = new FakeElement();
    Object.defineProperty(element, "style", {
        value: {
            values: new Map<string, string>(),
            setProperty(name: string, value: string) {
                this.values.set(name, value);
            },
            removeProperty(name: string) {
                this.values.delete(name);
            },
            getPropertyValue(name: string) {
                return this.values.get(name) ?? "";
            },
        },
    });
    return element as unknown as FakeElement & Element;
}

/** A pointer or wheel event for Node (which has no PointerEvent or WheelEvent). */
export function input(type: string, fields: Record<string, unknown>): Event {
    return Object.assign(new Event(type, { cancelable: true }), {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        clientX: 0,
        clientY: 0,
        deltaY: 0,
        deltaMode: 0,
        ...fields,
    });
}
