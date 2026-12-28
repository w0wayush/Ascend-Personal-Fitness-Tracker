import { test, expect, type Page } from "@playwright/test";
const route = async (page: Page, name: string) => {
  await page.goto("/#" + name);
  await page.locator("main").waitFor();
};
const save = async (p: Page) => {
  await p.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
};
const noOverflow = async (p: Page) =>
  expect(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
test("all destinations stay dark at phone widths, including long edit forms", async ({
  page,
}) => {
  test.setTimeout(300000); // Exercises 30 navigation paths and three profile edits.
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: "light" });
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await route(page, "home");
    for (const name of [
      "Home",
      "Routines",
      "Calendar",
      "Fitness",
      "Nutrition",
      "Products",
      "Progress",
      "Insights",
      "AI Coach",
      "Settings",
    ]) {
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page
        .locator(".more-sheet")
        .getByRole("button", { name, exact: true })
        .click();
      await noOverflow(page);
      expect(
        await page
          .locator("body")
          .evaluate((el) => getComputedStyle(el).colorScheme),
      ).toContain("dark");
    }
    await page.getByText("Edit profile", { exact: true }).click();
    await noOverflow(page);
    await page.getByLabel("Name", { exact: true }).fill("Updated profile");
    await save(page);
  }
  expect(errors).toEqual([]);
});
test("migration, workouts, true legacy data preservation and restart", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("transformOS"))
      localStorage.setItem(
        "transformOS",
        JSON.stringify({
          nutrition_20261201: {},
          "nutrition_2026-12-01": { protein: "84", water: "2" },
          "workout_2026-12-01": {
            exercises: [
              {
                name: "Prior squat",
                sets: [{ weight: "85", reps: "8", rpe: "7" }],
              },
            ],
          },
          "review_2026-12": { wins: "old review" },
          measurements: [{ date: "2026-12-01", weight: "70" }],
        }),
      );
  });
  await route(page, "fitness");
  await expect(page.getByText("Prior squat")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Prior squat")).toBeVisible();
  await route(page, "nutrition");
  await page.getByLabel("Tracking date").fill("2026-12-01");
  await expect(
    page
      .locator(".panel")
      .filter({ has: page.getByRole("heading", { name: "Daily totals" }) })
      .getByText("84 g", { exact: true }),
  ).toBeVisible();
  await route(page, "settings");
  await page.getByText("Previous ASCEND records").click();
  await expect(page.locator("pre")).toContainText("old review");
});
test("task controls, conflict warning, quick log and restart", async ({
  page,
}) => {
  await route(page, "home");
  await page
    .getByRole("button", { name: "Complete Morning skincare", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Undo Morning skincare", exact: true }),
  ).toBeVisible();
  await page
    .locator(".task-detail")
    .filter({ hasText: "Morning skincare" })
    .click();
  await page.getByLabel("Scheduled time").fill("10:15");
  await page.getByText("Save changes").click();
  await expect(page.getByRole("alert")).toContainText("Another reminder");
  await page.getByLabel("Scheduled time").fill("10:05");
  await page.getByLabel("Activity status").selectOption("Skipped");
  await page.getByLabel("Notes").fill("Travel day");
  await save(page);
  await page.getByText("Quick log", { exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Water", exact: true })
    .click();
  await page.getByLabel("Amount (ml)").fill("500");
  await save(page);
  await page.reload();
  await expect(page.locator(".metric.blue")).toContainText("0.5");
  await expect(
    page.locator(".task-detail").filter({ hasText: "Morning skincare" }),
  ).toContainText("Skipped");
});
test("inventory, conditional purchases and care schedules", async ({
  page,
}) => {
  await route(page, "products");
  await expect(page.locator(".list-row")).toHaveCount(7);
  await page.getByText("Shopping list", { exact: true }).first().click();
  await expect(page.locator(".list-row")).toHaveCount(4);
  await route(page, "routines");
  await page.getByText("Care guide").click();
  await page.getByText("Edit schedule").click();
  const retinol = page.getByRole("group", { name: "Retinol nights" }),
    pick = async (want: string[]) => {
      for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
        const b = retinol.getByRole("button", { name: d });
        if (
          ((await b.getAttribute("aria-pressed")) === "true") !==
          want.includes(d)
        )
          await b.click();
      }
    };
  await pick(["Tue", "Wed"]);
  await page.getByText("Save changes").click();
  await expect(page.getByRole("alert")).toContainText("non-consecutive");
  await pick(["Tue", "Sat"]);
  await page
    .getByLabel("Optional salicylic acid start date")
    .fill("2026-12-08");
  await save(page);
  await route(page, "calendar");
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.locator(".calendar button")).toHaveCount(42);
});
test("food, workout, sleep, real progress and export restore", async ({
  page,
}) => {
  await route(page, "nutrition");
  await page.getByRole("button", { name: "Log food" }).click();
  await page
    .getByRole("combobox", { name: "Food", exact: true })
    .selectOption("Tofu");
  await page.getByLabel("Portion (g)").fill("200");
  await save(page);
  await expect(page.getByText("16 g protein", { exact: true })).toBeVisible();
  await route(page, "fitness");
  await page.getByText("Log another exercise").click();
  await page.getByLabel("Exercise", { exact: true }).fill("Test squat");
  await page.getByLabel("Line 1 kg").fill("45");
  await save(page);
  await route(page, "progress");
  await expect(page.getByText("45 kg best")).toBeVisible();
  await page.getByRole("button", { name: "Log sleep" }).click();
  await save(page);
  await expect(page.getByText("7.8 h", { exact: true })).toBeVisible();
  await route(page, "settings");
  const download = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  const path = await (await download).path();
  await page.locator("input[type=file]").setInputFiles(path!);
  await page
    .getByRole("button", { name: "Restore backup", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Backup restored.");
  await page.locator("input[type=file]").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":2}'),
  });
  await expect(page.getByRole("status")).toContainText("Invalid backup");
});
test("supplements gated, coach proposals editable and explicit", async ({
  page,
}) => {
  await route(page, "routines");
  await page.getByRole("button", { name: "Supplements", exact: true }).click();
  await page.getByText("Review regimen").click();
  await page.getByLabel("Regimen status").selectOption("Approved");
  await page.getByText("Save changes").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByLabel("Medical conditions, including kidney disease")
    .fill("None");
  await page.getByLabel("Current medications").fill("None");
  await page
    .getByLabel("Conditions and medicines reviewed")
    .selectOption("Yes");
  await save(page);
  await route(page, "ai-coach");
  const input = page.getByLabel("Question or daily update");
  await input.fill("I took 3 grams of creatine.");
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Activity", exact: true }),
  ).toHaveValue("supp");
  await page.getByText("Reject", { exact: true }).click();
  await route(page, "home");
  await expect(
    page.getByRole("button", { name: "Complete Creatine", exact: true }),
  ).toBeVisible();
  await route(page, "ai-coach");
  await input.fill("I took 3 grams of creatine.");
  await page.getByRole("button", { name: /^(Mark my day|Log this)$/ }).click();
  await page
    .getByRole("textbox", { name: "Observation", exact: true })
    .fill("Taken after breakfast");
  await page.getByText("Approve & save").click();
  await expect(page.getByRole("status")).toHaveText(
    "Approved change saved on this device.",
  );
  await route(page, "home");
  await expect(
    page.getByRole("button", { name: "Undo Creatine", exact: true }),
  ).toBeVisible();
});
test("offline navigation and log survive reload", async ({ page, context }) => {
  await route(page, "home");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((r) =>
        navigator.serviceWorker.addEventListener("controllerchange", r, {
          once: true,
        }),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Your daily ascent.");
  await route(page, "nutrition");
  await page.getByText("Log water", { exact: true }).click();
  await save(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "0.25 L", exact: true }).first(),
  ).toBeVisible();
});
