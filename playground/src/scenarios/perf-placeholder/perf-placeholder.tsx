// The performance harness's placeholder (Epic A, #1): a requestAnimationFrame loop that moves one
// element, so `pnpm perf` has something to measure before any chart exists.
import { useEffect, useRef } from "react";
import { probe } from "../../kit/probe.ts";

export default function PerfPlaceholder() {
    const dot = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        const tick = (time: number) => {
            if (dot.current) {
                dot.current.style.transform = `translateX(${(time / 4) % 400}px)`;
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        probe.firstRender();
        return () => cancelAnimationFrame(frame);
    }, []);
    return (
        <div
            data-testid="perf-target"
            className="relative h-64 w-[480px] rounded-lg border border-line bg-soft"
        >
            <div ref={dot} className="size-6 rounded-full bg-accent" />
        </div>
    );
}
