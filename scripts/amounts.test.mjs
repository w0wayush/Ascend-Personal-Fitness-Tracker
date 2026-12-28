import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Buffer } from "node:buffer";
globalThis.indexedDB = { open: () => ({}) };
const bundle = await build({
  stdin: {
    contents:
      'export * from "./src/amounts";export {initial} from "./src/model";export {localDrafts} from "./src/coach-data"',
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
const TODAY = "2026-12-28",
  PRIOR = "2026-12-27",
  db = m.initial();
const parse = (t, now) => m.parseAmounts(db, t, TODAY, now);
const brief = (t, now) =>
  parse(t, now).entries.map((e) =>
    [
      e.kind === "food"
        ? e.food + " " + e.grams
        : e.kind === "water"
          ? "water " + e.ml
          : e.kind === "sleep"
            ? e.bed + "-" + e.wake
            : "weight " + e.kg,
      e.date === TODAY ? "" : e.date,
    ]
      .filter(Boolean)
      .join(" @"),
  );

test("reads a mixed update in one go", () => {
  const r = parse("200 g paneer, 500 ml water, slept 2 to 9:30, weight 70.5");
  assert.deepEqual(
    brief("200 g paneer, 500 ml water, slept 2 to 9:30, weight 70.5"),
    ["Paneer 200", "water 500", "02:00-09:30", "weight 70.5"],
  );
  assert.deepEqual([r.questions, r.rest], [[], ""]);
});
test("units, word order, numbers and languages", () => {
  for (const [text, want] of [
    [
      "I had 200g of paneer for lunch and 1.5L water",
      ["Paneer 200", "water 1500"],
    ],
    ["paneer 200 g curd 100 g", ["Paneer 200", "Curd 100"]],
    ["had 200 g paneer 100 g curd", ["Paneer 200", "Curd 100"]],
    ["1,000 ml water", ["water 1000"]],
    ["half a litre of water + 2 glasses water", ["water 500", "water 500"]],
    [
      "300 ml doodh aur 150 gm rajma",
      ["Milk 300", "Kidney beans (cooked) 150"],
    ],
    [
      "maine 200 gram paneer khaya, do glass paani piya",
      ["Paneer 200", "water 500"],
    ],
    [
      "मैंने 200 ग्राम पनीर खाया और 500 मिली पानी पिया",
      ["Paneer 200", "water 500"],
    ],
    ["50 g soya chunks", ["Soy chunks (dry) 50"]],
    ["0.25 kg greek yogurt", ["Greek yogurt 250"]],
    ["my weight is 70.4 kg", ["weight 70.4"]],
  ])
    assert.deepEqual(brief(text), want, text);
});
test("sleep times and dates", () => {
  for (const [text, want] of [
    ["slept 11 to 7", ["23:00-07:00"]],
    ["slept from 12:30 am till 8.15 am", ["00:30-08:15"]],
    ["slept 23:30-06:45", ["23:30-06:45"]],
    ["slept at 2 and woke up at 9:30", ["02:00-09:30"]],
    ["raat 2 baje soya aur 9:30 baje utha", ["02:00-09:30"]],
    ["slept midnight to 8", ["00:00-08:00"]],
    ["last night I slept 2 to 9:30, 200 g curd", ["02:00-09:30", "Curd 200"]],
    ["yesterday I slept 2 to 9:30", ["02:00-09:30 @" + PRIOR]],
    [
      "last night I had 200 g curd and slept 2 to 9:30",
      ["Curd 200 @" + PRIOR, "02:00-09:30"],
    ],
  ])
    assert.deepEqual(brief(text), want, text);
  assert.deepEqual(
    brief("slept 2 to 9:30", "00:40"),
    ["02:00-09:30 @" + PRIOR],
    "a wake time still to come is the previous night",
  );
  for (const text of ["slept 7 hours", "slept 2 to 3 pm", "slept 25 to 9"]) {
    const r = parse(text);
    assert.equal(r.entries.length, 0, text);
    assert.match(r.questions[0], /What time/);
  }
});
test("a stated past date carries through its sentence only", () => {
  assert.deepEqual(brief("Yesterday 200 g paneer, 500 ml water. 100 g curd"), [
    "Paneer 200 @" + PRIOR,
    "water 500 @" + PRIOR,
    "Curd 100",
  ]);
});
test("plans, negations and questions are never drafted", () => {
  for (const text of [
    "I will eat 200 g paneer and 100 g curd",
    "didn't have 200 g paneer",
    "Did I have 200 g paneer, 500 ml water?",
    "need to drink 2 L water",
    "skipped 200 g curd",
  ]) {
    const r = parse(text);
    assert.equal(r.entries.length, 0, text);
    assert.ok(r.questions.length, text);
  }
  assert.deepEqual(
    brief("I didn't have curd but skipped it, then ate 200 g paneer"),
    ["Paneer 200"],
  );
});
test("asks instead of guessing", () => {
  for (const [text, re] of [
    ["200 g milk chocolate", /No saved food/],
    ["200 g pizza for lunch", /No saved food/],
    ["100 g cooked oats", /Oats \(dry\)/],
    ["a bowl of dal", /How many grams of Dal/],
    ["20 g protein", /No saved food/],
    ["bought 200 g paneer", /No saved food/],
    ["500 ml coconut water", /plain water/],
    ["weight 180 lbs", /in kg/],
    ["lost 2 kg weight", /in kg/],
    ["drank 500 ml", /amount of/],
    ["0 g paneer", /looks wrong/],
  ]) {
    const r = parse(text);
    assert.equal(r.entries.length, 0, text);
    assert.match(r.questions[0] || "", re, text);
  }
  const r = parse("200 g paneer with roti");
  assert.deepEqual([r.entries.length, r.questions.length], [1, 1]);
  assert.match(r.questions[0], /Not included: roti/);
});
test("activities are handed on with their date, and untouched without amounts", () => {
  const plain =
    "I washed my hair, then used conditioner and took 3 grams of creatine.";
  assert.equal(parse(plain).rest, plain);
  const r = parse(
    "Yesterday I had 200 g paneer, washed my hair and used conditioner",
  );
  assert.deepEqual(
    m.localDrafts(db, r.rest, TODAY).drafts.map((d) => [d.id, d.date]),
    [
      ["step/hair/wash", PRIOR],
      ["step/hair/conditioner", PRIOR],
    ],
  );
  assert.equal(
    parse("200 g paneer and I might use retinol").rest,
    "I might use retinol",
  );
});
test("saves all entries together or none", async () => {
  const s = structuredClone(db);
  s.water["2026-12-01"] = 0.5;
  const save = async (fn) => {
    const copy = structuredClone(s);
    fn(copy);
    Object.assign(s, copy);
  };
  const list = [
    {
      kind: "food",
      source: "x",
      date: "2026-12-01",
      food: "Paneer",
      grams: 200,
    },
    { kind: "water", source: "x", date: "2026-12-01", ml: 250 },
    {
      kind: "sleep",
      source: "x",
      date: "2026-12-01",
      bed: "23:00",
      wake: "07:30",
      quality: "Good",
    },
  ];
  await assert.rejects(
    m.applyAmounts(save, s, [
      ...list,
      { kind: "weight", source: "x", date: "2026-12-01", kg: 0 },
    ]),
    /Check the amount/,
  );
  assert.equal(s.meals.length, 0);
  await assert.rejects(
    m.applyAmounts(save, s, [{ ...list[0], date: "2999-01-01" }]),
    /today or an earlier/,
  );
  await m.applyAmounts(save, s, list);
  assert.deepEqual(
    [s.meals.length, s.water["2026-12-01"], s.sleep["2026-12-01"].hours],
    [1, 0.75, 8.5],
  );
});
