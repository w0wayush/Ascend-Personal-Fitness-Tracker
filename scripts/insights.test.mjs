import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Buffer } from "node:buffer";

// The engine is TypeScript, so bundle it in memory. Opening storage is stubbed: nothing here touches it.
globalThis.indexedDB = { open: () => ({}) };
const bundle = await build({
  stdin: {
    contents:
      'export * from "./src/insights";export {initial,schema,migrate,planned,shift,dow} from "./src/model";export {relevantData,localDrafts} from "./src/coach-data"',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "error",
});
const m = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const TODAY = "2026-12-28"; // Monday
const back = (n) => m.shift(TODAY, -n);
const keys = (db) => m.proposals(db, TODAY).map((p) => p.key);
function workspace(days = 28) {
  const db = m.initial();
  for (let i = 1; i <= days; i++) db.history[back(i)] = m.planned(db, back(i));
  return db;
}
const use = (db, d) =>
  (db.tasks[d + "/lunch"] = { status: "Completed", note: "" });
const ist = (d, t) => new Date(d + "T" + t + ":00+05:30").toISOString();

test("a new or silent workspace produces no suggestions", () => {
  assert.deepEqual(keys(m.initial()), []);
  const silent = workspace();
  assert.deepEqual(
    keys(silent),
    [],
    "backfilled days without entries are not failures",
  );
  assert.equal(m.adherence(silent, TODAY).days, 0);
  assert.match(
    m.gaps(silent, TODAY)[0],
    /28 of the last 28 days have no routine entries/,
  );
});

test("short sleep suggests one small step, needs five nights and handles midnight", () => {
  const db = workspace();
  const night = (i) =>
    (db.sleep[back(i)] = {
      bed: i % 2 ? "23:50" : "00:10",
      wake: "06:00",
      hours: 6,
      quality: "Fair",
    });
  for (let i = 1; i <= 4; i++) night(i);
  assert.deepEqual(keys(db), []);
  night(5);
  const [p] = m.proposals(db, TODAY);
  assert.equal(p.key, "sleep-earlier");
  assert.deepEqual(p.changes[0], {
    kind: "time",
    id: "sleep",
    before: "02:00",
    after: "23:20",
  });
  assert.equal(p.changes[1].id, "wind");
  m.applyChanges(db, p.changes);
  m.schema.parse(db);
  assert.equal(db.rules.find((r) => r.id === "sleep").time, "23:20");
  m.applyChanges(db, m.reversed(p.changes));
  assert.equal(db.rules.find((r) => r.id === "sleep").time, "02:00");
  assert.equal(db.rules.find((r) => r.id === "wind").time, "01:00");
});

test("tick times teach a new time, but catch-up ticks and scattered times do not", () => {
  const at = (times, burst = false) => {
    const db = workspace();
    times.forEach((t, i) => {
      const d = back(i + 1);
      db.tasks[d + "/am"] = {
        status: "Completed",
        note: "",
        time: "10:00",
        doneAt: ist(d, t),
      };
      if (burst)
        for (const id of ["wake", "hair"])
          db.tasks[d + "/" + id] = {
            status: "Completed",
            note: "",
            doneAt: ist(d, t),
          };
    });
    return m.proposals(db, TODAY);
  };
  const [p] = at(["11:05", "11:10", "11:20", "11:00", "11:15"]);
  assert.equal(p.key, "time:am");
  assert.equal(p.changes[0].after, "11:10");
  assert.equal(p.evidence.length, 5);
  assert.deepEqual(at(["11:05", "11:10", "11:20", "11:00", "11:15"], true), []);
  assert.deepEqual(at(["08:00", "11:10", "14:20", "11:00", "17:15"]), []);
  assert.deepEqual(at(["11:05", "11:10", "11:20", "11:00"]), []);
});

test("training days swap only on repeated evidence", () => {
  const db = workspace();
  // Thursday is planned and never trained while Sunday, a rest day, is.
  for (let i = 1; i <= 28; i++) {
    const d = back(i);
    use(db, d);
    if ([0, 1, 2, 5].includes(m.dow(d)))
      db.workouts.push({
        date: d,
        name: "Leg press",
        sets: 3,
        reps: 10,
        weight: 80,
        rpe: 7,
        note: "",
      });
    if (m.dow(d) === 6)
      db.tasks[d + "/gym"] = { status: "Completed", note: "" };
  }
  const p = m.proposals(db, TODAY).find((x) => x.key.startsWith("swap:"));
  assert.equal(p.key, "swap:4:0");
  const plan = [...db.profile.plan];
  m.applyChanges(db, p.changes);
  assert.equal(db.profile.plan[4], plan[0]);
  assert.equal(db.profile.plan[0], plan[4]);
});

test("only explicit skips pause a weekday, never supplements or care", () => {
  const db = workspace();
  for (let i = 1; i <= 28; i++) {
    use(db, back(i));
    if (m.dow(back(i)) === 5)
      for (const id of ["projects", "am", "supp"])
        db.tasks[back(i) + "/" + id] = { status: "Skipped", note: "" };
  }
  assert.deepEqual(
    keys(db),
    ["days:projects:5"],
    "unrecorded days for every other routine are ignored",
  );
});

test("answers are remembered, stale plans are refused and supplements cannot be changed", () => {
  const db = workspace();
  db.checks.push({
    date: back(2),
    weight: 80.4,
    waist: 0,
    skin: 0,
    scalp: "",
    shedding: "",
    haircut: "",
    styling: 0,
    note: "",
    photo: "",
    kind: "Physique",
  });
  const [p] = m.proposals(db, TODAY);
  assert.equal(p.key, "weight:80.4");
  db.planLog.push({
    id: "x",
    key: p.key,
    date: TODAY,
    title: p.title,
    evidence: p.evidence,
    status: "Dismissed",
    changes: p.changes,
  });
  assert.deepEqual(keys(db), []);
  db.profile.weight = 90;
  assert.throws(() => m.applyChanges(db, p.changes), /has changed since/);
  const supp = db.rules.find((r) => r.id === "supp");
  assert.throws(
    () =>
      m.applyChanges(db, [
        { kind: "time", id: "supp", before: supp.time, after: "09:00" },
      ]),
    /only changed in Routines/,
  );
  m.schema.parse(db);
});

test("older backups without the new fields still restore", () => {
  const old = structuredClone(m.initial());
  delete old.planLog;
  assert.deepEqual(m.migrate(old).planLog, []);
});

test("next-set hints respect rep range, effort and pain notes", () => {
  const db = workspace();
  const add = (d, reps, rpe, note = "") =>
    db.workouts.push({
      date: d,
      name: "Leg press",
      sets: 3,
      reps,
      weight: 80,
      rpe,
      note,
    });
  add(back(10), 12, 8);
  assert.match(m.lastTime(db, "leg press", TODAY, 12).hint, /82\.5 kg/);
  add(back(5), 12, 10);
  assert.equal(m.lastTime(db, "Leg press", TODAY, 12).hint, "");
  add(back(1), 12, 7, "knee pain");
  assert.match(m.lastTime(db, "Leg press", TODAY, 12).hint, /pain/);
  assert.equal(m.lastTime(db, "Row", TODAY, 12), null);
});

test("coach context reports missing entries as missing, not zero", () => {
  const c = m.relevantData(m.initial(), TODAY, [
    "hydration",
    "nutrition",
    "progress",
  ]);
  assert.equal(c.hydration.litres, null);
  assert.equal(c.hydration.week[3].litres, null);
  assert.equal(c.nutrition.totals, "Nothing logged yet");
  assert.equal(c.progress.week[0].protein, null);
});

test("on-device parsing keeps decimals and a stated past date", () => {
  const db = m.initial();
  assert.deepEqual(
    m
      .localDrafts(db, "I used 0.3% retinol last night", TODAY)
      .drafts.map((d) => [d.id, d.date]),
    [["step/pm/retinol", back(1)]],
  );
  assert.deepEqual(
    m
      .localDrafts(
        db,
        "Yesterday I washed my hair and used conditioner. I had no lunch.",
        TODAY,
      )
      .drafts.map((d) => [d.id, d.date]),
    [
      ["step/hair/wash", back(1)],
      ["step/hair/conditioner", back(1)],
    ],
  );
});
