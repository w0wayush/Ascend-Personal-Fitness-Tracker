import { pick } from "./pick";
import { test, expect, type Page } from "@playwright/test";
// Synthetic records only, written straight into the app's own IndexedDB store.
const seed = (page: Page, body: string) =>
  page.evaluate(
    (src) =>
      new Promise<void>((res, rej) => {
        const open = indexedDB.open("ascend-personal-os");
        open.onsuccess = () => {
          const tx = open.result.transaction("data", "readwrite"),
            s = tx.objectStore("data"),
            r = s.get("state");
          r.onsuccess = () => {
            new Function("db", src)(r.result);
            s.put(r.result, "state");
          };
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    body,
  );
const start = async (
  page: Page,
  hash: string,
  time = "2026-12-28T08:30:00Z",
) => {
  await page.clock.install({ time: new Date(time) });
  await page.goto("/#" + hash);
  await page.locator("main").waitFor();
};
const shortSleep = `delete db.planLog;
  for (let i = 20; i < 28; i++) db.sleep["2026-12-" + i] = {bed:"01:30",wake:"08:00",hours:6.5,quality:"Fair"}`;

test("history suggests a change that is applied only on approval and can be undone", async ({
  page,
}) => {
  await start(page, "home");
  await seed(page, shortSleep);
  await page.reload();
  await page.getByRole("button", { name: /1 plan suggestion/ }).click();
  const card = page.locator(".proposal").first();
  await expect(card).toContainText("Bring bedtime a little earlier");
  await card.locator("summary").click();
  await expect(card).toContainText("8 nights logged");
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  const sleepRow = page.locator(".list-row").filter({ hasText: /^Sleep/ });
  await page.goto("/#routines");
  await expect(sleepRow).toContainText("2:00 AM");
  await page.goto("/#insights");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.goto("/#routines");
  await expect(sleepRow).toContainText("1:00 AM");
  await page.reload();
  await page.goto("/#insights");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".proposal")).toContainText("Undone");
  await page.goto("/#routines");
  await expect(sleepRow).toContainText("2:00 AM");
});

test("a suggestion can be edited or dismissed", async ({ page }) => {
  await start(page, "insights");
  await seed(
    page,
    shortSleep +
      `;db.checks.push({date:"2026-12-26",weight:80.5,waist:0,skin:0,scalp:"",shedding:"",haircut:"",styling:0,note:"",photo:"",kind:"Physique"})`,
  );
  await page.reload();
  const weight = page
    .locator(".proposal")
    .filter({ hasText: "profile weight" });
  await weight.getByRole("button", { name: "Not now" }).click();
  await expect(weight).toContainText("Dismissed");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Sleep", { exact: true }).fill("01:20");
  await page.getByRole("button", { name: "Approve edited change" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/#routines");
  await expect(
    page.locator(".list-row").filter({ hasText: /^Sleep/ }),
  ).toContainText("1:20 AM");
  await page.goto("/#settings");
  await expect(page.getByText("70 kg")).toBeVisible();
});

test("one form logs a whole workout, records only ticked exercises and remembers them", async ({
  page,
}) => {
  await start(page, "fitness");
  await page.getByRole("button", { name: "Log whole session" }).click();
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByRole("alert")).toContainText("Tick at least one");
  await page.getByLabel("Incline dumbbell press", { exact: true }).check();
  await page.getByLabel("Incline dumbbell press Reps").fill("12");
  await page.getByLabel("Incline dumbbell press kg").fill("22.5");
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("button.data-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Log whole session" }).click();
  await expect(page.getByLabel("Incline dumbbell press kg")).toHaveValue(
    "22.5",
  );
  await expect(page.getByRole("dialog")).toContainText("You could try 25 kg");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/#home");
  await expect(
    page.getByRole("button", { name: "Undo Upper A", exact: true }),
  ).toBeVisible();
});

test("wrong entries can be corrected or removed, and repeats take one tap", async ({
  page,
}) => {
  await start(page, "nutrition");
  await page.getByRole("button", { name: "Log food" }).click();
  await page.getByLabel("Portion (g)").fill("2000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.locator("button.data-row").click();
  await page.getByLabel("Portion (g)").fill("200");
  await page.getByLabel("Log date").fill("2026-12-29");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("today or an earlier");
  await page.getByLabel("Log date").fill("2026-12-28");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page
    .locator(".chips")
    .getByRole("button", { name: "Milk · 200 g" })
    .click();
  await expect(page.locator("button.data-row")).toHaveCount(2);
  await page.locator("button.data-row").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Tap again to remove" }).click();
  await expect(page.locator("button.data-row")).toHaveCount(1);
  await page.goto("/#home");
  await page.getByText("Quick log", { exact: true }).click();
  await page.getByRole("button", { name: "+500 ml" }).click();
  await expect(page.locator(".metric.blue")).toContainText("0.5");
  await page.goto("/#nutrition");
  await page.getByRole("button", { name: "Correct water" }).click();
  await page.getByLabel("Total for the day (L)").fill("0.25");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: "0.25 L" }).first(),
  ).toBeVisible();
});

