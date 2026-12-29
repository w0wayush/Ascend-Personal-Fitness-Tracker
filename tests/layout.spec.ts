import { test, expect, type Page } from "@playwright/test";
import { pick } from "./pick";
const pages = [
  "home",
  "routines",
  "calendar",
  "fitness",
  "nutrition",
  "products",
  "progress",
  "insights",
  "ai-coach",
  "settings",
];
/** Everything drawn past the sides of the screen, except inside a sideways scroller. */
const outside = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("dialog[open]") || document.body,
      found = [];
    for (const e of root.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || e.closest("svg, .skip, .chips, .table-wrap"))
        continue;
      if (r.left < -1 || r.right > innerWidth + 1)
        found.push(e.tagName + "." + e.className);
    }
    return found;
  });
test("nothing leaves the screen on small and large iPhones", async ({
  page,
}) => {
  await page.goto("/");
  for (const width of [320, 375, 430])
    for (const name of pages) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/#" + name);
      await expect(page.locator("h1")).toBeVisible();
      expect(await outside(page), name + " at " + width).toEqual([]);
    }
});
test("forms, dropdowns, dates and times stay inside a small iPhone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#routines");
  await page.locator(".list-row").first().click();
  expect(await outside(page)).toEqual([]);
  await pick(page.getByLabel("Category", { exact: true }), "Focus");
  await expect(page.getByRole("dialog")).toBeVisible();
  // iPhones size these fields themselves unless the native look is off.
  const time = page.getByLabel("Time", { exact: true });
  expect(await time.evaluate((e) => getComputedStyle(e).appearance)).toBe(
    "none",
  );
  // Escape closes the list first, and the form only when no list is open.
  await page.getByLabel("Category", { exact: true }).click();
  await expect(page.locator(".select-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".select-list")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/#progress");
  await pick(page.getByLabel("Photo category"), "Physique");
  await expect(page.getByLabel("Photo category")).toHaveText("Physique");
  // The backup picker opens from its button; its own box stays hidden.
  await page.goto("/#settings");
  await expect(page.locator("input[type=file]").first()).toBeHidden();
});

test("a tap beside an open dropdown closes only the dropdown", async ({
  browser,
}) => {
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 375, height: 667 },
  });
  const list = page.locator(".select-list");
  for (const inForm of [true, false]) {
    await page.goto(inForm ? "/#routines" : "/#progress");
    if (inForm) await page.locator(".list-row").first().tap();
    const field = page
      .locator(inForm ? "dialog .select" : "main .select")
      .first();
    for (let i = 0; i < 2; i++) {
      await field.tap();
      await expect(list).toBeVisible();
      await page.touchscreen.tap(187, 12);
      await expect(list).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(inForm ? 1 : 0);
    }
    await field.tap();
    await list.getByRole("option").nth(1).tap();
    await expect(list).toHaveCount(0);
    if (inForm) await page.getByRole("button", { name: "Cancel" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.close();
});
