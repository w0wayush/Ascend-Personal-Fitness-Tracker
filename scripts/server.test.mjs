import test from "node:test";
import assert from "node:assert/strict";
import handler from "../netlify/functions/ascend-ai.mjs";
import { validateDay, validateDrafts, withSafetyNote, FORBIDDEN_NOTE } from "../netlify/functions/lib/guard.mjs";

const DATE = "2026-12-07";
const PRIOR = "2026-12-06";
const KEY = "unit-test-placeholder-not-a-real-key";
const CODE = "unit-test-access-code";
const req = (method, body, code = CODE) =>
  new Request("https://ascend.example/api/coach", {
    method,
    headers: { "Content-Type": "application/json", Origin: "capacitor://localhost", ...(code ? { "X-Ascend-Code": code } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const useEnv = (values) => {
  globalThis.Netlify = { env: { get: (k) => ({ ASCEND_RETRY_MS: "0", ASCEND_ACCESS_CODE: CODE, ...values })[k] } };
};
const activities = [DATE, PRIOR].flatMap((date) =>
  [
    ["supp", "Creatine monohydrate"],
    ["step/pm/retinol", "Applied retinol"],
    ["step/hair/wash", "Washed hair"],
    ["step/hair/conditioner", "Applied conditioner"],
    ["gym", "Workout"],
    ["post-shower", "Post-shower moisturizing"],
  ].map(([id, title]) => ({ id, title, date })),
);
const completion = (content) => Response.json({ choices: [{ message: { content } }] });
const batch = (transcript, extra = {}) =>
  handler(req("POST", { mode: "batch", transcript, context: { date: DATE, activities, ...extra } }));

test("rejects missing credentials, wrong methods and bad input; supports native preflight", async () => {
  useEnv({});
  assert.equal((await handler(req("GET"))).status, 405);
  const missing = await handler(req("POST", { mode: "coach", question: "Today?" }));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "not_configured");
  const cors = await handler(req("OPTIONS"));
  assert.equal(cors.status, 204);
  assert.equal(cors.headers.get("access-control-allow-origin"), "capacitor://localhost");
  useEnv({ GROQ_API_KEY: KEY });
  assert.equal((await handler(req("POST", { mode: "nope", question: "x" }))).status, 400);
  assert.equal((await handler(req("POST", { mode: "coach", question: "   " }))).status, 400);
  assert.equal((await handler(req("POST", { mode: "batch", transcript: "x", context: { activities } }))).status, 400);
});

test("groq contract: key stays server side, request is minimal and structured", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  let seen;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return completion(JSON.stringify({ drafts: [{ date: DATE, id: "supp", note: "Aaj maine creatine liya" }], questions: [] }));
  });
  const res = await batch("Aaj maine creatine liya", { photos: ["data:image/png;base64,AAAA"], conditions: "private" });
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.equal(seen.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(seen.init.headers.Authorization, "Bearer " + KEY);
  assert.ok(!text.includes(KEY), "the provider key must never reach the browser");
  assert.equal(seen.body.response_format.type, "json_object");
  const sent = JSON.parse(seen.body.messages[1].content);
  assert.deepEqual(Object.keys(sent.context).sort(), ["activities", "date"]);
  assert.ok(!JSON.stringify(sent).includes("private") && !JSON.stringify(sent).includes("base64"));
  assert.deepEqual(JSON.parse(text).drafts, [{ id: "supp", date: DATE, note: "Aaj maine creatine liya" }]);
  assert.equal(JSON.parse(text)._meta.provider, "groq");
});

test("openai fallback sends store false", async (t) => {
  useEnv({ OPENAI_API_KEY: KEY });
  let body;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    body = JSON.parse(init.body);
    return completion(JSON.stringify({ topics: ["supplements", "invented-topic"] }));
  });
  const res = await handler(req("POST", { mode: "topics", question: "Which supplements?" }));
  assert.equal(body.store, false);
  assert.deepEqual((await res.json()).topics, ["supplements"]);
});

