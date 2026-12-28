import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Buffer } from "node:buffer";

// The engine is TypeScript, so bundle it in memory. Opening storage is stubbed: nothing here touches it.
globalThis.indexedDB = { open: () => ({}) };
const bundle = await build({
  stdin: {
    contents:
      'export * from "./src/insights";export {initial,schema,migrate,planned,shift,dow,isLate,occursAt,nightEnds} from "./src/model";export {relevantData,localDrafts} from "./src/coach-data";export {parseDay,applyDay,plainDates,isReport} from "./src/day"',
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

const done = (time) => ({ status: "Completed", note: "", time });
test("bedtimes after 5 AM belong to the evening before, only for sleep and wind-down", () => {
  assert.equal(m.occursAt("2026-11-12", "06:30", "sleep"), "2026-11-13T06:30");
  assert.equal(m.occursAt("2026-11-12", "05:00", "wind"), "2026-11-13T05:00");
  assert.equal(m.occursAt("2026-11-12", "22:30", "sleep"), "2026-11-12T22:30");
  assert.equal(m.occursAt("2026-11-12", "06:30", "am"), "2026-11-12T06:30");
  assert.equal(m.occursAt("2026-11-12", "04:59", "am"), "2026-11-13T04:59");
  const db = m.initial(),
    sleep = db.rules.find((r) => r.id === "sleep");
  for (const [t, end] of [
    ["02:00", "05:00"],
    ["22:30", "05:00"],
    ["04:30", "07:30"],
    ["10:30", "12:00"],
  ]) {
    sleep.time = t;
    assert.equal(m.nightEnds(db), end, t);
  }
});

test("sleep is drafted from Sleep and Wake activities, never saved or overwritten", () => {
  const db = workspace();
  const night = (i, bed, wake) => {
    db.tasks[back(i + 1) + "/sleep"] = done(bed);
    db.tasks[back(i) + "/wake"] = done(wake);
  };
  night(10, "05:30", "12:00");
  night(8, "23:30", "07:00");
  night(6, "06:10", "08:10"); // Too short to be a night.
  night(4, "04:00", "11:00");
  db.sleep[back(4)] = {
    bed: "03:00",
    wake: "11:00",
    hours: 8,
    quality: "Good",
  };
  db.tasks[back(3) + "/sleep"] = done("04:00"); // No wake time on the next day.
  night(1, "02:00", "09:45"); // Both still the planned times, so nothing is known.
  const before = JSON.stringify(db);
  assert.deepEqual(
    m.sleepDrafts(db, TODAY).map((n) => [n.date, n.hours, n.odd]),
    [
      [back(10), 6.5, false],
      [back(8), 7.5, false],
      [back(6), 2, true],
    ],
  );
  assert.equal(JSON.stringify(db), before, "nothing is written");
  assert.ok(m.gaps(db, TODAY).some((g) => /is 2 hours/.test(g)));
  // Ticking Sleep just before Wake in the morning says nothing about bedtime.
  db.tasks[back(3) + "/sleep"] = {
    status: "Completed",
    note: "",
    doneAt: ist(back(2), "10:58"),
  };
  db.tasks[back(2) + "/wake"] = done("11:00");
  const late = m.sleepDrafts(db, TODAY).find((n) => n.date === back(2));
  assert.equal(late.bed, "02:00");
  assert.match(late.note, /Bedtime is planned/);
});

test("five steady late nights move wake, sleep and wind-down together; scattered ones do not", () => {
  const log = (beds, wakes) => {
    const db = workspace();
    beds.forEach(
      (bed, i) =>
        (db.sleep[back(i + 1)] = {
          bed,
          wake: wakes[i],
          hours: 8.2,
          quality: "Fair",
        }),
    );
    return db;
  };
  const db = log(
    ["05:10", "04:10", "04:40", "06:20", "03:00"],
    ["13:15", "12:00", "11:40", "14:30", "11:00"],
  );
  const p = m.proposals(db, TODAY).find((x) => x.key === "sleep-align");
  assert.deepEqual(
    p.changes.map((c) => [c.id, c.before, c.after]),
    [
      ["wake", "09:45", "12:00"],
      ["sleep", "02:00", "04:40"],
      ["wind", "01:00", "03:40"],
    ],
  );
  m.applyChanges(db, p.changes);
  m.schema.parse(db);
  const wild = log(
    ["21:00", "01:00", "05:00", "09:00", "13:00"],
    ["05:00", "09:00", "13:00", "17:00", "21:00"],
  );
  assert.ok(!keys(wild).includes("sleep-align"));
});

test("exercise names share one history and sets come back line by line", () => {
  const db = workspace();
  const add = (date, name, sets, reps, weight) =>
    db.workouts.push({ date, name, sets, reps, weight, rpe: 0, note: "" });
  add(back(9), "Squat", 1, 5, 90);
  add(back(5), "Narrow leg press", 1, 11, 65);
  add(back(5), "Narrow leg press", 1, 11, 65);
  add(back(5), "Narrow  Leg press ", 1, 7, 95);
  assert.deepEqual(m.exercises(db), ["Narrow leg press", "Squat"]);
  assert.equal(m.exerciseName(db, " NARROW LEG  PRESS"), "Narrow leg press");
  assert.equal(m.exerciseName(db, "leg curl"), "Leg curl", "plan spelling");
  assert.equal(m.exerciseName(db, " New  move "), "New move");
  assert.deepEqual(m.lastSets(db, "narrow leg press", TODAY), [
    { sets: 2, reps: 11, weight: 65 },
    { sets: 1, reps: 7, weight: 95 },
  ]);
  assert.deepEqual(m.lastSets(db, "Squat", back(10)), []);
});

const lateWeek = (n) => {
  const db = workspace(),
    at = {
      wake: "12:40",
      am: "13:00",
      work: "13:30",
      gym: "20:30",
      dinner: "23:10",
      wind: "03:20",
      sleep: "04:10",
    };
  for (let i = 1; i <= n; i++)
    for (const [id, time] of Object.entries(at))
      if (db.history[back(i)].some((r) => r.id === id))
        db.tasks[back(i) + "/" + id] = { status: "Completed", note: "", time };
  return db;
};
test("a whole routine is fitted to recorded days as one proposal, only on approval", () => {
  assert.deepEqual(keys(lateWeek(4)), [], "four days are not a pattern");
  const db = lateWeek(10),
    before = structuredClone(db),
    list = m.proposals(db, TODAY),
    p = list.find((x) => x.key === "day-fit");
  assert.ok(p);
  assert.deepEqual(db, before, "suggesting changes nothing");
  assert.equal(
    list.filter((x) => x.changes.some((c) => c.kind === "time")).length,
    1,
  );
  const to = Object.fromEntries(p.changes.map((c) => [c.id, c.after]));
  assert.equal(to.wake, "12:40");
  assert.equal(to.work, "13:30");
  assert.equal(to.sleep, "04:10");
  assert.equal(to.gym, undefined, "already on time");
  assert.ok(to.lunch > "13:30" && to.lunch < "20:30", "unrecorded keeps place");
  assert.ok(!Object.keys(to).some((id) => id.startsWith("supp")));
  m.applyChanges(db, p.changes);
  m.schema.parse(db);
  const times = db.rules.map((r) => r.time);
  for (const c of p.changes)
    assert.equal(times.filter((t) => t === c.after).length, 1, c.id);
  assert.ok(!keys(db).includes("day-fit"), "settled once applied");
});
test("weekends are learned apart, offered after weekdays and leave weekdays alone", () => {
  const db = lateWeek(14),
    weekendDay = (d) => [0, 6].includes(m.dow(d)),
    late = { wake: "15:20", am: "15:50", wind: "05:00", sleep: "05:40" };
  for (const k of Object.keys(db.tasks)) {
    const [d, id] = k.split("/");
    if (weekendDay(d) && late[id]) db.tasks[k].time = late[id];
  }
  const day = m.proposals(db, TODAY).find((p) => p.key === "day-fit");
  assert.equal(day.changes.find((c) => c.id === "wake").after, "12:40");
  assert.ok(!keys(db).includes("weekend-fit"), "one step at a time");
  m.applyChanges(db, day.changes);
  const p = m.proposals(db, TODAY).find((x) => x.key === "weekend-fit");
  assert.ok(p.changes.every((c) => c.kind === "weekend" && c.id !== "work"));
  const weekdays = db.rules.map((r) => r.time);
  m.applyChanges(db, p.changes);
  m.schema.parse(db);
  const at = (d, id) => m.planned(db, d).find((r) => r.id === id).time;
  assert.equal(at("2026-12-26", "wake"), "15:20");
  assert.equal(at("2026-12-27", "sleep"), "05:40");
  assert.equal(at("2026-12-28", "wake"), "12:40");
  assert.deepEqual(
    db.rules.map((r) => r.time),
    weekdays,
  );
  for (const d of ["2026-12-26", "2026-12-28"]) {
    const t = m.planned(db, d).map((r) => r.time);
    assert.equal(new Set(t).size, t.length, "no two reminders share a minute");
  }
  assert.ok(!keys(db).includes("weekend-fit"), "settled once applied");
  // Undo restores "same as weekdays".
  m.applyChanges(db, m.reversed(p.changes));
  assert.equal(at("2026-12-26", "wake"), "12:40");
});
test("scattered days do not rebuild the routine", () => {
  const db = lateWeek(10);
  let i = 0;
  for (const k of Object.keys(db.tasks))
    db.tasks[k].time = ["06:00", "10:30", "15:00", "19:30", "23:30"][i++ % 5];
  assert.ok(!keys(db).includes("day-fit"));
});
test("a spoken day becomes timed activities on the stated date", () => {
  const db = workspace(),
    read = (t) => m.parseDay(db, t, TODAY),
    brief = (t) =>
      read(t).entries.map((e) => [e.date.slice(5), e.id, e.time].join(" "));
  // Dictation gives no punctuation.
  assert.deepEqual(
    brief(
      "On 20th December I woke up at 10:10 a.m. had lunch at 1 went to gym at 7:40 PM dinner at 10:20 PM and slept at 3 AM",
    ),
    [
      "12-20 wake 10:10",
      "12-20 lunch 13:00",
      "12-20 gym 19:40",
      "12-20 dinner 22:20",
      "12-20 sleep 03:00",
    ],
  );
  assert.match(
    read("On 20 December started work at 11 am").questions[0],
    /Not in your routine/,
    "work is not planned on Sunday",
  );
  assert.deepEqual(brief("yesterday I slept at 3 am woke up at 10:10"), [
    "12-26 sleep 03:00",
    "12-27 wake 10:10",
  ]);
  assert.deepEqual(brief("December 21, at 11 am I started work"), [
    "12-21 work 11:00",
  ]);
  assert.equal(m.plainDates("31 December", TODAY), "2025-12-31");
  // Nothing doubtful is drafted, and amounts stay for the amount reader.
  assert.deepEqual(brief("yesterday I didn't go to gym at 8 pm"), []);
  for (const t of [
    "slept 2 to 9:30, 200 g paneer",
    "how much protein remains?",
  ]) {
    const { unsure, ...out } = read(t);
    assert.deepEqual(out, { entries: [], questions: [], rest: t });
  }
  assert.equal(
    read("On 20 December gym at 8 pm. Drank 500 ml water").rest,
    "On 2026-12-20, Drank 500 ml water",
  );
});
test("one button tells a report from a question, and nothing said is dropped silently", () => {
  const db = workspace(),
    is = (t) => m.isReport(db, t, TODAY);
  for (const t of [
    "yesterday I woke up at 10:10 and started work at 11",
    "200 g paneer",
    "came home and crashed at 3 am",
    "I finished morning skincare",
  ])
    assert.ok(is(t), t);
  for (const t of [
    "",
    "What is due today?",
    "what should I do at 9 pm",
    "how much protein remains",
    "Is tonight a retinol night?",
  ])
    assert.ok(!is(t), t);
  const r = m.parseDay(
    db,
    "yesterday worked from 11 to 7 did my morning skincare had lunch at 2 pm lunch at 5 pm",
    TODAY,
  );
  assert.deepEqual(
    r.entries.map((e) => [e.id, e.time]),
    [
      ["am", ""],
      ["lunch", "14:00"],
    ],
  );
  // 27 December is a Sunday without work, and the second lunch has no free place.
  assert.equal(r.questions.length, 2);
  assert.ok(r.unsure);
});
test("a reviewed day saves with its times, keeps old notes and refuses the future", () => {
  const db = workspace(),
    d = back(3),
    row = (id, time, date = d) => ({ id, title: id, date, time, source: "x" });
  db.tasks[d + "/gym"] = { status: "Pending", note: "kept" };
  m.applyDay(db, [row("gym", "20:45"), row("wake", "10:10")]);
  m.schema.parse(db);
  assert.equal(db.tasks[d + "/gym"].time, "20:45");
  assert.equal(db.tasks[d + "/gym"].note, "kept");
  assert.equal(db.tasks[d + "/wake"].status, "Completed");
  assert.throws(
    () => m.applyDay(db, [row("gym", "20:00", "2999-01-01")]),
    /future/,
  );
  m.applyDay(db, [row("gym", "")]);
  assert.equal(db.tasks[d + "/gym"].time, "20:45", "no time keeps the old one");
});
