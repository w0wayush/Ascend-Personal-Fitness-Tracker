import { pick } from "./pick";
import { test, expect } from "@playwright/test";
test("retinol and acid never coincide, weekend care and weekday overrides follow configuration", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-08T08:30:00Z") });
  await page.goto("/#routines");
  await page.getByText("Care guide").click();
  await page.getByText("Edit schedule").click();
  await page
    .getByLabel("Optional salicylic acid start date")
    .fill("2026-12-08");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.goto("/#calendar");
  await expect(
    page.locator(".task-detail").filter({ hasText: "Retinol night" }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: /Wednesday,? 9 December/ }).click();
  await expect(
    page.locator(".task-detail").filter({ hasText: "Salicylic acid night" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".task-detail").filter({ hasText: "Retinol night" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /Saturday,? 12 December/ }).click();
  await expect(
    page.locator(".task-detail").filter({ hasText: "Hair wash & styling" }),
  ).toBeVisible();
  await page.goto("/#routines");
  await page.getByText("New routine").click();
  await page.getByLabel("Activity", { exact: true }).fill("Read a chapter");
  await page.getByLabel("Time", { exact: true }).fill("18:30");
  await page.getByLabel("Weekend time override").fill("17:22");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.goto("/#calendar");
  await page.getByRole("button", { name: /Saturday,? 12 December/ }).click();
  await expect(
    page.locator(".task-detail").filter({ hasText: "Read a chapter" }),
  ).toContainText("5:22 PM");
});
test("private photo comparison, food catalog, product approval and exercise restrictions", async ({
  page,
}) => {
  await page.goto("/#progress");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAAZ/qNkAAAAASUVORK5CYII=",
    "base64",
  );
  for (const date of ["2026-10-01", "2026-11-01"]) {
    await page.getByRole("button", { name: "Check-in", exact: true }).click();
    await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
      name: "private.png",
      mimeType: "image/png",
      buffer: png,
    });
    await page.getByLabel("Date", { exact: true }).fill(date);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.locator(".comparison").scrollIntoViewIfNeeded();
  await expect(page.locator(".comparison img")).toHaveCount(2);
  await expect(page.locator(".comparison img").first()).toHaveAttribute(
    "src",
    /^data:image\/png/,
  );
  await page.goto("/#nutrition");
  await page.getByText("Custom food", { exact: true }).click();
  await page.getByLabel("Food name").fill("House tofu");
  await page.getByLabel("protein (g per 100 g)").fill("12");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Log food" }).click();
  await pick(
    page.getByRole("combobox", { name: "Food", exact: true }),
    "House tofu",
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("12 g protein")).toBeVisible();
  await page.goto("/#products");
  await page.getByRole("button", { name: "Conditional", exact: true }).click();
  await page.locator(".list-row").filter({ hasText: "Whey" }).click();
  await pick(
    page.getByRole("combobox", { name: "Purchase status" }),
    "Need to purchase",
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  await page
    .getByRole("button", { name: "Shopping list", exact: true })
    .click();
  await expect(
    page.locator(".list-row").filter({ hasText: "Whey" }),
  ).toBeVisible();
  await page.goto("/#fitness");
  await page.getByText("Edit plan").click();
  await page
    .getByLabel("Restricted exercises (one per line)")
    .fill("Overhead press");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Log another exercise").click();
  await page.getByLabel("Exercise", { exact: true }).fill("Overhead press");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("restricted");
});
test.describe("online provider contract", () => {
  test.use({ serviceWorkers: "block" });
  test("online parsing minimizes context and creates a draft only", async ({
    page,
  }) => {
    let request: any;
    await page.route("**/api/coach", async (route) => {
      request = route.request().postDataJSON();
      await route.fulfill({
        json: {
          drafts: [
            { id: "am", date: request.context.date, note: request.transcript },
          ],
          questions: [],
        },
      });
    });
    await page.goto("/#ai-coach");
    await page.getByLabel("Use online AI for questions and logging").check();
    await page
      .getByLabel("Question or daily update")
      .fill("I finished morning skincare");
    await page
      .getByRole("button", { name: /^(Mark my day|Log this)$/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Review proposed change" }),
    ).toBeVisible();
    expect(Object.keys(request.context).sort()).toEqual(["activities", "date"]);
    await page.getByRole("button", { name: "Reject" }).click();
    await page.goto("/#home");
    await expect(
      page.getByRole("button", {
        name: "Complete Morning skincare",
        exact: true,
      }),
    ).toBeVisible();
  });
});
