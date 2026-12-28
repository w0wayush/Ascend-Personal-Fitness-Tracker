import {
  dateAt,
  isLate,
  nowIn,
  occursAt,
  planned,
  schedule,
  shift,
  supplementEnabled,
  type DB,
} from "./model";
import { isUncertain } from "../netlify/functions/lib/guard.mjs";

/** One activity with the time the user said it happened. A draft until it is reviewed. */
export type Timed = {
  id: string;
  title: string;
  date: string;
  time: string;
  source: string;
};
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const month =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const nth = "(\\d{1,2})(?:st|nd|rd|th)?";
/** “28th December” and “December 28” become ISO dates; the year is the latest one that is not ahead. */
export function plainDates(text: string, today: string) {
  const iso = (whole: string, d: string, m: string, y?: string) => {
    const make = (year: number) =>
      year +
      "-" +
      String(months.indexOf(m.slice(0, 3).toLowerCase()) + 1).padStart(2, "0") +
      "-" +
      d.padStart(2, "0");
    let out = make(y ? +y : +today.slice(0, 4));
    if (!y && out > today) out = make(+today.slice(0, 4) - 1);
    const t = Date.parse(out + "T12:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().startsWith(out)
      ? out
      : whole;
  };
  return text
    .replace(
      new RegExp(
        `\\b${nth}\\s+(?:of\\s+)?${month}\\b(?:,?\\s+(20\\d\\d)\\b)?`,
        "gi",
      ),
      (w, d, m, y) => iso(w, d, m, y),
    )
    .replace(
      new RegExp(
        `\\b${month}\\s+${nth}\\b(?!\\s*(?::|[ap]\\.?m\\b))(?:,?\\s+(20\\d\\d)\\b)?`,
        "gi",
      ),
      (w, m, d, y) => iso(w, d, m, y),
    );
}

// Order matters: the first pattern that matches at a position wins ("personal projects" is not "work").
const said: [string, string][] = [
  ["snack", "pre[- ]?workout(?: meal| snack)?|snacks?"],
  [
    "post-shower",
    "body (?:lotion|moisturi[sz]er|butter)|post[- ]?shower(?: moisturi[sz]\\w*)?",
  ],
  ["wake", "woke(?: up)?|wake(?: up)?|waking up|got up"],
  ["wind", "wind(?:ing)?[- ]down|wound down"],
  ["am", "morning (?:skin ?care|routine)"],
  ["pm", "(?:evening|night|pm) (?:skin ?care|routine)|retinol(?: night)?"],
  ["breakfast", "breakfast"],
  ["lunch", "lunch"],
  ["dinner", "dinner"],
  ["projects", "(?:personal|side|own) projects?|projects?"],
  ["gym", "gym|work(?:ed|ing)?[- ]?out|training|trained|exercised?"],
  ["body", "showered|shower|bath(?:ed)?"],
  ["move", "movement break|walk(?:ed)?|stretch(?:ed|ing)?"],
  ["work", "work(?:ed|ing)?|office"],
  ["sleep", "slept|(?:fell |went to )?(?:sleep|asleep)|went to bed|bedtime"],
];
const pad = (h: number, m = "00") => String(h % 24).padStart(2, "0") + ":" + m;
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);
/** Without AM or PM, take the reading nearest to when the activity is planned. */
function clockOf(h: number, m: string, half: string, near: string) {
  if (half) return pad((h % 12) + (/^p/i.test(half) ? 12 : 0), m);
  if (h > 12 || h === 0) return pad(h, m);
  const off = (t: string) => {
    const d = Math.abs(minutes(t) - minutes(near));
    return Math.min(d, 1440 - d);
  };
  return [pad(h % 12, m), pad((h % 12) + 12, m)].sort(
    (a, b) => off(a) - off(b),
  )[0];
}
const scan = new RegExp(
  [
    "(?<date>\\b\\d{4}-\\d{2}-\\d{2}\\b|\\byesterday\\b|\\btoday\\b)",
    ...said.map(([, p], i) => `(?<a${i}>\\b(?:${p})\\b)`),
    "(?<noon>\\bnoon\\b|\\bmidnight\\b)",
    "(?<![\\d.:])(?<h>[01]?\\d|2[0-3])(?:[:.](?<m>[0-5]\\d))?(?!\\d)\\s*(?<half>[ap]m\\b)?(?![:.]?\\d)(?!\\s*(?:%|(?:x|g|gm|grams?|kg|kgs|ml|l|litres?|liters?|glass(?:es)?|cups?|reps?|sets?|hours?|hrs?|h|min(?:ute)?s?|scoops?|eggs?|rotis?)\\b))",
  ].join("|"),
  "giu",
);
// Words that carry nothing to log once the activity and its time are read.
const filler =
  /\b(?:i|i'm|me|my|a|an|the|to|at|on|in|of|for|from|by|till|until|around|about|then|and|also|after|that|this|so|was|did|do|had|have|went|go|got|took|take|started?|begin|began|finished|done|did|up|off|am|pm|again|day|date|it|is|routine|like|basically|today|yesterday|with|back|home|came|reached|night|morning|evening|afternoon|late|early|meal|session|block|time|my|ate|doing|did)\b/gi;
const empty = (s: string) =>
  !s
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(filler, " ")
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Reads “woke up at 11:30, started work at 12 pm, gym at 8:30” with or without punctuation, since
 * dictation rarely adds any. Anything without both an activity and a time is returned in `rest`.
 */
export function parseDay(db: DB, raw: string, today: string) {
  const entries: Timed[] = [],
    questions: string[] = [],
    rest: string[] = [],
    now = nowIn(db.profile.zone),
    text = plainDates(raw, today)
      .replace(/’/g, "'")
      .replace(/\b([ap])\.\s?m\b\.?/gi, "$1m")
      .replace(/(\d)([ap]m)\b/gi, "$1 $2");
  let date = today,
    awake = false;
  const keep = (s: string) => {
    const t = s
      .replace(/(?:\bon\s+)?\b\d{4}-\d{2}-\d{2}\b:?/gi, " ")
      .replace(/^[\s,]+|[\s,]+$/g, "")
      .replace(/\s+/g, " ");
    if (empty(t)) return;
    // The comma keeps the date apart from the words, which the amount reader needs.
    rest.push(date !== today ? "On " + date + ", " + t : t);
  };
  const clauses = text
    .split(/(?:[,;।\n]|\.(?!\d))+|\s+(?:and|then|aur|phir)\s+/iu)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const clause of clauses) {
    type Mark = {
      at: number;
      end: number;
      date?: string;
      id?: string;
      h?: number;
      m?: string;
      half?: string;
    };
    const marks: Mark[] = [];
    for (const x of clause.matchAll(scan)) {
      const g = x.groups!,
        base = { at: x.index, end: x.index + x[0].trimEnd().length };
      if (g.date)
        marks.push({
          ...base,
          date: /^y/i.test(g.date)
            ? shift(today, -1)
            : /^t/i.test(g.date)
              ? today
              : g.date,
        });
      else if (g.noon)
        marks.push({
          ...base,
          h: 12,
          m: "00",
          half: /^n/i.test(g.noon) ? "pm" : "am",
        });
      else if (g.h)
        marks.push({ ...base, h: +g.h, m: g.m || "00", half: g.half || "" });
      else {
        const i = said.findIndex((_, i) => g["a" + i]);
        if (i >= 0) marks.push({ ...base, id: said[i][0] });
      }
    }
    // "slept 2 to 9:30" is a whole night and is read by the sleep parser.
    const isTime = (k?: Mark) => k?.h !== undefined,
      sleepRange = marks.some(
        (k, i) =>
          k.id === "sleep" &&
          marks.slice(i + 1, i + 3).filter(isTime).length === 2 &&
          /^\s*(?:to|till|until|-|–)\s*$/i.test(
            clause.slice(marks[i + 1].end, marks[i + 2].at),
          ),
      ),
      body = marks.filter((k) => !k.date),
      timeFirst = isTime(body[0]);
    if (
      sleepRange ||
      !body.some(isTime) ||
      !body.some((k) => k.id) ||
      /\?/.test(clause)
    ) {
      const own = marks.find((k) => k.date);
      if (own?.date && own.date <= today) date = own.date;
      keep(clause);
      continue;
    }
    let from = 0;
    for (let i = 0; i < marks.length; i++) {
      const k = marks[i];
      if (k.date) {
        if (k.date <= today) date = k.date;
        continue;
      }
      if (!k.id && !isTime(k)) continue;
      // Pair the activity with the time next to it, on the side this sentence uses.
      const next = marks.slice(i + 1).findIndex((x) => !x.date),
        j = next < 0 ? -1 : i + 1 + next,
        other = j < 0 ? undefined : marks[j];
      if (
        !other ||
        (timeFirst ? !isTime(k) || !other.id : !k.id || !isTime(other))
      )
        continue;
      let end = other.end;
      const until = clause
        .slice(end)
        .match(
          /^\s*(?:to|till|until|-|–)\s*(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?\s*(?:[ap]m\b)?/i,
        );
      if (until) end += until[0].length;
      const moved = marks.slice(i, j).find((x) => x.date)?.date;
      if (moved && moved <= today) date = moved;
      const id = (k.id || other.id)!,
        t = isTime(k) ? k : other,
        source = clause.slice(from, end).trim(),
        last = marks.filter((x) => x.at < end).length - 1;
      from = end;
      i = Math.max(j, last);
      if (isUncertain(source.replace(/\blater?\b/gi, ""))) {
        questions.push(
          "Not added, because it may not have happened: " + source,
        );
        continue;
      }
      // Going to sleep before waking up in the same account is the night before.
      const day =
          !awake &&
          (id === "sleep" || id === "wind") &&
          clauses
            .slice(clauses.indexOf(clause))
            .join(" ")
            .match(/\b(?:woke|wake|got up)\b/i)
            ? shift(date, -1)
            : date,
        rule = schedule(db, day).find((r) => r.id === id);
      if (id === "wake") awake = true;
      if (!rule) {
        questions.push("Not in your routine for " + day + ": " + source);
        continue;
      }
      const time = clockOf(t.h!, t.m!, t.half!, rule.time);
      if (occursAt(day, time, id) > now) {
        questions.push("That time has not happened yet: " + source);
        continue;
      }
      const row = { id, title: rule.title, date: day, time, source },
        same = entries.findIndex((e) => e.id === id && e.date === day);
      if (same < 0) entries.push(row);
      // Something else said in the same breath, such as food amounts, is still read afterwards.
      const others = source
        .slice(0)
        .replace(clause.slice(k.at, k.end), " ")
        .replace(clause.slice(other.at, other.end), " ")
        .replace(until?.[0] || "\0", " ");
      if (
        /\d|creatine|whey|b ?12|d3|omega|magnesium|retinol|shampoo|conditioner/i.test(
          others.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ""),
        )
      )
        keep(others.replace(/(?:\s*\b(?:at|around|by|from))+\s*$/i, ""));
    }
    keep(clause.slice(from));
  }
  return {
    entries,
    questions,
    rest:
      entries.length || questions.length || plainDates(raw, today) !== raw
        ? rest.join(". ")
        : raw,
  };
}

/** Saves every reviewed activity together, or none of them. */
export function applyDay(s: DB, rows: Timed[]) {
  const today = dateAt(s.profile.zone),
    now = nowIn(s.profile.zone);
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !/^\d{2}:\d{2}$/.test(r.time))
      throw Error("Enter a date and time for " + r.title + ".");
    if (r.date > today || occursAt(r.date, r.time, r.id) > now)
      throw Error(r.title + " is in the future. Check its date and time.");
    if (
      !schedule(s, r.date).some((t) => t.id === r.id) ||
      !supplementEnabled(s, r.id, r.date)
    )
      throw Error(r.title + " is not in your routine for " + r.date + ".");
    s.history[r.date] ??= planned(s, r.date);
    const key = r.date + "/" + r.id;
    s.tasks[key] = {
      ...s.tasks[key],
      note: s.tasks[key]?.note || "",
      status: "Completed",
      time: r.time,
    };
  }
}
/** True when nothing but a date is left, so there is no activity to ask about. */
export const onlyDate = (s: string) =>
  !s.replace(/\bon\b|\d{4}-\d{2}-\d{2}|[\s.,]/gi, "");
export const nextDay = (r: Timed) => isLate(r.time, r.id);
