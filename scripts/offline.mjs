import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
await Promise.all([
  cp("icons", "dist/icons", { recursive: true }),
  cp("manifest.webmanifest", "dist/manifest.webmanifest"),
]);
const files = (await readdir("dist", { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile() && e.name !== "sw.js")
  .map((e) =>
    ((e.parentPath || e.path) + "/" + e.name)
      .replaceAll("\\", "/")
      .replace(/^.*?dist\//, "/"),
  )
  .sort();
const hash = createHash("sha256");
for (const f of files) hash.update(await readFile("dist" + f));
const name = "ascend-v2-" + hash.digest("hex").slice(0, 14);
const worker = await readFile("sw.js", "utf8");
await writeFile(
  "dist/sw.js",
  worker
    .replace('"__ASCEND_CACHE__"', JSON.stringify(name))
    .replace('["__ASCEND_ASSETS__"]', JSON.stringify(files)),
);