test("after midnight the evening can still be logged to the right day", async ({
  page,
}) => {
  await start(page, "home", "2026-12-27T14:30:00Z");
  // Sunday's schedule is recorded just after the app opens; wait for it before moving on.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((res) => {
            const open = indexedDB.open("ascend-personal-os");
            open.onsuccess = () => {
              const r = open.result
                .transaction("data")
                .objectStore("data")
                .get("state");
              r.onsuccess = () => res(!!r.result?.history["2026-12-27"]);
            };
          }),
      ),
    )
    .toBe(true);
  await page.clock.setSystemTime(new Date("2026-12-27T19:00:00Z")); // 00:30 Monday in India
  await page.reload();
  await expect(page.locator("main")).not.toContainText("Overdue");
  await page.getByRole("button", { name: /Still finishing Sunday/ }).click();
  await expect(
    page.getByRole("heading", { name: "Sunday’s timeline" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Complete Evening skincare", exact: true })
    .click();
  await page.getByRole("button", { name: /Back to today/ }).click();
  await expect(
    page.getByRole("button", {
      name: "Complete Evening skincare",
      exact: true,
    }),
  ).toBeVisible();
});

test("a restore can be undone and a verified link keeps its provenance", async ({
  page,
}) => {
  await start(page, "products");
  await page
    .locator(".list-row")
    .filter({ hasText: "Cetaphil Gentle" })
    .click();
  await page
    .getByRole("textbox", { name: "Purchase URL" })
    .fill("https://example.com/mine");
  await pick(page.getByLabel("I checked this purchase URL and variant"), "Yes");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/#settings");
  const download = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  const file = await (await download).path();
  const { readFileSync } = await import("node:fs");
  const data = JSON.parse(readFileSync(file!, "utf8"));
  expect(data.products.find((p: any) => p.id === "cleanser").verifiedBy).toBe(
    "user",
  );
  await expect(page.locator("main")).toContainText("Last export · Monday");
  data.profile.name = "Restored person";
  await page.locator("input[type=file]").setInputFiles({
    name: "b.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page
    .getByRole("button", { name: "Restore backup", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Restored person" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo last restore" }).click();
  await page
    .getByRole("button", { name: "Restore backup", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "You" })).toBeVisible();
});

test("large photos are reduced on the device before saving", async ({
  page,
}) => {
  await start(page, "progress");
  const photo = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 3200;
    c.height = 2400;
    c.getContext("2d")!.fillRect(0, 0, 3200, 2400);
    return c.toDataURL("image/jpeg").split(",")[1];
  });
  await page.getByRole("button", { name: "Check-in", exact: true }).click();
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .setInputFiles({
      name: "camera.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(photo, "base64"),
    });
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.locator(".thumb").scrollIntoViewIfNeeded();
  await expect(page.locator(".thumb img")).toBeVisible();
  expect(
    await page
      .locator(".thumb img")
      .evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBe(1600);
});

test("trend charts show logged days, leave gaps empty and read out by touch or key", async ({
  page,
}) => {
  await start(page, "insights");
  await expect(page.locator(".trend")).toHaveCount(0);
  await seed(page, shortSleep + `; delete db.sleep["2026-12-25"]`);
  await page.reload();
  const sleep = page.getByRole("slider", { name: "Sleep by day" });
  await expect(page.locator(".trend").first()).toContainText(
    "Average 6.5 h · 7 of 28 days",
  );
  await expect(page.locator(".trend").nth(1)).toContainText("Nothing logged");
  await expect(sleep.locator("path")).toHaveCount(7);
  await sleep.focus();
  for (let i = 0; i < 4; i++) await sleep.press("ArrowLeft");
  await expect(sleep).toHaveAttribute("aria-valuetext", /25.*not logged/);
  await page.getByRole("button", { name: "2 weeks", exact: true }).click();
  await expect(page.locator(".trend").first()).toContainText("7 of 14 days");
  await page.getByText("Show as a table").click();
  await expect(page.locator(".table-wrap tbody tr")).toHaveCount(7);
});

test("the next activity can be ticked from the top of Home", async ({
  page,
}) => {
  await start(page, "home");
  const card = page.locator(".now"),
    title = await card.locator("strong").innerText();
  await card.getByRole("button", { name: /Mark .* done/ }).click();
  await expect(card.locator("strong")).not.toHaveText(title);
  await expect(
    page.getByRole("button", { name: "Undo " + title, exact: true }),
  ).toBeVisible();
});

test("routine days and products are picked by tapping", async ({ page }) => {
  await start(page, "routines");
  const row = page.locator(".list-row").filter({ hasText: "Morning skincare" });
  await row.click();
  const days = page.getByRole("group", { name: "Repeat on days" });
  await days.getByRole("button", { name: "Sun" }).click();
  await expect(
    page
      .getByRole("group", { name: "Products used" })
      .locator('[aria-pressed="true"]')
      .first(),
  ).toBeVisible();
  await page.getByText("Save changes").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await row.click();
  await expect(days.getByRole("button", { name: "Sun" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(days.locator('[aria-pressed="true"]')).toHaveCount(6);
});
