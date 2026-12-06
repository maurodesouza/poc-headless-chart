// Q8, the network family in the built playground: 5 000 nodes painted on a canvas by the marks
// painter while the force simulation cools; the keyboard walks nodes and neighbours; a drag
// pins a node with one committed `node.pin`, and the app's button unpins every node.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

test.describe("graph-5k", () => {
    test("5 000 nodes on the canvas, the simulation settles and stops painting", async ({
        page,
    }) => {
        test.setTimeout(120_000);
        await page.goto(`${PLAYGROUND}/graph-5k`);
        await page.waitForFunction(
            () => window.__pocChart?.painter?.get("paint-stats") !== undefined,
        );
        const stats = await page.evaluate(() =>
            window.__pocChart?.painter?.get("paint-stats"),
        );
        // nodes and links: at least the 5 000 nodes
        expect(stats?.marks).toBeGreaterThan(5000);
        // the canvas holds drawn pixels
        const painted = await page.evaluate(() => {
            const canvas = document.querySelector(
                '[data-chart-part="marks-canvas"]',
            ) as HTMLCanvasElement;
            const pixels = canvas
                .getContext("2d")
                ?.getImageData(0, 0, canvas.width, canvas.height).data;
            let count = 0;
            for (let i = 3; pixels && i < pixels.length; i += 4 * 97)
                if ((pixels[i] ?? 0) > 0) count++;
            return count;
        });
        expect(painted).toBeGreaterThan(100);
        // it cools: the paints stop growing
        await expect
            .poll(
                async () => {
                    const before = await page.evaluate(
                        () =>
                            window.__pocChart?.painter?.get("paint-stats")
                                .paints ?? 0,
                    );
                    await page.waitForTimeout(500);
                    const after = await page.evaluate(
                        () =>
                            window.__pocChart?.painter?.get("paint-stats")
                                .paints ?? 0,
                    );
                    return after - before;
                },
                { timeout: 90_000, intervals: [1000] },
            )
            .toBe(0);
    });

    test("keyboard: nodes in order, ArrowDown to a neighbour, ArrowUp back", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/graph-5k?nodes=300`);
        const section = page.getByTestId("chart-graph");
        const region = section.getByTestId("live-region");
        await section.locator('[data-chart-part="plot"]').focus();
        await page.keyboard.press("ArrowRight");
        await expect(region).toHaveText(
            /^Node n0, community 1, \d+ links\. 1 of 300\.$/,
        );
        await page.keyboard.press("ArrowDown");
        await expect(region).toHaveText(/^Node n\d+, /);
        await expect(region).not.toHaveText(/^Node n0,/);
        await page.keyboard.press("ArrowUp");
        await expect(region).toHaveText(/^Node n0, /);
        await expect(section.getByTestId("focus-indicator")).toHaveAttribute(
            "data-index",
            "0",
        );
        // the canvas family passes axe like the SVG ones, with a node focused
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });

    test("a drag pins a node in one commit; unpin frees every node", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/graph-5k?nodes=300`);
        await page.waitForFunction(
            () => window.__pocChart?.model !== undefined,
        );
        // let it cool, then find node 0 from the layout
        await page.waitForTimeout(6000);
        const at = await page.evaluate(() => {
            const chart = window.__pocChart;
            const mark = chart?.engine
                .get("view")
                .layout?.marks.find(
                    (entry) => entry.part === "node" && entry.index === 0,
                );
            const plot = document.querySelector(
                '[data-testid="chart-graph"] [data-chart-part="plot"]',
            );
            const box = plot?.getBoundingClientRect();
            return mark && box
                ? { x: box.left + mark.x, y: box.top + mark.y }
                : null;
        });
        if (!at) throw new Error("no node 0");
        await page.evaluate(() => {
            const events: boolean[] = [];
            (window as unknown as { __pins: boolean[] }).__pins = events;
            window.__pocChart?.model?.subscribe((event) => {
                const commit = event as { command: string; transient: boolean };
                if (commit.command === "node.pin")
                    events.push(commit.transient);
            });
        });
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.mouse.move(at.x + 40, at.y + 30, { steps: 5 });
        await page.mouse.up();
        const pins = await page.evaluate(
            () => (window as unknown as { __pins: boolean[] }).__pins,
        );
        expect(pins.at(-1)).toBe(false);
        expect(pins.filter((transient) => !transient)).toHaveLength(1);
        expect(
            await page.evaluate(
                () => window.__pocChart?.model?.get("pinned").length,
            ),
        ).toBe(1);
        await page.getByTestId("unpin").click();
        expect(
            await page.evaluate(
                () => window.__pocChart?.model?.get("pinned").length,
            ),
        ).toBe(0);
    });
});
