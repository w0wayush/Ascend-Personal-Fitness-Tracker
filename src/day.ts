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
import { parseAmounts } from "./amounts";
import { localDrafts } from "./coach-data";
import { CLOCK, isUncertain } from "../netlify/functions/lib/guard.mjs";

/** One activity with the time the user said it happened, or "" for none. A draft until it is reviewed. */
export type Timed = {
  id: string;
  title: string;
  date: string;
  time: string;
  source: string;
  /** Matched from a general word such as “ate”, so the online coach may know better. */
  loose?: boolean;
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
  ["skin", "skin ?care"],
  ["food", "ate|eat(?:ing)?|food|meal"],
  ["sleep", "slept|(?:fell |went to )?(?:sleep|asleep)|went to bed|bedtime"],
];
// Words that name a kind of activity; the time decides which one.
const kinds: Record<string, string[]> = {
  skin: ["am", "pm"],
  food: ["breakfast", "lunch", "dinner"],
};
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
const apart = (a: string, b: string) => {
  const d = Math.abs(minutes(a) - minutes(b));
  return Math.min(d, 1440 - d);
};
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
  /\b(?:i|i'm|me|my|a|an|the|to|at|on|in|of|for|from|by|till|until|around|about|then|and|also|after|that|this|so|was|did|do|had|have|went|go|got|took|take|started?|begin|began|finished|done|did|up|off|am|pm|again|day|date|it|is|routine|like|basically|today|yesterday|with|back|home|came|reached|night|morning|evening|afternoon|late|early|subah|shaam|raat|baje|gaya|gayi|kiya|phir|shuru|meal|session|block|time|my|ate|doing|did)\b/gi;
export const empty = (s: string) =>
  !s
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(filler, " ")
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Reads “woke up at 7:30, started work at 9 am, gym at 6” with or without punctuation, since
 * dictation rarely adds any. Anything without both an activity and a time is returned in `rest`.
 */
export function parseDay(db: DB, raw: string, today: string) {
  const entries: Timed[] = [],
    questions: string[] = [],
    rest: string[] = [];
  // True when words were left over or guessed at, which is when the online coach can help.
  let unsure = false;
  const now = nowIn(db.profile.zone),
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
    if (CLOCK.test(t)) unsure = true;
    // The comma keeps the date apart from the words, which the amount reader needs.
    rest.push(date !== today ? "On " + date + ", " + t : t);
  };
  const pickOne = (
    id: string,
    t: { h?: number; m?: string; half?: string },
    on: string,
  ) => {
    if (!kinds[id]) return id;
    const plan = schedule(db, on),
      far = (x: string) => {
        const near = plan.find((r) => r.id === x)?.time;
        return near
          ? apart(clockOf(t.h!, t.m!, t.half!, near), near)
          : Infinity;
      };
    // Two meals in one account are two different meals.
    const best = kinds[id]
      .filter((x) => !entries.some((e) => e.id === x && e.date === on))
      .sort((a, b) => far(a) - far(b))[0];
    return best && far(best) <= 210 ? best : "";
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
      // "from 12 to 8" is one time: when it started.
      ends = marks.filter(
        (k, i) =>
          isTime(k) &&
          isTime(marks[i - 1]) &&
          /^\s*(?:to|till|until|-|–)\s*$/i.test(
            clause.slice(marks[i - 1].end, k.at),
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
    for (const k of ends) {
      marks[marks.indexOf(k) - 1].end = k.end;
      marks.splice(marks.indexOf(k), 1);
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
      ) {
        const before = clause.slice(from, k.at);
        if (isTime(k)) {
          // A time with no activity: hand those words on instead of losing them.
          unsure = true;
          keep(clause.slice(from, k.end));
          from = k.end;
        } else if (
          k.id &&
          !kinds[k.id] &&
          /\b(?:did|done|finished|completed|had|took)\s+(?:my\s+|a\s+|the\s+)?$/i.test(
            before,
          ) &&
          !isUncertain(before)
        ) {
          const rule = schedule(db, date).find((r) => r.id === k.id);
          if (rule && !entries.some((e) => e.id === k.id && e.date === date))
            entries.push({
              id: rule.id,
              title: rule.title,
              date,
              time: "",
              source: clause.slice(from, k.end).trim(),
            });
          from = k.end;
        } else if (k.id && !kinds[k.id]) unsure = true;
        continue;
      }
      let end = other.end;
      const until = clause
        .slice(end)
        .match(
          /^\s*(?:to|till|until|-|–)\s*(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?\s*(?:[ap]m\b)?/i,
        );
      if (until) end += until[0].length;
      const moved = marks.slice(i, j).find((x) => x.date)?.date;
      if (moved && moved <= today) date = moved;
      const t = isTime(k) ? k : other,
        id = pickOne((k.id || other.id)!, t, date),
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
      if (!id) {
        unsure = true;
        questions.push("Which meal or routine was this? " + source);
        continue;
      }
      if (!rule) {
        questions.push("Not in your routine for " + day + ": " + source);
        continue;
      }
      const time = clockOf(t.h!, t.m!, t.half!, rule.time);
      if (occursAt(day, time, id) > now) {
        questions.push("That time has not happened yet: " + source);
        continue;
      }
      const loose = !!kinds[(k.id || other.id)!],
        same = entries.findIndex((e) => e.id === id && e.date === day),
        row = { id, title: rule.title, date: day, time, source, loose };
      if (loose) unsure = true;
      if (same < 0) entries.push(row);
      else if (!entries[same].time) entries[same] = row;
      else if (entries[same].time !== time) {
        unsure = true;
        questions.push(
          rule.title +
            " was already given a time, so this was left out: " +
            source,
        );
      }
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
    unsure,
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date))
      throw Error("Enter a date for " + r.title + ".");
    if (r.date > today || (r.time && occursAt(r.date, r.time, r.id) > now))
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
      ...(r.time ? { time: r.time } : {}),
    };
  }
}
/** Orders a day from morning to late night. */
export const inOrder = (rows: Timed[]) =>
  [...rows].sort((a, b) =>
    (a.time ? occursAt(a.date, a.time, a.id) : a.date + "U").localeCompare(
      b.time ? occursAt(b.date, b.time, b.id) : b.date + "U",
    ),
  );
/** Tells a report of things done from a question, so one button can handle both. */
export function isReport(db: DB, text: string, today: string) {
  const t = text.trim();
  if (
    !t ||
    /\?\s*$/.test(t) ||
    /^(?:what|how|should|shall|can|could|would|is|are|am|do|does|did|when|which|who|why|where|tell|show|suggest|give|explain|help|plan|kya|kab|kaise|kitna|kaun)\b|^(?:क्या|कब|कैसे|कितना)/iu.test(
      t,
    )
  )
    return false;
  const day = parseDay(db, t, today);
  if (day.entries.length || day.questions.length) return true;
  if (parseAmounts(db, day.rest, today).entries.length) return true;
  return CLOCK.test(t) || localDrafts(db, day.rest, today).drafts.length > 0;
}
/** True when nothing but a date is left, so there is no activity to ask about. */
export const onlyDate = (s: string) =>
  !s.replace(/\bon\b|\d{4}-\d{2}-\d{2}|[\s.,]/gi, "");
export const nextDay = (r: Timed) => isLate(r.time, r.id);
