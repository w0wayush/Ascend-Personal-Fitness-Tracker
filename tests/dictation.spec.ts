import { test, expect, type Page } from "@playwright/test";
// The offline worker would answer before the stand-in replies below.
test.use({ serviceWorkers: "block" });
// A stand-in for the phone's speech engine. Real microphones need a physical device.
const start = async (page: Page, engine = true) => {
  await page.addInitScript((on) => {
    const w = window as any;
    delete w.SpeechRecognition;
    w.SpeechRecognition = undefined;
    w.webkitSpeechRecognition = on
      ? class {
          constructor() {
            w.rec = this;
          }
          start() {}
          stop() {
            (this as any).onend?.();
          }
          abort() {
            (this as any).onend?.();
          }
        }
      : undefined;
  }, engine);
  await page.clock.install({ time: new Date("2026-12-29T14:30:00Z") });
  await page.goto("/#ai-coach");
  await page.getByRole("button", { name: "Dictate" }).click();
};
const say = (page: Page, ...parts: string[]) =>
  page.evaluate(
    (p) =>
      (window as any).rec.onresult({
        results: p.map((transcript) => [{ transcript }]),
      }),
    parts,
  );
const box = (page: Page) => page.getByLabel("Question or daily update");

test("a dictated day appears while speaking, is reviewed with its times and saved", async ({
  page,
}) => {
  await start(page);
  await expect(page.getByText(/^Listening/)).toBeVisible();
  await say(page, "on 28th December I woke up at");
  await expect(box(page)).toHaveValue("on 28th December I woke up at");
  await say(
    page,
    "on 28th December I woke up at 10:10 AM",
    "started work at 11 AM went to gym at 7:40 PM and drank 500 ml water",
  );
  await page.getByRole("button", { name: "Stop" }).click();
  // The review opens by itself.
  await expect(page.getByLabel("Wake & daylight time")).toHaveValue("10:10");
  await expect(page.getByLabel("Work block time")).toHaveValue("11:00");
  await expect(page.getByLabel("Work block date")).toHaveValue("2026-12-28");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Approve & save 3" }).click();
  await expect(page.getByText("3 activities saved")).toBeVisible();
  // The water is still waiting, and only the water is left in the box.
  await expect(box(page)).toHaveValue(/500 ml water$/);
  await expect(box(page)).not.toHaveValue(/gym/);
  await page.getByRole("button", { name: "Approve & save 1 entry" }).click();
  await expect(page.getByText("1 entry saved")).toBeVisible();
  const saved = await page.evaluate(
    () =>
      new Promise<any>((res) => {
        const open = indexedDB.open("ascend-personal-os");
        open.onsuccess = () => {
          const r = open.result
            .transaction("data")
            .objectStore("data")
            .get("state");
          r.onsuccess = () =>
            res([
              r.result.tasks["2026-12-28/wake"].time,
              r.result.tasks["2026-12-28/gym"].time,
              r.result.water["2026-12-28"],
            ]);
        };
      }),
  );
  expect(saved).toEqual(["10:10", "19:40", 0.5]);
});

test("every dictation failure says why and points to the keyboard microphone", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const r = (window as any).rec;
    r.onerror({ error: "service-not-allowed" });
    r.onend();
  });
  await expect(page.getByText(/is blocked for ASCEND/)).toBeVisible();
  await expect(box(page)).toBeFocused();
  await page.getByRole("button", { name: "Dictate" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/No words were heard/)).toBeVisible();
  // Typing takes over, and late words cannot overwrite it.
  await page.getByRole("button", { name: "Dictate" }).click();
  await box(page).fill("typed");
  await say(page, "late words");
  await expect(box(page)).toHaveValue("typed");
});

test("a browser without dictation explains the alternative", async ({
  page,
}) => {
  await start(page, false);
  await expect(page.getByText(/no built-in dictation/)).toBeVisible();
  await expect(box(page)).toBeFocused();
});

test("one tap reads a whole day, with the online coach filling in what is unclear", async ({
  page,
}) => {
  const modes: string[] = [];
  await page.route("**/api/coach", (route) => {
    const body = route.request().postDataJSON();
    modes.push(body.mode);
    const at = (id: string, time: string, note: string) => ({
      id,
      time,
      note,
      date: "2026-12-28",
    });
    return route.fulfill({
      json: {
        drafts: [
          at("projects", "22:20", "coding my app from 10:20"),
          at("sleep", "03:10", "crashed at 3:10 am"),
          at("move", "17:00", "never said this at 5"),
        ],
      },
    });
  });
  await start(page);
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByLabel("Use online AI for questions and logging").check();
  await box(page).fill("What is due today?");
  await expect(page.getByRole("button", { name: "Ask coach" })).toBeVisible();
  await box(page).fill(
    "on 28th December I woke up at 10:10 am coding my app from 10:20 and crashed at 3:10 am",
  );
  await page.getByRole("button", { name: "Mark my day" }).click();
  await expect(page.getByLabel("Personal projects time")).toHaveValue("22:20");
  await expect(page.getByLabel("Sleep time")).toHaveValue("03:10");
  await expect(page.getByLabel("Movement break time")).toHaveCount(0);
  expect(modes).toEqual(["day"]);
  await page.getByRole("button", { name: "Approve & save 3" }).click();
  await expect(page.getByText("3 activities saved")).toBeVisible();
  await expect(box(page)).toHaveValue("");
});
