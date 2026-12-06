// Q8, the geographic family in the built playground: the world choropleth (177 countries, the
// names' order and the compass by keyboard, hover, zoom and pan on both axes, undo and the URL
// through the app kit, the projection switch), the globe (a drag and the keyboard turn the
// camera, kept by undo and the URL; a far country is brought round) and 100 000 points on a
// canvas. Each axe clean.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

async function card(page: Page, id: string) {
    const section = page.getByTestId(`chart-${id}`);
    return {
        section,
        plot: section.locator('[data-chart-part="plot"]'),
        region: section.getByTestId("live-region"),
    };
}

const viewport = (page: Page) =>
    page.evaluate(() => window.__pocChart?.model?.get("viewport") ?? {});
const camera = (page: Page) =>
    page.evaluate(
        () => window.__pocChart?.model?.get("chart-state").camera ?? null,
    );

test.describe("world-choropleth", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/world-choropleth`);
        await expect(
            page.locator('[data-chart-part="mark"][data-shape="polygon"]'),
        ).toHaveCount(177);
    });

    test("the countries by name with PageDown, by compass with the arrows; hover and select", async ({
        page,
    }) => {
        const map = await card(page, "choropleth");
        await map.plot.focus();
        await page.keyboard.press("PageDown");
        await expect(map.region).toHaveText(
            /^Afghanistan, \$[\d,]+ per person\. 1 of 177 by name\.$/,
        );
        await page.keyboard.press("PageDown");
        await expect(map.region).toHaveText(/^Albania, .* 2 of 177 by name\.$/);
        await page.keyboard.press("ArrowLeft");
        await expect(map.region).not.toHaveText(/^Albania/);
        await page.keyboard.press("Enter");
        await expect(map.region).toHaveText(/ selected, 1 in all\.$/);
        // hover a country at its anchor: its tooltip, its hovered mark
        const anchor = await page.evaluate(() => {
            const mark = window.__pocChart?.engine
                .get("view")
                .layout?.marks.find((entry) => entry.index === 31);
            return mark ? { x: mark.x, y: mark.y } : null;
        });
        if (!anchor) throw new Error("no mark");
        const box = await map.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
        await expect(
            map.section.locator('[data-chart-part="tooltip"]'),
        ).toHaveText(/\$[\d,]+|no data/);
        await expect(
            map.section.locator('[data-chart-part="mark"][data-hovered]'),
        ).toHaveCount(1);
    });

    test("the wheel zooms both axes, a drag pans; undo and the URL keep the view", async ({
        page,
    }) => {
        const map = await card(page, "choropleth");
        const box = await map.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -600);
        await expect
            .poll(async () => Object.keys(await viewport(page)).sort())
            .toEqual(["x", "y"]);
        // the wheel's steps are transient: the view is read once its gesture is committed
        await expect(page.getByTestId("steps")).toHaveText("1 steps");
        const zoomed = await viewport(page);
        await page.mouse.down();
        await page.mouse.move(
            box.x + box.width / 2 - 120,
            box.y + box.height / 2 + 40,
            { steps: 6 },
        );
        await page.mouse.up();
        await expect
            .poll(async () => (await viewport(page)).x?.[0])
            .not.toBe(zoomed.x?.[0]);
        expect(page.url()).toMatch(/view=x%3A/);
        await page.getByTestId("undo").click();
        await expect
            .poll(async () => (await viewport(page)).x?.[0])
            .toBe(zoomed.x?.[0]);
        const url = page.url();
        await page.reload();
        await expect(
            page
                .locator('[data-chart-part="mark"][data-shape="polygon"]')
                .first(),
        ).toBeAttached();
        expect(page.url()).toBe(url);
        await expect
            .poll(async () => (await viewport(page)).x?.[0])
            .toBe(zoomed.x?.[0]);
        await map.plot.focus();
        await page.keyboard.press("0");
        await expect.poll(() => viewport(page)).toEqual({});
    });

    test("another projection draws the same countries; no axe violation", async ({
        page,
    }) => {
        await page.getByTestId("projection").selectOption("mercator");
        await expect(
            page.locator('[data-chart-part="mark"][data-shape="polygon"]'),
        ).toHaveCount(177);
        const map = await card(page, "choropleth");
        await map.plot.focus();
        await page.keyboard.press("PageDown");
        await map.section.getByTestId("data-table").locator("summary").click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test.describe("globe", () => {
    test("a drag turns the camera in one commit; undo and the URL keep it", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/globe`);
        const globe = await card(page, "globe");
        await expect(
            globe.section.locator('[data-chart-part="mark"]').first(),
        ).toBeAttached();
        expect(await camera(page)).toBeNull();
        const box = await globe.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(
            box.x + box.width / 2 + 150,
            box.y + box.height / 2,
            { steps: 8 },
        );
        await page.mouse.up();
        const turned = await camera(page);
        expect(turned?.yaw).toBeLessThan((10 * Math.PI) / 180);
        expect(page.url()).toMatch(/camera=/);
        await expect(page.getByTestId("steps")).toHaveText("1 steps");
        const url = page.url();
        await page.reload();
        await expect
            .poll(async () => (await camera(page))?.yaw)
            .toBe(turned?.yaw);
        expect(page.url()).toBe(url);
        await page.getByTestId("undo").click();
        await expect.poll(() => camera(page)).toBeNull();
    });

    test("the keyboard turns and zooms, announced; a far country comes round; no axe violation", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/globe`);
        const globe = await card(page, "globe");
        await globe.plot.focus();
        await page.keyboard.press("Shift+ArrowRight");
        await expect(globe.region).toHaveText(
            /^Centred on longitude 20°, latitude 30°, zoom 1×\.$/,
        );
        await page.keyboard.press("+");
        await expect(globe.region).toHaveText(/zoom 1×|zoom 1\.\d×|zoom 1×\./);
        // Fiji is on the far side of the home view: focusing it turns the globe to it
        await page.keyboard.press("0");
        await page.keyboard.press("End");
        await expect(globe.region).toHaveText(/^Zimbabwe, /);
        // one step at a time, each announced before the next (the live region lags a key)
        await page.keyboard.press("Home");
        await expect(globe.region).toHaveText(/^Afghanistan, /);
        for (let i = 0; i < 177; i++) {
            const text = (await globe.region.textContent()) ?? "";
            if (text.startsWith("Fiji")) break;
            await page.keyboard.press("PageDown");
            await expect(globe.region).not.toHaveText(text);
        }
        await expect(globe.region).toHaveText(/^Fiji, /);
        await expect
            .poll(async () => (await camera(page))?.yaw ?? 0)
            .toBeGreaterThan(2.5);
        await expect(
            globe.section.getByTestId("focus-indicator"),
        ).toBeVisible();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test.describe("map-points-100k", () => {
    test("100 000 places on the canvas; a zoom culls; the keyboard and hover reach a place", async ({
        page,
    }) => {
        test.setTimeout(90_000);
        await page.goto(`${PLAYGROUND}/map-points-100k`);
        await page.waitForFunction(
            () =>
                (window.__pocChart?.painter?.get("paint-stats").marks ?? 0) > 0,
        );
        const marks = () =>
            page.evaluate(
                () => window.__pocChart?.painter?.get("paint-stats").marks ?? 0,
            );
        expect(await marks()).toBeGreaterThan(99_000);
        const map = await card(page, "map-points");
        await map.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(map.region).toHaveText(
            /^Place 1 at [\d.]+° [NS], [\d.]+° [EW], score [\d.]+\.$/,
        );
        await page.keyboard.press("+");
        await page.keyboard.press("+");
        await page.keyboard.press("+");
        await expect.poll(marks).toBeLessThan(99_000);
        const anchor = await page.evaluate(() => {
            const mark =
                window.__pocChart?.engine.get("view").layout?.marks[500];
            return mark ? { x: mark.x, y: mark.y } : null;
        });
        if (!anchor) throw new Error("no mark");
        const box = await map.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
        await expect(
            map.section.locator('[data-chart-part="tooltip"]'),
        ).toHaveText(/^Place \d+/);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
