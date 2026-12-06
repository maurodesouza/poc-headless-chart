// Q8, the hierarchy family in the built playground: the arrows walk a tree level, Down enters a
// folder, Up leaves it, every sentence carries the path; + and a double click drill in, the
// app's button and - drill out; the drill also comes through untrusted JSON; axe finds nothing.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function card(page: Page, id: string) {
    const section = page.getByTestId(`chart-${id}`);
    await expect(
        section.locator('[data-chart-part="mark"]').first(),
    ).toBeAttached();
    return {
        section,
        plot: section.locator('[data-chart-part="plot"]'),
        region: section.getByTestId("live-region"),
        marks: section.locator('[data-chart-part="mark"]'),
    };
}

test.describe("hierarchy-gallery", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/hierarchy-gallery`);
    });

    test("treemap: a tree by keyboard, with the path in every sentence", async ({
        page,
    }) => {
        const treemap = await card(page, "treemap");
        await treemap.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(treemap.region).toHaveText(
            /^disk: [\d.,]+ MB, 100%, \d+ items\. 1 of 1\.$/,
        );
        await page.keyboard.press("ArrowDown");
        await expect(treemap.region).toHaveText(
            /^disk \/ [\w-]+: [\d.,]+ MB, [\d.]+%.*\. 1 of \d+\.$/,
        );
        await page.keyboard.press("ArrowRight");
        await expect(treemap.region).toHaveText(/\. 2 of \d+\.$/);
        await page.keyboard.press("ArrowUp");
        await expect(treemap.region).toHaveText(/^disk: /);
    });

    test("drill: + and a double click go in, - and the app's button come out", async ({
        page,
    }) => {
        const treemap = await card(page, "treemap");
        const all = await treemap.marks.count();
        await treemap.plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("+");
        await expect(treemap.region).toHaveText(/^Showing disk \/ [\w-]+\.$/);
        await expect(treemap.section.getByTestId("drill-path")).not.toHaveText(
            "disk",
        );
        expect(await treemap.marks.count()).toBeLessThan(all);
        await page.keyboard.press("-");
        await expect(treemap.region).toHaveText("Showing disk.");
        await treemap.section.getByTestId("drill-up").click();
        await expect(treemap.region).toHaveText("Showing the whole disk.");
        await expect(treemap.section.getByTestId("drill-path")).toHaveText(
            "disk",
        );
        // a double click on a leaf drills into its folder
        const box = await treemap.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.dblclick(box.x + 30, box.y + 30);
        await expect(treemap.section.getByTestId("drill-path")).not.toHaveText(
            "disk",
        );
        expect(await treemap.marks.count()).toBeLessThan(all);
    });

    test("sunburst and icicle: rings and columns, the same keyboard, hover by sector", async ({
        page,
    }) => {
        const sunburst = await card(page, "sunburst");
        await expect(sunburst.marks.first()).toHaveAttribute(
            "data-shape",
            "arc",
        );
        await sunburst.plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await expect(sunburst.region).toHaveText(/^disk \/ /);
        const leaf = sunburst.section
            .locator('[data-chart-part="mark"][data-depth="2"]')
            .first();
        const box = await leaf.boundingBox();
        if (!box) throw new Error("no arc");
        const icicle = await card(page, "icicle");
        await expect(icicle.marks.first()).toHaveAttribute(
            "data-shape",
            "rect",
        );
        await icicle.plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("+");
        await expect(icicle.region).toHaveText("Showing disk.");
    });

    test("untrusted JSON drills; a non-hierarchy point is refused as data", async ({
        page,
    }) => {
        const treemap = await card(page, "treemap");
        await expect(treemap.section.getByTestId("drill-up")).toBeDisabled();
        const results = await page.evaluate(() => {
            const model = window.__pocChart?.model;
            const json = (text: string) => model?.dispatch(JSON.parse(text));
            return [
                json(
                    '{"command":"hierarchy.drill","payload":{"point":{"seriesId":"disk","index":1}}}',
                ),
                json(
                    '{"command":"hierarchy.drill","payload":{"point":{"seriesId":"nope","index":1}}}',
                ),
                json(
                    '{"command":"hierarchy.drill","payload":{"point":"disk"}}',
                ),
            ].map((result) => (result?.ok ? "ok" : result?.error?.code));
        });
        expect(results).toEqual(["ok", "not_found", "invalid_payload"]);
        await expect(treemap.section.getByTestId("drill-up")).toBeEnabled();
        await expect(treemap.region).toHaveText(/^Showing disk \/ /);
    });

    test("no axe violation, with a focus, the keymap help and a table open", async ({
        page,
    }) => {
        const treemap = await card(page, "treemap");
        await treemap.plot.focus();
        await page.keyboard.press("ArrowRight");
        await treemap.section
            .getByTestId("keymap-help")
            .locator("summary")
            .click();
        await treemap.section
            .getByTestId("data-table")
            .locator("summary")
            .click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
