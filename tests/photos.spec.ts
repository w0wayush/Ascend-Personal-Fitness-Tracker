import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
test.use({ serviceWorkers: "block" });
// Synthetic one-pixel images only.
const IMAGES = [
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAAZ/qNkAAAAASUVORK5CYII=",
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
];
const all = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, any>>((res) => {
        const open = indexedDB.open("ascend-personal-os");
        open.onsuccess = () => {
          const s = open.result.transaction("data").objectStore("data"),
            keys = s.getAllKeys(),
            values = s.getAll();
          values.onsuccess = () =>
            res(
              Object.fromEntries(
                keys.result.map((k, i) => [String(k), values.result[i]]),
              ),
            );
        };
      }),
  );
const photos = (x: Record<string, any>) =>
  Object.keys(x).filter((k) => k.startsWith("photo/"));
/** Photos load as they come near the screen, so scroll to each one first. */
const shown = async (page: Page, selector: string, count: number) => {
  const boxes = page.locator(selector);
  await expect(boxes).toHaveCount(count);
  for (let i = 0; i < count; i++) {
    await boxes.nth(i).scrollIntoViewIfNeeded();
    await expect(boxes.nth(i).locator("img")).toBeVisible();
  }
};
/** Writes check-ins the way earlier versions stored them, with the image inside the record. */
async function older(page: Page, hash = "progress") {
  await page.clock.install({ time: new Date("2026-12-28T08:30:00Z") });
  await page.goto("/#" + hash);
  await page.locator("main").waitFor();
  await page.evaluate(
    (images) =>
      new Promise<void>((res) => {
        const open = indexedDB.open("ascend-personal-os");
        open.onsuccess = () => {
          const tx = open.result.transaction("data", "readwrite"),
            s = tx.objectStore("data"),
            r = s.get("state");
          r.onsuccess = () => {
            images.forEach((photo, i) =>
              r.result.checks.push({
                date: "2026-1" + i + "-01",
                weight: 80 + i,
                waist: 0,
                skin: 0,
                scalp: "",
                shedding: "",
                haircut: "",
                styling: 0,
                note: "note " + i,
                photo,
                kind: "Hairline",
              }),
            );
            s.put(r.result, "state");
          };
          tx.oncomplete = () => res();
        };
      }),
    IMAGES,
  );
}

test("photos from earlier versions move out of the main record unchanged, once", async ({
  page,
}) => {
  await older(page);
  const before = (await all(page)).state;
  await page.reload();
  await shown(page, ".thumb", 2);
  const after = await all(page);
  expect(photos(after)).toHaveLength(2);
  expect(JSON.stringify(after.state)).not.toContain("data:image");
  expect(after.state.checks.map((c: any) => after[c.photo])).toEqual(IMAGES);
  const plain = (s: any) => s.checks.map((c: any) => ({ ...c, photo: "" }));
  expect(plain(after.state)).toEqual(plain(before));
  await shown(page, ".comparison .photo", 2);
  await page.reload();
  await shown(page, ".thumb", 2);
  expect(photos(await all(page)).sort()).toEqual(photos(after).sort());
});

test("if photos cannot be moved, nothing is lost and the app still opens", async ({
  page,
}) => {
  await older(page);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: any, key?: IDBValidKey) {
      if (String(key).startsWith("photo/"))
        throw new DOMException("Full", "QuotaExceededError");
      return put.call(this, value, key);
    };
  });
  await page.reload();
  await shown(page, ".thumb", 2);
  const x = await all(page);
  expect(photos(x)).toHaveLength(0);
  expect(x.state.checks.map((c: any) => c.photo)).toEqual(IMAGES);
});

test("backups contain the photos, and deleting, restoring and undoing keep the right ones", async ({
  page,
}, info) => {
  await older(page, "settings");
  await page.reload();
  await page.getByText("Export JSON").waitFor();
  const save = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  const file = info.outputPath("backup.json");
  await (await save).saveAs(file);
  const backup = JSON.parse(readFileSync(file, "utf8"));
  expect(backup.checks.map((c: any) => c.photo)).toEqual(IMAGES);

  // Deleting a check-in deletes its photo, and only that one.
  await page.goto("/#progress");
  await page.locator(".data-row").filter({ hasText: "note 0" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Tap again to remove" }).click();
  await expect(page.locator(".thumb")).toHaveCount(1);
  let x = await all(page);
  expect(photos(x).map((k) => x[k])).toEqual([IMAGES[1]]);

  // Restoring brings both back; the replaced workspace keeps its own photo.
  await page.goto("/#settings");
  await page.locator("input[type=file]").setInputFiles(file);
  await page
    .getByRole("button", { name: "Restore backup", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  x = await all(page);
  expect(x.state.checks.map((c: any) => x[c.photo])).toEqual(IMAGES);
  expect(x["pre-restore"].checks.map((c: any) => x[c.photo])).toEqual([
    IMAGES[1],
  ]);

  // Undo swaps them without losing either side.
  await page.getByRole("button", { name: "Undo last restore" }).click();
  await page
    .getByRole("button", { name: "Restore backup", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  x = await all(page);
  expect(x.state.checks.map((c: any) => x[c.photo])).toEqual([IMAGES[1]]);
  expect(x["pre-restore"].checks.map((c: any) => x[c.photo])).toEqual(IMAGES);
  expect(photos(x)).toHaveLength(3);
  await page.goto("/#progress");
  await shown(page, ".thumb", 1);
});

test("the coach asks for the access code, sends it, and keeps it out of the records", async ({
  page,
}) => {
  const seen: (string | undefined)[] = [];
  await page.route("**/api/coach", async (route) => {
    const code = route.request().headers()["x-ascend-code"];
    seen.push(code);
    if (code !== "synthetic-access-code")
      return route.fulfill({
        status: 401,
        json: {
          error: "Online coach needs your access code.",
          code: "access_denied",
          retryable: false,
        },
      });
    await route.fulfill({
      json:
        route.request().postDataJSON().mode === "topics"
          ? { topics: [] }
          : { answer: "Synthetic answer" },
    });
  });
  await page.goto("/#ai-coach");
  await page.getByLabel("Use online AI for questions and logging").check();
  await expect(page.getByLabel("Coach access code")).toHaveCount(0);
  await page.getByLabel("Question or daily update").fill("What is due today?");
  await page.getByRole("button", { name: "Ask coach" }).click();
  await expect(page.getByText(/needs your access code/)).toBeVisible();
  await page.getByLabel("Coach access code").fill("synthetic-access-code");
  await page.getByRole("button", { name: "Save code" }).click();
  await expect(
    page.getByText("Access code saved on this device."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ask coach" }).click();
  await expect(page.getByText("Synthetic answer")).toBeVisible();
  expect(seen).toEqual([
    undefined,
    "synthetic-access-code",
    "synthetic-access-code",
  ]);
  expect(JSON.stringify((await all(page)).state)).not.toContain(
    "synthetic-access-code",
  );
});
