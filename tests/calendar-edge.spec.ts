import { test, expect } from "@playwright/test";
test("monthly photos appear on the first and DST sleep uses elapsed hours", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-03-01T14:00:00Z") });
  await page.goto("/#calendar");
  await expect(
    page.locator(".task-detail").filter({ hasText: "Monthly progress photos" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next period" }).click();
  await expect(
    page.locator(".task-detail").filter({ hasText: "Monthly progress photos" }),
  ).toHaveCount(0);
  await page.goto("/#settings");
  await page.getByText("Edit profile").click();
  await page.getByLabel("Time zone (IANA)").fill("America/New_York");
  await page.getByRole("button", { name: "Save changes" }).click();
  // Sleep cannot be logged for a future date, so move to the morning the clocks change.
  await page.clock.setSystemTime(new Date("2026-03-08T14:00:00Z"));
  await page.goto("/#progress");
  await page.getByLabel("Tracking date").fill("2026-03-08");
  await page.getByRole("button", { name: "Log sleep" }).click();
  await page.getByLabel("Bedtime", { exact: true }).fill("23:00");
  await page.getByLabel("Wake time", { exact: true }).fill("07:00");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: "7 h", exact: true }),
  ).toBeVisible();
});

test("iPhone landscape keeps its navigation inside the viewport", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "Landscape phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/#home");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page
    .locator(".more-sheet")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
