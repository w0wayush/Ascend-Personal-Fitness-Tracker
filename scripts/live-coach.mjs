// Exercise the running server using only synthetic tracker records.
import assert from "node:assert/strict";
const url = new URL("/api/coach", process.argv[2] || "http://127.0.0.1:4175");
async function call(body) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // Needed for a deployed site; the local preview does not ask for it.
      ...(process.env.ASCEND_ACCESS_CODE
        ? { "x-ascend-code": process.env.ASCEND_ACCESS_CODE }
        : {}),
    },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200, "Provider HTTP " + res.status);
  return res.json();
}
const date = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const prior = new Date(Date.parse(`${date}T12:00:00Z`) - 86400000)
  .toISOString()
  .slice(0, 10);
const activities = [date, prior].flatMap((d) =>
  [
    ["supp", "Creatine monohydrate"],
    ["step/pm/retinol", "Applied retinol"],
    ["step/hair/wash", "Washed hair"],
    ["step/hair/conditioner", "Applied conditioner"],
    ["gym", "Workout"],
  ].map(([id, title]) => ({ id, title, date: d })),
);
for (const [transcript, expected] of [
  [
    "Aaj maine creatine liya. I used retinol last night.",
    [
      ["supp", date],
      ["step/pm/retinol", prior],
    ],
  ],
  [
    "I washed my hair and applied conditioner.",
    [
      ["step/hair/wash", date],
      ["step/hair/conditioner", date],
    ],
  ],
  ["I might take creatine later.", []],
]) {
  const result = await call({
    mode: "batch",
    transcript,
    context: { date, activities },
  });
  assert.deepEqual(
    result.drafts.map((d) => [d.id, d.date]).sort(),
    expected.sort(),
  );
  for (const draft of result.drafts)
    assert.ok(transcript.toLowerCase().includes(draft.note.toLowerCase()));
  if (!expected.length) assert.ok(result.questions.length);
  console.log("PASS live structured update:", transcript);
}
const { topics } = await call({
  mode: "topics",
  question: "Aaj aur kitna protein chahiye?",
});
assert.ok(topics.includes("nutrition"));
const reply = await call({
  mode: "coach",
  question: "Aaj aur kitna protein chahiye?",
  context: { date, nutrition: { target: [115, 130], totals: { protein: 90 } } },
});
assert.match(reply.answer, /25|२५/);
console.log(
  "PASS live Hindi nutrition question with synthetic 25 g protein gap.",
);