test("coach mode forwards only allowed topics and appends the safety note", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  let sent;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    sent = JSON.parse(JSON.parse(init.body).messages[1].content);
    return completion("You could consider ashwagandha for stress.");
  });
  const res = await handler(
    req("POST", { mode: "coach", question: "What should I apply tonight?", context: { date: DATE, skin: { retinol: true }, photos: ["x"], meds: "secret" } }),
  );
  const data = await res.json();
  assert.deepEqual(Object.keys(sent.context).sort(), ["date", "skin"]);
  assert.ok(data.answer.endsWith(FORBIDDEN_NOTE.trim()));
});

test("model output is checked and explicit completed clauses recover with the right date", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  t.mock.method(globalThis, "fetch", async () =>
    completion(
      JSON.stringify({
        drafts: [
          { date: DATE, id: "supp", note: "I might take creatine later" },
          { date: DATE, id: "gym", note: "I completed my workout" },
          { date: DATE, id: "step/pm/retinol", note: "I used retinol last night" },
          { date: DATE, id: "step/hair/wash", note: "never said this" },
        ],
        questions: [],
      }),
    ),
  );
  const res = await batch("I might take creatine later. I completed my workout. I used retinol last night.");
  const data = await res.json();
  assert.deepEqual(data.drafts, [
    { id: "gym", date: DATE, note: "I completed my workout" },
    { id: "step/pm/retinol", date: PRIOR, note: "I used retinol last night" },
  ]);
  assert.equal(data.rejected, 2, "the wrong-date model draft was replaced by a corrected review draft");
  assert.ok(data.questions.length >= 3, "each refused clause becomes a clarifying question");
});

test("retries rate limits and server errors, then succeeds", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) return new Response("", { status: 429 });
    if (calls === 2) return new Response("", { status: 503 });
    return completion(JSON.stringify({ topics: ["skin"] }));
  });
  const res = await handler(req("POST", { mode: "topics", question: "Retinol night?" }));
  assert.equal(res.status, 200);
  assert.equal(calls, 3);
});

test("clear, classified errors for auth, rate limit, outage and unreadable replies", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  const ask = () => handler(req("POST", { mode: "coach", question: "Anything missing today?" }));
  const mock = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 401 }));
  let body = await (await ask()).json();
  assert.deepEqual([body.code, body.retryable], ["provider_auth", false]);
  assert.equal(mock.mock.callCount(), 1, "credential errors are not retried");
  mock.mock.mockImplementation(async () => new Response("", { status: 429 }));
  let res = await ask();
  body = await res.json();
  assert.deepEqual([res.status, body.code, body.retryable], [429, "rate_limited", true]);
  mock.mock.mockImplementation(async () => { throw new TypeError("network down"); });
  res = await ask();
  body = await res.json();
  assert.deepEqual([res.status, body.code, body.retryable], [502, "provider_unavailable", true]);
  mock.mock.mockImplementation(async () => completion("not json"));
  res = await handler(req("POST", { mode: "batch", transcript: "I did my workout", context: { date: DATE, activities } }));
  body = await res.json();
  assert.deepEqual([body.code, body.retryable], ["invalid_response", true]);
});

