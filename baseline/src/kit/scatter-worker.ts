// The worker that makes the big scatter sets (`scatter-5m`, `scatter-10m`) off the main thread,
// the same module as the playground's (`@poc/datasets`'s `serveScatter`).
import { type ScatterScope, serveScatter } from "@poc/datasets";

serveScatter(self as unknown as ScatterScope, () => performance.now());
