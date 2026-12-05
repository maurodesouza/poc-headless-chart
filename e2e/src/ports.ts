/** The preview ports of the apps under test (playwright.config.ts serves both). */
export const PORTS = {
    playground: 5310,
    baseline: 5320,
} as const;

export const PLAYGROUND = `http://localhost:${PORTS.playground}`;
export const BASELINE = `http://localhost:${PORTS.baseline}`;
