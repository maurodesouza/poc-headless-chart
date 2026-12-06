// The primitive contract (AGENTS.md rule 3) on the Q8 families: every element the adapter
// renders for a layout's marks and guides carries `data-chart-part`, writes no text and no
// accessible name, and its inline style holds only structural properties. The galleries add no
// cosmetic inline style through the parts.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

const STRUCTURAL = [
    "position",
    "inset",
    "top",
    "right",
    "bottom",
    "left",
    "width",
    "height",
    "overflow",
    "overflow-x",
    "overflow-y",
    "touch-action",
    "transform",
    "pointer-events",
];

async function expectBare(root: Locator) {
    const unmarked = await root.evaluate((element) =>
        [element, ...element.querySelectorAll("*")]
            .filter((node) => !node.hasAttribute("data-chart-part"))
            .map((node) => node.outerHTML.slice(0, 80)),
    );
    expect(unmarked).toEqual([]);
    expect(await root.textContent()).toBe("");
    await expect(
        root.locator(
            "[aria-label], [aria-labelledby], [aria-roledescription], [title], title, desc",
        ),
    ).toHaveCount(0);
    await expect(root.locator("[class]")).toHaveCount(0);
    const styles = await root.evaluate((element) =>
        [element, ...element.querySelectorAll("*")].flatMap((node) => [
            ...((node as HTMLElement).style ?? []),
        ]),
    );
    expect(styles.filter((name) => !STRUCTURAL.includes(name))).toEqual([]);
}

async function bare(page: Page, family: string) {
    const root = page
        .getByTestId(`contract-${family}`)
        .locator('[data-chart-part="root"]');
    await expect(
        root.locator('[data-chart-part="mark"]').first(),
    ).toBeAttached();
    return root;
}

test.describe("the families' contract", () => {
    test("polar: marks, guides, the selection, focus and live region, bare", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/contract-families`);
        const root = await bare(page, "polar");
        await expect(root.locator('[data-chart-part="guide"]')).not.toHaveCount(
            0,
        );
        const plot = root.locator('[data-chart-part="plot"]');
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        await expect(
            root.locator('[data-chart-part="focus-indicator"]'),
        ).toBeAttached();
        await expect(
            root
                .locator('[data-chart-part="marks"] >> nth=1')
                .locator('[data-chart-part="mark"]'),
        ).toHaveCount(1);
        await expectBare(root);
    });

    for (const family of [
        "hierarchy",
        "sankey",
        "network",
        "stats",
        "geo",
        "3d",
    ]) {
        test(`${family}: marks, the selection, focus and live region, bare`, async ({
            page,
        }) => {
            await page.goto(`${PLAYGROUND}/contract-families`);
            const root = await bare(page, family);
            const plot = root.locator('[data-chart-part="plot"]');
            await plot.focus();
            await page.keyboard.press(
                family === "sankey" ? "ArrowDown" : "ArrowRight",
            );
            await page.keyboard.press("Enter");
            await expect(
                root.locator('[data-chart-part="focus-indicator"]'),
            ).toBeAttached();
            await expect(
                root
                    .locator('[data-chart-part="marks"] >> nth=1')
                    .locator('[data-chart-part="mark"]'),
            ).toHaveCount(1);
            await expectBare(root);
        });
    }

    for (const scenario of [
        "polar-gallery",
        "hierarchy-gallery",
        "sankey",
        "graph-5k?nodes=300",
        "stats-gallery",
        "candles-1m",
        "heatmap-gallery",
        "world-choropleth",
        "map-points-100k?points=2000",
        "globe",
        "scatter-3d",
        "surface-3d",
    ]) {
        test(`${scenario}: styled through className and data-* only`, async ({
            page,
        }) => {
            await page.goto(`${PLAYGROUND}/${scenario}`);
            const roots = page.locator('[data-chart-part="root"]');
            await expect(
                // a canvas or WebGL family draws its marks off the DOM: wait for its plot's parts
                roots
                    .first()
                    .locator(
                        '[data-chart-part="mark"], [data-chart-part="guide"], [data-chart-part="axis-tick"], [data-chart-part="plot"]',
                    )
                    .first(),
            ).toBeAttached();
            for (const root of await roots.all()) {
                const styles = await root.evaluate((element) =>
                    [...element.querySelectorAll("[data-chart-part]")].flatMap(
                        (node) => [...((node as HTMLElement).style ?? [])],
                    ),
                );
                expect(
                    styles.filter((name) => !STRUCTURAL.includes(name)),
                ).toEqual([]);
            }
        });
    }
});