test("guard handles English, Hindi and Hinglish updates on the right dates", () => {
  const run = (transcript, drafts) => validateDrafts({ drafts, transcript, today: DATE, activities });
  assert.equal(run("मैंने आज क्रिएटिन लिया", [{ id: "supp", date: DATE, note: "मैंने आज क्रिएटिन लिया" }]).drafts.length, 1);
  assert.equal(run("Kal raat maine retinol lagaya", [{ id: "step/pm/retinol", date: PRIOR, note: "Kal raat maine retinol lagaya" }]).drafts.length, 1);
  const corrected = run("Kal raat maine retinol lagaya", [{ id: "step/pm/retinol", date: DATE, note: "Kal raat maine retinol lagaya" }]).drafts;
  assert.equal(corrected.some((d) => d.date === DATE), false, "yesterday must not be recorded as today");
  assert.equal(corrected.some((d) => d.date === PRIOR), true, "explicit yesterday updates use the prior day");
  assert.equal(run("Aaj body lotion lagaya after shower", [{ id: "post-shower", date: DATE, note: "Aaj body lotion lagaya after shower" }]).drafts.length, 1);
  for (const plan of ["I will apply retinol tonight", "Should I use retinol?", "Maine retinol nahi lagaya", "kal retinol lagaunga"]) {
    assert.equal(run(plan, [{ id: "step/pm/retinol", date: DATE, note: plan }]).drafts.length, 0, plan);
  }
  const both = run("I washed my hair and applied conditioner", [
    { id: "step/hair/wash", date: DATE, note: "I washed my hair" },
    { id: "step/hair/conditioner", date: DATE, note: "applied conditioner" },
  ]);
  assert.equal(both.drafts.length, 2);
  const recovered = run("I washed my hair and applied conditioner", [
    { id: "step/hair/wash", date: DATE, note: "I washed my hair" },
  ]);
  assert.deepEqual(recovered.drafts.map((d) => d.id).sort(), ["step/hair/conditioner", "step/hair/wash"]);
});

test("forbidden supplements are never recommended without the safety note", () => {
  assert.ok(withSafetyNote("Try biotin for hair").includes(FORBIDDEN_NOTE.trim()));
  assert.equal(withSafetyNote("Take your approved creatine."), "Take your approved creatine.");
});

test("rate-limited groq falls back to OpenAI via the AI Gateway base URL", async (t) => {
  useEnv({ GROQ_API_KEY: KEY, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: "https://gateway.example/openai/v1/" });
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    urls.push(url);
    if (url.includes("groq")) {
      assert.equal(JSON.parse(init.body).reasoning_effort, "low");
      return new Response("", { status: 429 });
    }
    assert.equal(JSON.parse(init.body).reasoning_effort, undefined);
    return completion(JSON.stringify({ topics: ["sleep"] }));
  });
  const res = await handler(req("POST", { mode: "topics", question: "How did I sleep?" }));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(urls, ["https://api.groq.com/openai/v1/chat/completions", "https://gateway.example/openai/v1/chat/completions"]);
  assert.equal(body._meta.provider, "openai");
});

test("guard keeps decimals together, carries a stated date and refuses negations", () => {
  const run = (transcript, drafts = []) => validateDrafts({ drafts, transcript, today: DATE, activities }).drafts.map((d) => [d.id, d.date]);
  assert.deepEqual(run("I used 0.3% retinol last night"), [["step/pm/retinol", PRIOR]]);
  assert.deepEqual(run("Yesterday I did my workout and took creatine"), [["gym", PRIOR], ["supp", PRIOR]]);
  assert.deepEqual(run("Yesterday I did my workout and today I took creatine"), [["gym", PRIOR], ["supp", DATE]]);
  assert.deepEqual(run("Yesterday I did my workout. I took creatine."), [["gym", PRIOR], ["supp", DATE]]);
  for (const no of ["I hadn't used retinol", "I almost used retinol", "I did no workout", "I haven’t used retinol"])
    assert.deepEqual(run(no, [{ id: "step/pm/retinol", date: DATE, note: no }]), [], no);
});

test("a missed action is still recovered when the app offers its generic observation choice", () => {
  const offered = [...activities, { id: "note", title: "Explicit observation", date: DATE }];
  const run = (transcript) => validateDrafts({ drafts: [], transcript, today: DATE, activities: offered }).drafts.map((d) => d.id);
  assert.deepEqual(run("used conditioner"), ["step/hair/conditioner"]);
  assert.deepEqual(run("I did something else"), []);
});

