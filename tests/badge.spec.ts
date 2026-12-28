import { test, expect } from "@playwright/test";
test("the hosting badge never covers the bottom buttons", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/#home");
  await page.locator("main").waitFor();
  const nav = page.locator(".bottom-nav"),
    before = (await nav.boundingBox())!.height;
  // Same id, size and place as the badge Netlify adds to free sites.
  await page.evaluate(() => {
    const e = document.createElement("iframe");
    e.id = "nl-badge-frame";
    e.style.cssText =
      "position:fixed;bottom:0;right:0;border:0;width:197px;height:64px;z-index:2147483645";
    document.body.append(e);
  });
  await nav.getByRole("button", { name: "AI Coach" }).click();
  await expect(page.getByRole("heading", { name: "AI Coach" })).toBeVisible();
  await nav.getByRole("button", { name: "More" }).click();
  await page
    .locator(".more-sheet")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.evaluate(() =>
    document.querySelector("#nl-badge-frame")!.remove(),
  );
  expect((await nav.boundingBox())!.height).toBe(before);
});
