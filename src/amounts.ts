// Reads amounts such as "200 g paneer, 500 ml water, slept 2 to 9:30, weight 70.5" on the device.
// It only drafts entries for review. Anything planned, negated, unmatched or incomplete becomes a
// question, and text that is not an amount is handed back unchanged for the activity parser.
import { dateAt, shift, type DB } from "./model";
import { suppIds, taskId } from "./release";
import { candidates, localDrafts } from "./coach-data";
import {
  evidenceFor,
  expectedDate,
  isUncertain,
  LAST_NIGHT,
  TODAY,
} from "../netlify/functions/lib/guard.mjs";

export type Amount = { source: string; date: string } & (
  | { kind: "food"; food: string; grams: number; hint?: string }
  | { kind: "water"; ml: number; hint?: string }
  | { kind: "sleep"; bed: string; wake: string; quality: string }
  | { kind: "weight"; kg: number }
);

const words: Record<string, number> = {
  half: 0.5,
  "half a": 0.5,
  aadha: 0.5,
  आधा: 0.5,
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  एक: 1,
  two: 2,
  do: 2,
  दो: 2,
  three: 3,
  teen: 3,
  तीन: 3,
  four: 4,
  char: 4,
  चार: 4,
  five: 5,
  paanch: 5,
  पांच: 5,
  six: 6,
  seven: 7,
  eight: 8,
};
const NUM =
  "\\d+\\s*/\\s*\\d+|\\d+(?:\\.\\d+)?|" +
  Object.keys(words)
    .sort((a, b) => b.length - a.length)
    .join("|");
const UNIT =
  "kilograms?|kilos?|kgs?|किलो|grams?|gms?|gr|g|ग्राम|millilit(?:er|re)s?|mls?|मिली|lit(?:er|re)s?|ltrs?|l|लीटर|glass(?:es)?|gilaa?s|गिलास";
const amountRe = () =>
  new RegExp(
    "(^|[^\\p{L}\\p{M}\\d./])(" + NUM + ")\\s*(" + UNIT + ")(?![\\p{L}\\p{M}])",
    "giu",
  );
const toNumber = (s: string) => {
  const t = s.toLowerCase().replace(/\s+/g, " ");
  if (t in words) return words[t];
  const [a, b] = t.split("/").map(Number);
  return b === undefined ? a : a / b;
};
const WATER = /\bwater\b|\bpaa?ni\b|पानी/iu;
const VERB =
  /\b(?:had|ate|eaten|drank|drunk|took|consumed|slept|weighed|khaya|khayi|khaye|piya|pee|liya|soya|soyi)\b|खाया|खाई|पिया|लिया|सोया|सोई/iu;
// Words that add nothing to a food match. Any other leftover word means the food may be something else.
const FILLER = new Set(
  (
    "i i've ive we my me the a an some of for in at with to and also just about around approx approximately roughly nearly only more plus then " +
    "had have ate eaten eat drank drunk took taken consumed logged log add " +
    "breakfast lunch dinner snack snacks meal brunch morning afternoon evening night today yesterday last this pre post workout gym after before from on " +
    "fresh plain homemade raw dry cooked boiled maine mene aaj kal raat subah shaam dopahar ko mein me ka ki ke khaya khayi khaye piya liya tha thi hai " +
    "मैंने आज कल रात सुबह शाम दोपहर को में का की के खाया खाई पिया लिया"
  ).split(" "),
);
const COUNT =
  /^(?:\d+|bowls?|katori|plates?|cups?|glass(?:es)?|pieces?|scoops?|servings?|handful|spoons?|tbsp|tsp|one|two|three|ek|do|teen)$/i;
