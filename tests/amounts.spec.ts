import { test, expect } from "@playwright/test";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-28T08:30:00Z") });
  await page.goto("/#ai-coach");
});
const box = "Question or daily update";

test("typed amounts are reviewed, edited and saved together", async ({
  page,
}) => {
  await page
    .getByLabel(box)
    .fill(
      "200 g paneer, 500 ml water, slept 2 to 9:30, weight 70.5 and used conditioner",
    );
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  const rows = page.locator(".amount-row");
  await expect(rows).toHaveCount(4);
  await expect(
    page.getByRole("heading", { name: "Review amounts" }),
  ).toBeInViewport();
  await expect(rows.nth(0)).toContainText("36 g protein");
  await expect(
    page.getByRole("combobox", { name: "Activity", exact: true }),
  ).toHaveAttribute("data-value", "step/hair/conditioner");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await rows.nth(0).getByLabel("Portion (g)").fill("150");
  await expect(rows.nth(0)).toContainText("27 g protein");
  await rows
    .nth(3)
    .getByRole("button", { name: /Leave out/ })
    .click();
  await rows.nth(1).getByLabel("Amount (ml)").fill("0");
  await page.getByRole("button", { name: "Approve & save 3 entries" }).click();
  await expect(page.getByRole("alert")).toContainText("Check the amount");
  await rows.nth(1).getByLabel("Amount (ml)").fill("500");
  await page.getByRole("button", { name: "Approve & save 3 entries" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "3 entries saved on this device.",
  );
  await expect(rows).toHaveCount(0);
  await expect(page.getByLabel(box)).toHaveValue("used conditioner");
  await page.goto("/#nutrition");
  await expect(page.getByText("150 g portion")).toBeVisible();
  await expect(page.locator("button.data-row")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "0.5 L", exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("7.5 h", { exact: true })).toBeVisible();
});

test("nothing is saved without approval and unclear amounts become questions", async ({
  page,
}) => {
  await page.getByLabel(box).fill("200 g paneer, a bowl of dal, 200 g pizza");
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  await expect(page.locator(".amount-row")).toHaveCount(1);
  await expect(page.getByText(/How many grams of Dal/)).toBeVisible();
  await expect(page.getByText(/No saved food matches this/)).toBeVisible();
  await page.getByRole("button", { name: "Discard all" }).click();
  await page.goto("/#nutrition");
  await expect(page.getByText("No meals logged for this date.")).toBeVisible();
});

test("online mode sends only the text that is not an amount", async ({
  page,
}) => {
  const sent: any[] = [];
  await page.route("**/api/coach", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { drafts: [], questions: [] } });
  });
  await page.getByLabel("Use online AI for questions and logging").check();
  await page.getByLabel(box).fill("200 g paneer, weight 70.5");
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  await expect(page.locator(".amount-row")).toHaveCount(2);
  expect(sent).toHaveLength(0);
  await page
    .getByLabel(box)
    .fill("200 g paneer, weight 70.5, used conditioner");
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  await expect(
    page.getByRole("heading", { name: "Review proposed change" }),
  ).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0].transcript).toBe("used conditioner");
  expect(JSON.stringify(sent)).not.toMatch(/paneer|70\.5/);
});
