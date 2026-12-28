import { test, expect, type Page } from "@playwright/test";
// Synthetic records only.
const db = (page: Page, body: string) =>
  page.evaluate(
    (src) =>
      new Promise<any>((res, rej) => {
        const open = indexedDB.open("ascend-personal-os");
        open.onsuccess = () => {
          const tx = open.result.transaction("data", "readwrite"),
            s = tx.objectStore("data"),
            r = s.get("state");
          let out: unknown;
          r.onsuccess = () => {
            if (!r.result) return;
            out = new Function("db", src)(r.result);
            s.put(r.result, "state");
          };
          tx.oncomplete = () => res(out);
          tx.onerror = () => rej(tx.error);
        };
      }),
    body,
  );
const start = async (page: Page, hash: string, time: string) => {
  await page.clock.install({ time: new Date(time) });
  await page.goto("/#" + hash);
  await page.locator("main").waitFor();
  await expect
    .poll(() => db(page, "return Object.keys(db.history).length"))
    .toBeGreaterThan(0);
};
const fits = async (page: Page) =>
  expect(
    await page
      .getByRole("dialog")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBe(true);

test("sleep is filled in from activities only after review", async ({
  page,
}) => {
  await start(page, "home", "2026-12-28T08:30:00Z");
  await db(
    page,
    `const t = (k, time) => db.tasks[k] = {status:"Completed",note:"",time};
     t("2026-12-25/sleep","05:20"); t("2026-12-26/wake","11:45");
     t("2026-12-26/sleep","06:10"); t("2026-12-27/wake","13:30");`,
  );
  await page.reload();
  await page.getByRole("button", { name: /2 nights of sleep/ }).click();
  await fits(page);
  await expect(page.getByLabel("25 Dec to 26 Dec bedtime")).toHaveValue(
    "05:20",
  );
  expect(await db(page, "return Object.keys(db.sleep).length")).toBe(0);
  await page.getByLabel("26 Dec to 27 Dec", { exact: true }).uncheck();
  await page.getByLabel("25 Dec to 26 Dec wake time").fill("12:20");
  await page.getByRole("button", { name: "Add sleep" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await db(page, "return db.sleep")).toEqual({
    "2026-12-26": {
      bed: "05:20",
      wake: "12:20",
      hours: 7,
      quality: "Unrated",
    },
  });
  await page.goto("/#insights");
  await expect(
    page.getByRole("button", { name: "Review 1 night" }),
  ).toBeVisible();
});

test("a 5:30 AM bedtime stays with the evening before", async ({ page }) => {
  await start(page, "home", "2026-12-27T14:30:00Z");
  await db(page, `db.rules.find((r) => r.id === "sleep").time = "05:40"`);
  await page.clock.setSystemTime(new Date("2026-12-28T00:00:00Z")); // 05:30 Monday in India
  await page.reload();
  await page.getByRole("button", { name: /Still finishing Sunday/ }).click();
  await expect(page.locator(".task .task-detail strong").last()).toHaveText(
    "Sleep",
  );
  await page
    .getByRole("button", { name: "Complete Sleep", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Undo Sleep", exact: true }),
  ).toBeVisible();
  expect(await db(page, `return !!db.tasks["2026-12-27/sleep"].doneAt`)).toBe(
    true,
  );
});

test("a whole exercise is logged at once and comes back next time", async ({
  page,
}) => {
  await start(page, "fitness", "2026-12-28T08:30:00Z");
  await db(
    page,
    `const w = (sets, reps, weight) => db.workouts.push({date:"2026-12-21",name:"Narrow leg press",sets,reps,weight,rpe:0,note:""});
     w(2, 11, 65); w(1, 7, 95);`,
  );
  await page.reload();
  await page.getByRole("button", { name: "Log another exercise" }).click();
  await page.getByLabel("Exercise", { exact: true }).fill("leg narrow");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Narrow leg press" })
    .click();
  await expect(page.getByLabel("Line 1 Sets")).toHaveValue("2");
  await expect(page.getByLabel("Line 2 kg")).toHaveValue("95");
  await page.getByLabel("Line 2 Reps").fill("9");
  await page
    .getByRole("button", { name: "Add a different weight or reps" })
    .click();
  await page.getByLabel("Line 3 kg").fill("100");
  await page.getByLabel("Line 3 Reps").fill("6");
  await page.getByRole("button", { name: "Remove line 1" }).click();
  await fits(page);
  // Typed numbers survive a change of name, and the known spelling is kept.
  await page.getByLabel("Exercise", { exact: true }).fill("NARROW Leg press");
  await expect(page.getByLabel("Line 1 Reps")).toHaveValue("9");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    await db(
      page,
      `return db.workouts.filter((w) => w.date === "2026-12-28").map((w) => [w.name, w.sets, w.reps, w.weight])`,
    ),
  ).toEqual([
    ["Narrow leg press", 1, 9, 95],
    ["Narrow leg press", 1, 6, 100],
  ]);
});