test("the provider is never called without the owner's access code", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => (calls++, completion("Hello")));
  const ask = { mode: "coach", question: "Today?" };
  for (const [env, code, status, reason] of [
    [{ ASCEND_ACCESS_CODE: undefined }, CODE, 503, "access_not_configured"],
    [{ ASCEND_ACCESS_CODE: "short" }, "short", 503, "access_not_configured"],
    [{}, "", 401, "access_denied"],
    [{}, "wrong-code-of-any-length-at-all", 401, "access_denied"],
  ]) {
    useEnv({ GROQ_API_KEY: KEY, ...env });
    // Netlify passes a second argument; nothing in it may switch the check off.
    const res = await handler(req("POST", ask, code), { local: true });
    const body = await res.text();
    assert.equal(res.status, status);
    assert.equal(JSON.parse(body).code, reason);
    assert.ok(!body.includes(CODE));
  }
  assert.equal(calls, 0);
  useEnv({ GROQ_API_KEY: KEY });
  assert.equal((await handler(req("POST", { ...ask, pad: "x".repeat(70000) }))).status, 413);
  assert.equal(calls, 0);
  assert.equal((await handler(req("POST", ask))).status, 200);
  assert.equal(calls, 1);
  const cors = await handler(req("OPTIONS", undefined, ""));
  assert.match(cors.headers.get("access-control-allow-headers"), /X-Ascend-Code/);
});

const dayActivities = [DATE, PRIOR].flatMap((date) =>
  [["wake", "Wake", "09:45"], ["lunch", "Lunch", "13:30"], ["projects", "Projects", "23:00"], ["sleep", "Sleep", "02:00"], ["supp", "Creatine", "10:20"]]
    .map(([id, title, usual]) => ({ id, title, date, usual })),
);
test("a dictated day keeps only times, dates and words the user really said", () => {
  const run = (transcript, ...drafts) =>
    validateDay({ transcript, today: DATE, activities: dayActivities, drafts: drafts.map(([id, time, note, date = DATE]) => ({ id, time, note, date })) })
      .map((d) => [d.id, d.date, d.time]);
  const text = "got up at 10:10 am ate at 2 coding from 10:20 and crashed at 3:10 am";
  assert.deepEqual(
    run(text, ["wake", "10:10", "got up at 10:10 am"], ["lunch", "14:00", "ate at 2"], ["projects", "22:20", "coding from 10:20"], ["sleep", "03:10", "crashed at 3:10 am"]),
    [["wake", DATE, "10:10"], ["lunch", DATE, "14:00"], ["projects", DATE, "22:20"], ["sleep", DATE, "03:10"]],
  );
  assert.deepEqual(run(text, ["wake", "09:10", "got up at 10:10 am"]), [], "another time");
  assert.deepEqual(run(text, ["wake", "22:10", "got up at 10:10 am"]), [], "the other half of the day");
  assert.deepEqual(run(text, ["lunch", "13:00", "had lunch at 1"]), [], "words not said");
  assert.deepEqual(run(text, ["lunch", "14:00", "ate at 2", PRIOR]), [], "a day not mentioned");
  assert.deepEqual(run(text, ["supp", "14:00", "ate at 2"]), [], "supplements are never inferred");
  assert.deepEqual(run("I might eat at 2", ["lunch", "14:00", "I might eat at 2"]), [], "plans");
});
test("day mode sends usual times, nothing private, and filters the reply", async (t) => {
  useEnv({ GROQ_API_KEY: KEY });
  let sent;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    sent = JSON.parse(JSON.parse(init.body).messages[1].content);
    return completion(JSON.stringify({ drafts: [{ id: "lunch", date: DATE, time: "14:00", note: "ate at 2" }, { id: "wake", date: DATE, time: "08:00", note: "ate at 2" }] }));
  });
  const res = await handler(req("POST", { mode: "day", transcript: "ate at 2", context: { date: DATE, activities: dayActivities.map((a) => ({ ...a, note: "private" })), conditions: "private" } }));
  assert.deepEqual((await res.json()).drafts, [{ id: "lunch", date: DATE, time: "14:00", note: "ate at 2" }]);
  assert.equal(sent.context.activities[0].usual, "09:45");
  assert.ok(!JSON.stringify(sent).includes("private"));
});
