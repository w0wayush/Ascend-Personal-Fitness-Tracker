import { expect, type Locator } from "@playwright/test";
/** Chooses from the app's own dropdown, checking that its list fits on the screen. */
export async function pick(field: Locator, option: string) {
  const page = field.page(),
    list = page.locator(".select-list");
  await field.click();
  await expect(list).toBeVisible();
  const box = (await list.boundingBox())!,
    screen = await page.evaluate(() => [innerWidth, innerHeight]);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(screen[0]);
  expect(box.y + box.height).toBeLessThanOrEqual(screen[1]);
  await list.getByRole("option", { name: option, exact: true }).click();
  await expect(list).toHaveCount(0);
}
