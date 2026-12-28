import { test, expect, type Page } from "@playwright/test";

// Raw IndexedDB helpers, matching createStore("ascend-personal-os", "data") in src/model.ts.
const idb = {
  get: (p: Page, key: string) =>
    p.evaluate(
      (k) =>
        new Promise<any>((res, rej) => {
          const open = indexedDB.open("ascend-personal-os");
          open.onerror = () => rej(open.error);
          open.onsuccess = () => {
            const r = open.result
              .transaction("data")
              .objectStore("data")
              .get(k);
            r.onsuccess = () => res(r.result ?? null);
            r.onerror = () => rej(r.error);
          };
        }),
      key,
    ),
  mutate: (p: Page, fn: string) =>
    p.evaluate(
      (src) =>
        new Promise<void>((res, rej) => {
          const open = indexedDB.open("ascend-personal-os");
          open.onerror = () => rej(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction("data", "readwrite");
            const s = tx.objectStore("data");
            const r = s.get("state");
            r.onsuccess = () => {
              const db = r.result;
              new Function("db", "store", src)(db, s);
              s.put(db, "state");
            };
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
          };
        }),
      fn,
    ),
};

test("revision 1 data upgrades safely: snapshot first, user edits kept, no duplicates, idempotent", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.locator("main").waitFor();
  const fresh = await idb.get(page, "state");
  expect(fresh.revision).toBe(2);

  // Simulate a stored revision-1 workspace that holds data the user entered.
  await idb.mutate(
    page,
    `db.revision=1
     db.products[0].url='https://example.com/my-own-link'
     db.products[0].verifiedBy='user'
     db.products[0].price=123
     db.products.push({...db.products[1],id:'custom-mine',name:'My custom product'})
     db.rules=db.rules.filter(r=>r.id!=='post-shower')
     store.delete('pre-2.1-final')`,
  );
  const before = await idb.get(page, "state");
  const firstId = before.products[0].id;

  await page.reload();
  await page.locator("main").waitFor();

  const after = await idb.get(page, "state");
  expect(after.revision).toBe(2);

  // A snapshot of the pre-migration data exists and is the revision-1 copy.
  const snap = await idb.get(page, "pre-2.1-final");
  expect(snap?.revision).toBe(1);
  expect(snap.products.some((p: any) => p.id === "custom-mine")).toBe(true);

  // The user's own URL, price and custom product survive.
  const mine = after.products.find((p: any) => p.id === firstId);
  expect(mine.url).toBe("https://example.com/my-own-link");
  expect(mine.price).toBe(123);
  expect(after.products.some((p: any) => p.id === "custom-mine")).toBe(true);

  // No duplicate products, supplements or rules.
  for (const list of [after.products, after.supplements, after.rules]) {
    const ids = list.map((x: any) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  }

  // The post-shower routine is restored exactly once.
  expect(after.rules.filter((r: any) => r.id === "post-shower")).toHaveLength(
    1,
  );

  // Supplements are never auto-approved by the upgrade (B12, D3, magnesium stay pending).
  for (const id of ["b12", "d3", "magnesium"]) {
    const s = after.supplements.find((x: any) => x.id === id);
    if (s) expect(s.review).not.toBe("Approved");
  }

  // Re-running changes nothing.
  await page.reload();
  await page.locator("main").waitFor();
  const again = await idb.get(page, "state");
  expect(again.products.length).toBe(after.products.length);
  expect(again.rules.length).toBe(after.rules.length);
  expect(again.supplements.length).toBe(after.supplements.length);
});