const alias: Record<string, string> = {
  पनीर: "paneer",
  doodh: "milk",
  दूध: "milk",
  dahi: "curd",
  दही: "curd",
  daal: "dal",
  दाल: "dal",
  chana: "chickpea",
  chole: "chickpea",
  chhole: "chickpea",
  चना: "chickpea",
  छोले: "chickpea",
  rajma: "kidney bean",
  राजमा: "kidney bean",
  soya: "soy",
  soyabean: "soy",
  yoghurt: "yogurt",
  oat: "oat",
  ओट्स: "oat",
};
const tokens = (s: string) =>
  (s.toLowerCase().match(/[\p{L}\p{M}\d']+/gu) || [])
    .flatMap((w) => (alias[w] || w).split(" "))
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
const filler = (w: string) => FILLER.has(w) || FILLER.has(w + "s");
type Match = { food: string; extra: string } | { ask: string };
function matchFood(db: DB, text: string): Match | null {
  const said = tokens(text),
    hits = db.foods
      .map((f) => ({
        name: f.name,
        need: tokens(f.name.replace(/\([^)]*\)/g, " ")),
        state: /\((dry|raw|cooked)\)/i.exec(f.name)?.[1].toLowerCase(),
      }))
      .filter((f) => f.need.length && f.need.every((w) => said.includes(w)))
      .sort((a, b) => b.need.length - a.need.length);
  if (!hits.length) return null;
  const best = hits.filter((h) => h.need.length === hits[0].need.length);
  if (best.length > 1)
    return {
      ask: "Which food was it, " + best.map((b) => b.name).join(" or ") + "?",
    };
  const { name, need, state } = best[0];
  const other =
    said.includes("cooked") || said.includes("boiled")
      ? "cooked"
      : said.includes("dry") || said.includes("raw")
        ? "dry"
        : "";
  if (state && other && (state === "raw" ? "dry" : state) !== other)
    return {
      ask:
        "Your saved food is " +
        name +
        ", but you wrote “" +
        other +
        "”. Add the right version in Nutrition, Custom food.",
    };
  const left = (s: string) =>
    tokens(s).filter((w) => !need.includes(w) && !filler(w));
  const [head, ...tail] = text.split(/\s+with\s+/i);
  if (!left(text).length) return { food: name, extra: "" };
  // "200 g paneer with roti" keeps the paneer and says the roti was left out.
  if (
    tail.length &&
    !left(head).length &&
    need.every((w) => tokens(head).includes(w))
  )
    return { food: name, extra: left(tail.join(" ")).join(" ") };
  return null;
}

const T = "(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?(?:\\s*(?:baje|बजे))?";
const SLEPT = /\b(?:slept|soyi|soya(?!\s*(?:chunk|bean|milk)))\b|सोया|सोई/iu;
const RANGE = new RegExp(T + "\\s*(?:to|till|until|se|से|-|–|—)\\s*" + T, "iu");
const pad = (h: number, m: string) =>
  String(h).padStart(2, "0") + ":" + (m || "00");
// Bare hours are read as a night's sleep: bed between 7 PM and 7 AM, waking between 3 AM and 3 PM.
function clockOf(h: string, m: string, half: string, isBed: boolean) {
  const n = +h;
  if (n > 23 || +(m || 0) > 59) return "";
  if (half) {
    if (n < 1 || n > 12) return "";
    return pad((n % 12) + (half.toLowerCase() === "pm" ? 12 : 0), m);
  }
  if (n > 12 || (h.length === 2 && h[0] === "0")) return pad(n, m);
  const am = n % 12;
  return pad(isBed ? (am < 7 ? am : am + 12) : am >= 3 ? am : am + 12, m);
}
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);

function normalise(text: string) {
  return text
    .replace(/\b([ap])\.m\.?/gi, "$1m")
    .replace(
      /(^|\s)(\d{1,3}),(\d{3})(?=\s*(?:g|gms?|grams?|mls?)\b)/gi,
      "$1$2$3",
    )
    .replace(/\bmidnight\b/gi, "12 am")
    .replace(/\bnoon\b/gi, "12 pm")
    .replace(
      new RegExp(
        "(?:slept|went to (?:bed|sleep)|fell asleep)\\s*(?:at|around|by)?\\s*(" +
          T +
          ")\\s*(?:,|and|then)*\\s*(?:i\\s+)?(?:woke|got)(?:\\s+up)?\\s*(?:at|around|by)?\\s*(" +
          T +
          ")",
        "giu",
      ),
      (_, bed, _a, _b, _c, wake) =>
        "slept " + bed.trim() + " to " + wake.trim(),
    )
    .replace(
      new RegExp(
        "(" +
          T +
          ")\\s*(?:soya|soyi|सोया|सोई)\\s*(?:,|aur|और)*\\s*(" +
          T +
          ")\\s*(?:utha|uthi|उठा|उठी)",
        "giu",
      ),
      (_, bed, _a, _b, _c, wake) =>
        "slept " + bed.trim() + " to " + wake.trim(),
    );
}
// "200 g paneer 100 g curd" has two amounts and no separator.
function separate(clause: string) {
  const found = [...clause.matchAll(amountRe())];
  if (found.length < 2) return [clause];
  const at = found.map((m) => m.index + m[1].length);
  if (!tokens(clause.slice(0, at[0])).some((w) => !filler(w)))
    return at.map((p, i) => clause.slice(i ? p : 0, at[i + 1]).trim());
  const ends = found.map((m) => m.index + m[0].length);
  if (!tokens(clause.slice(ends.at(-1))).some((w) => !filler(w)))
    return ends.map((p, i) =>
      clause
        .slice(i ? ends[i - 1] : 0, i === ends.length - 1 ? undefined : p)
        .trim(),
    );
  return [clause];
}

export function parseAmounts(
  db: DB,
  text: string,
  today: string,
  now = "23:59",
) {
  const entries: Amount[] = [],
    questions: string[] = [],
    runs: string[] = [];
  let touched = false;
  const parts = normalise(text).split(/((?:[;।\n?]|\.(?!\d))+)/u);
  for (let s = 0; s < parts.length; s += 2) {
    const asked = (parts[s + 1] || "").includes("?"),
      bits = parts[s].split(
        /(\s*[,+&]\s*|\s+(?:and|aur|और|then|phir|फिर)\s+)/iu,
      );
    let date = today,
      lastNight = false,
      unsure = asked,
      run = "",
      runDate = today;
    const flush = () => {
      if (tokens(run).some((w) => !filler(w)))
        runs.push(
          (runDate !== today &&
          expectedDate(run, today) === today &&
          !TODAY.test(run)
            ? "On " + runDate + " "
            : "") +
            run.trim() +
            (asked ? "?" : ""),
        );
      run = "";
    };
    for (let i = 0; i < bits.length; i += 2)
      for (const [n, clause] of separate(bits[i]).entries()) {
        if (!clause.trim()) continue;
        const source = clause.trim(),
          range = RANGE.exec(clause),
          slept = SLEPT.test(clause) || (range && /\bsleep\b/i.test(clause)),
          night = /last night|kal raat|बीती रात|कल रात/iu.test(clause);
        if (
          LAST_NIGHT.test(clause) ||
          TODAY.test(clause) ||
          /\b\d{4}-\d{2}-\d{2}\b/.test(clause)
        ) {
          date = expectedDate(clause, today);
          lastNight = night;
        }
        if (isUncertain(clause)) unsure = true;
        else if (VERB.test(clause)) unsure = asked;
        const found = [...clause.matchAll(amountRe())],
          body = clause.replace(amountRe(), "$1 ");
        const hold = (q: string) => {
          touched = true;
          flush();
          questions.push(q + " (“" + source + "”)");
        };
        const take = (e: Amount) => {
          touched = true;
          flush();
          if (unsure)
            questions.push(
              "Not drafted because it sounds planned, skipped or unsure. (“" +
                source +
                "”)",
            );
          else entries.push(e);
        };
        const pass = () => {
          const own = LAST_NIGHT.test(clause) || TODAY.test(clause);
          if (run && (own || date !== runDate)) flush();
          if (!run) runDate = date;
          run += (run ? (n ? " " : bits[i - 1] || " ") : "") + clause;
        };

        if (slept) {
          // Sleep is saved on the morning you woke up, so "last night" means today.
          let woke = lastNight ? shift(date, 1) : date;
          if (night) {
            date = today;
            lastNight = false;
          }
          const bed = range && clockOf(range[1], range[2], range[3], true),
            wake = range && clockOf(range[4], range[5], range[6], false);
          const long =
            bed && wake ? (minutes(wake) - minutes(bed) + 1440) % 1440 : 0;
          if (!bed || !wake || long < 60 || long > (range![3] ? 960 : 720)) {
            hold("What time did you go to bed and wake up?");
            continue;
          }
          if (woke === today && wake > now) woke = shift(today, -1);
          take({
            kind: "sleep",
            source,
            date: woke,
            bed,
            wake,
            quality: "Unrated",
          });
          continue;
        }
        const weigh =
          /\bweigh(?:t|ed|ing|s)?\b|\bwa[jz]an\b|\bvajan\b|वजन|वज़न/iu.test(
            clause,
          );
        if (weigh) {
          const kg =
            /(\d+(?:\.\d+)?)\s*(?:(?:kgs?|kilos?|kilograms?|किलो)(?![\p{L}\p{M}])|(?=\s*(?:today|this morning|yesterday|aaj|hai|है|tha|था)?\s*$))/iu.exec(
              clause,
            );
          if (
            kg &&
            +kg[1] >= 20 &&
            +kg[1] <= 400 &&
            !/\b(?:lost|gained|goal|target|lift(?:ed)?|lb|lbs|pounds?)\b/i.test(
              clause,
            )
          )
            take({ kind: "weight", source, date, kg: +kg[1] });
          else if (/\d/.test(clause)) hold("What was your body weight in kg?");
          else pass();
          continue;
        }
        if (found.length > 1) {
          hold(
            "Please write each food with its own amount, separated by commas.",
          );
          continue;
        }
        if (found.length) {
          const value = toNumber(found[0][2]),
            unit = found[0][3].toLowerCase(),
            glass = /^g(?:lass|il)|गिलास/.test(unit),
            litre = /^l|लीटर/.test(unit),
            volume = glass || litre || /^m|मिली/.test(unit),
            kilo = /^k|किलो/.test(unit),
            size = value * (glass ? 250 : litre || kilo ? 1000 : 1),
            glassHint = glass ? "A glass is counted as 250 ml." : undefined;
          if (!(size > 0) || size > 10000) {
            hold("That amount looks wrong. Please check it.");
            continue;
          }
          if (volume && WATER.test(clause)) {
            if (tokens(body).some((w) => !filler(w) && !WATER.test(w)))
              hold(
                "Was this plain water? Write it as an amount of water only.",
              );
            else
              take({
                kind: "water",
                source,
                date,
                ml: Math.round(size),
                hint: glassHint,
              });
            continue;
          }
          const food = matchFood(db, body);
          if (food && "ask" in food) {
            hold(food.ask);
            continue;
          }
          if (food) {
            take({
              kind: "food",
              source,
              date,
              food: food.food,
              grams: Math.round(size * 10) / 10,
              hint: volume
                ? [glassHint, "1 ml is counted as 1 g."]
                    .filter(Boolean)
                    .join(" ")
                : undefined,
            });
            if (food.extra && !unsure)
              questions.push(
                "Not included: " +
                  food.extra +
                  ". Add an amount to log it. (“" +
                  source +
                  "”)",
              );
            continue;
          }
          // "3 g creatine" and other care or supplement wording belongs to the activity parser.
          const other = [
            ...suppIds.map((id) => evidenceFor(taskId(id))),
            ...candidates(db, date)
              .filter((c) => c.id.startsWith("step/"))
              .map((c) => evidenceFor(c.id, c.title)),
          ].some((re) => re?.test(clause));
          if (other) pass();
          else if (!tokens(body).some((w) => !filler(w)))
            hold("What was this an amount of?");
          else
            hold(
              "No saved food matches this. Add it in Nutrition, Custom food, or rename it here.",
            );
          continue;
        }
        // A known food with no usable amount: "a bowl of dal", "2 paneer".
        const words = clause
            .split(/\s+/)
            .filter((w) => !COUNT.test(w))
            .join(" "),
          bare = matchFood(db, words);
        if (
          bare &&
          "food" in bare &&
          !bare.extra &&
          !localDrafts(db, clause, today).drafts.length
        )
          hold("How many grams of " + bare.food + "?");
        else pass();
      }
    flush();
  }
  // With no amounts at all, the original wording goes on untouched.
  return { entries, questions, rest: touched ? runs.join(". ") : text };
}

export const noFuture = (s: DB, d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw Error("Enter a date.");
  if (d > dateAt(s.profile.zone))
    throw Error("Choose today or an earlier date.");
};
export const weighIn = (
  date: string,
  weight: number,
): DB["checks"][number] => ({
  date,
  weight,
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
/** Elapsed hours in the given time zone, so daylight-saving nights are right. */
export async function sleepHours(
  zone: string,
  date: string,
  bed: string,
  wake: string,
) {
  if (!bed || !wake || bed === wake)
    throw Error("Enter different sleep and wake times.");
  const { Temporal } = await import("@js-temporal/polyfill");
  const at = (d: string, t: string) =>
    Temporal.PlainDateTime.from(d + "T" + t).toZonedDateTime(zone)
      .epochMilliseconds;
  const hours =
    (at(date, wake) - at(bed > wake ? shift(date, -1) : date, bed)) / 3600000;
  if (hours <= 0 || hours > 24)
    throw Error("Review the sleep interval for your time zone.");
  return Math.round(hours * 10) / 10;
}
/** Saves every reviewed entry together, or none of them. */
export async function applyAmounts(
  save: (fn: (s: DB) => void) => Promise<void>,
  db: DB,
  list: Amount[],
) {
  const hours = await Promise.all(
    list.map((e) => {
      noFuture(db, e.date);
      return e.kind === "sleep"
        ? sleepHours(db.profile.zone, e.date, e.bed, e.wake)
        : 0;
    }),
  );
  await save((s) => {
    for (const [i, e] of list.entries()) {
      noFuture(s, e.date);
      const size =
        e.kind === "food"
          ? e.grams
          : e.kind === "water"
            ? e.ml
            : e.kind === "weight"
              ? e.kg
              : 1;
      if (!(size > 0) || size > (e.kind === "weight" ? 600 : 10000))
        throw Error("Check the amount for “" + e.source + "”.");
      if (e.kind === "food") {
        const food = s.foods.find((f) => f.name === e.food);
        if (!food) throw Error("Choose a saved food for “" + e.source + "”.");
        s.meals.push({ ...food, date: e.date, grams: e.grams });
      } else if (e.kind === "water")
        s.water[e.date] =
          Math.round(((s.water[e.date] || 0) + e.ml / 1000) * 1000) / 1000;
      else if (e.kind === "sleep")
        s.sleep[e.date] = {
          bed: e.bed,
          wake: e.wake,
          hours: hours[i],
          quality: e.quality,
        };
      else s.checks.push(weighIn(e.date, e.kg));
    }
  });
}
