// The primitive contract (AGENTS.md rule 3) on the built playground: every element the adapter
// renders carries `data-chart-part`, writes no text and no accessible name, and its inline style
// holds only structural properties. The Q6 scenarios add no cosmetic inline style of their own.
import { expect, type Locator, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

/** The inline style properties the adapter and the core may write. */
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

/** Every inline style property written under `root`. */
function inlineStyles(root: Locator) {
    return root.evaluate((element) =>
        [element, ...element.querySelectorAll("*")].flatMap((node) => {
            const style = (node as HTMLElement).style;
            return style ? [...style].map((name) => name) : [];
        }),
    );
}

test.describe("the primitive contract", () => {
    test("bare parts: data-chart-part everywhere, no text, no name, structural style only", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/contract-bare`);
        const root = page
            .getByTestId("contract")
            .locator('[data-chart-part="root"]');
        await expect(root.locator('[data-chart-part="line"]')).toHaveAttribute(
            "d",
            /^M/,
        );
        const box = await root
            .locator('[data-chart-part="plot"]')
            .boundingBox();
        if (!box) throw new Error("no plot box");
        // a shift-drag, so the brush renders too
        await page.keyboard.down("Shift");
        await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, {
            steps: 5,
        });
        await page.mouse.up();
        await page.keyboard.up("Shift");
        await expect(root.locator('[data-chart-part="brush"]')).toBeAttached();
        // hover, so the crosshair and the tooltip render too
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect(
            root.locator('[data-chart-part="crosshair-marker"]'),
        ).toBeAttached();
        await expect(
            root.locator('[data-chart-part="tooltip"]'),
        ).toBeAttached();

        const unmarked = await root.evaluate((element) =>
            [element, ...element.querySelectorAll("*")]
                .filter((node) => !node.hasAttribute("data-chart-part"))
                .map((node) => node.outerHTML.slice(0, 80)),
        );
        expect(unmarked).toEqual([]);
        expect(await root.textContent()).toBe("");
        await expect(
            root.locator(
                "[aria-label], [aria-labelledby], [title], title, desc",
            ),
        ).toHaveCount(0);
        await expect(root.locator("[class]")).toHaveCount(0);
        const styles = await inlineStyles(root);
        expect(styles.filter((name) => !STRUCTURAL.includes(name))).toEqual([]);
    });

    test("bars, points, a layer, the canvas and the selected points keep the same contract", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/contract-bare`);
        const root = page
            .getByTestId("contract-small")
            .locator('[data-chart-part="root"]');
        await expect(root.locator('[data-chart-part="bar"]')).toHaveCount(12);
        const point = root.locator('[data-chart-part="point"]').nth(4);
        await expect(point).toBeAttached();
        const box = await point.boundingBox();
        if (!box) throw new Error("no point box");
        // select the point: the selected-points layer renders its mark
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(
            root.locator(
                '[data-chart-part="selected-points"] [data-chart-part="point"]',
            ),
        ).toHaveCount(1);
        await expect(root.locator('[data-chart-part="canvas"]')).toBeAttached();
        await expect(
            root.locator(
                '[data-chart-part="layer"] [data-chart-part="gridline"]',
            ),
        ).not.toHaveCount(0);

        const unmarked = await root.evaluate((element) =>
            [element, ...element.querySelectorAll("*")]
                .filter((node) => !node.hasAttribute("data-chart-part"))
                .map((node) => node.outerHTML.slice(0, 80)),
        );
        expect(unmarked).toEqual([]);
        expect(await root.textContent()).toBe("");
        await expect(
            root.locator(
                "[aria-label], [aria-labelledby], [title], title, desc",
            ),
        ).toHaveCount(0);
        await expect(root.locator("[class]")).toHaveCount(0);
        const styles = await inlineStyles(root);
        expect(styles.filter((name) => !STRUCTURAL.includes(name))).toEqual([]);
    });

    test("the keyboard parts: a focus indicator, a live region and a data table with no text of their own", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/contract-bare`);
        const root = page
            .getByTestId("contract-small")
            .locator('[data-chart-part="root"]');
        const plot = root.locator('[data-chart-part="plot"]');
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await page.keyboard.press("+");
        await expect(
            root.locator('[data-chart-part="focus-indicator"]'),
        ).toBeAttached();
        const region = root.locator('[data-chart-part="live-region"]');
        await expect(region).toHaveAttribute("aria-live", "polite");
        // every announcement went through the app's formatter, which says nothing here
        await expect(region).toHaveText("");
        await expect(
            root.locator('[data-chart-part="data-table-row"]'),
        ).toHaveCount(12);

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
        const styles = await inlineStyles(root);
        expect(styles.filter((name) => !STRUCTURAL.includes(name))).toEqual([]);
    });

    for (const scenario of [
        "a11y-line",
        "a11y-scatter",
        "line-1m",
        "bars-composition",
        "custom-render",
        "scatter-300k",
        "line-1m-canvas",
    ]) {
        test(`${scenario}: styled through className and data-* only`, async ({
            page,
        }) => {
            await page.goto(`${PLAYGROUND}/${scenario}`);
            const roots = page.locator('[data-chart-part="root"]');
            await expect(
                roots.first().locator('[data-chart-part="plot"]'),
            ).toBeAttached();
            for (const root of await roots.all()) {
                const styles = await inlineStyles(root);
                expect(
                    styles.filter((name) => !STRUCTURAL.includes(name)),
                ).toEqual([]);
            }
        });
    }
});
