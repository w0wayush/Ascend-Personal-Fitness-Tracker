// Learns from the records on this device. Pure functions, no network. Every number states how many
// entries it rests on, a day without entries is a gap (never a failure), and nothing here changes data:
// a proposal is only applied by applyChanges() after the user approves it.
import {
  dow,
  fmt,
  isLate,
  shift,
  totals,
  type DB,
  type PlanChange,
} from "./model";
import { week } from "./catalog";
import { sessions } from "./training";

export const WINDOW = 28;
export type Finding = {
  label: string;
  value: string;
  detail: string;
};
export type Proposal = {
  key: string;
  title: string;
  reason: string;
  evidence: string[];
  limits: string;
  changes: PlanChange[];
};
const short = (d: string) => fmt(d, { day: "numeric", month: "short" });
const range = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => shift(from, i));
export const one = (n: number) => Math.round(n * 10) / 10;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);
const clock = (m: number) => {
  const v = (((Math.round(m / 5) * 5) % 1440) + 1440) % 1440;
  return (
    String(Math.floor(v / 60)).padStart(2, "0") +
    ":" +
    String(v % 60).padStart(2, "0")
  );
};
const say = (t: string) =>
  (+t.slice(0, 2) % 12 || 12) + t.slice(2) + (t < "12:00" ? " AM" : " PM");
// Minutes after noon, so bedtimes on both sides of midnight average correctly.
const night = (t: string) => (mins(t) + 720) % 1440;
const fromNight = (m: number) => clock(m + 720);
const gap = (a: number, b: number) => ((a - b + 2160) % 1440) - 720;

const tickedAt = (db: DB, iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: db.profile.zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
export type SleepDraft = {
  date: string;
  bed: string;
  wake: string;
  hours: number;
  odd: boolean;
  note: string;
};
/**
 * Nights with no sleep entry that can be read from the Sleep activity of one day and the Wake
 * activity of the next. Drafts only: the user reviews them before anything is saved.
 */
export function sleepDrafts(db: DB, today: string): SleepDraft[] {
  const at = (d: string, id: string) => {
    const log = db.tasks[d + "/" + id],
      plan = (
        db.history[d]?.find((r) => r.id === id) ||
        db.rules.find((r) => r.id === id)
      )?.time;
    if (log?.status !== "Completed" || !plan) return null;
    return log.time && log.time !== plan
      ? { t: log.time, by: "set", plan }
      : log.doneAt
        ? { t: tickedAt(db, log.doneAt), by: "ticked", plan }
        : { t: plan, by: "plan", plan };
  };
  return range(shift(today, -WINDOW), WINDOW + 1).flatMap((date) => {
    if (db.sleep[date]) return [];
    let bed = at(shift(date, -1), "sleep");
    const wake = at(date, "wake");
    if (!bed || !wake) return [];
    const length = () => ((mins(wake.t) - mins(bed!.t) + 1440) % 1440) / 60;
    // Ticking Sleep after waking up says nothing about bedtime.
    if (bed.by === "ticked" && length() < 3)
      bed = { ...bed, t: bed.plan, by: "plan" };
    if (bed.by === "plan" && wake.by === "plan") return [];
    const hours = one(length()),
      from = { set: "", ticked: " is when you ticked it", plan: " is planned" };
    return [
      {
        date,
        bed: bed.t,
        wake: wake.t,
        hours,
        odd: hours < 3 || hours > 14,
        note: [
          ["Bedtime", bed.by],
          ["Wake time", wake.by],
        ]
          .filter(([, by]) => by !== "set")
          .map(([name, by]) => name + from[by as "plan"])
          .join(" · "),
      },
    ];
  });
}

/** Days on which at least one activity was completed or skipped. */
export const activeDays = (db: DB, days: string[]) => {
  const marked = new Set(
    Object.entries(db.tasks)
      .filter(([, t]) => t.status !== "Pending")
      .map(([k]) => k.slice(0, 10)),
  );
  return days.filter((d) => marked.has(d) && db.history[d]);
};
const isRest = (session: string) => /rest|recovery/i.test(session);
const restMoves = new Set(
  Object.entries(sessions)
    .filter(([k]) => isRest(k))
    .flatMap(([, list]) => list.map(([name]) => name)),
);
const trainedOn = (db: DB, d: string) =>
  db.workouts.some((w) => w.date === d && !restMoves.has(w.name));

export function adherence(db: DB, today: string) {
  const days = activeDays(db, range(shift(today, -WINDOW), WINDOW));
  return {
    days: days.length,
    rows: db.rules
      .map((r) => {
        const due = days.filter((d) =>
            db.history[d].some((x) => x.id === r.id),
          ),
          count = (status: string) =>
            due.filter((d) => db.tasks[d + "/" + r.id]?.status === status)
              .length,
          done = count("Completed"),
          skipped = count("Skipped");
        return {
          id: r.id,
          title: r.title,
          due: due.length,
          done,
          skipped,
          open: due.length - done - skipped,
        };
      })
      .filter((r) => r.due)
      .sort((a, b) => a.done / a.due - b.done / b.due),
  };
}

export function findings(db: DB, today: string): Finding[] {
  const days = range(shift(today, -WINDOW), WINDOW),
    prior = range(shift(today, -2 * WINDOW), WINDOW),
    out: Finding[] = [],
    p = db.profile;
  const compare = (now: number[], before: number[], unit: string) =>
    now.length >= 5 && before.length >= 5
      ? " · previous 4 weeks " + one(mean(before)) + unit
      : "";
  const sleepOf = (ds: string[]) =>
    ds.flatMap((d) => (db.sleep[d] ? [db.sleep[d]] : []));
  const nights = sleepOf(days),
    hours = nights.map((s) => s.hours);
  if (nights.length) {
    out.push({
      label: "Sleep",
      value: one(mean(hours)) + " h average",
      detail:
        nights.length +
        " nights logged · goal " +
        p.sleepGoal +
        " h" +
        compare(
          hours,
          sleepOf(prior).map((s) => s.hours),
          " h",
        ),
    });
    if (nights.length >= 3)
      out.push({
        label: "Usual night",
        value:
          say(fromNight(median(nights.map((s) => night(s.bed))))) +
          "–" +
          say(clock(median(nights.map((s) => mins(s.wake))))),
        detail:
          "Median bedtime and wake time across " + nights.length + " nights",
      });
  }
  const proteinOf = (ds: string[]) =>
    ds
      .filter((d) => db.meals.some((m) => m.date === d))
      .map((d) => totals(db, d).protein);
  const protein = proteinOf(days);
  if (protein.length) {
    const short = p.protein - mean(protein),
      used = new Map<string, number>();
    for (const m of db.meals)
      if (days.includes(m.date) && m.protein >= 8)
        used.set(m.name, (used.get(m.name) || 0) + 1);
    const best = [...used].sort((a, b) => b[1] - a[1])[0]?.[0],
      food = db.meals.find((m) => m.name === best);
    out.push({
      label: "Protein",
      value: Math.round(mean(protein)) + " g average",
      detail:
        protein.length +
        " days with food logged · goal reached on " +
        protein.filter((x) => x >= p.protein).length +
        compare(protein, proteinOf(prior), " g") +
        (short > 5 && food
          ? " · the gap is about " +
            Math.round((short / food.protein) * 10) * 10 +
            " g of " +
            food.name.toLowerCase() +
            " a day, if those logs are complete"
          : ""),
    });
  }
  const water = days.flatMap((d) => (db.water[d] ? [db.water[d]] : []));
  if (water.length)
    out.push({
      label: "Water",
      value: one(mean(water)) + " L average",
      detail: water.length + " days logged · target " + p.water + " L",
    });
  const trained = days.filter((d) => trainedOn(db, d));
  if (trained.length)
    out.push({
      label: "Training",
      value: one(trained.length / (WINDOW / 7)) + " sessions a week",
      detail:
        trained.length +
        " days with sets logged · plan has " +
        p.plan.filter((s) => !isRest(s)).length +
        " a week",
    });
  const weights = new Map(
    [...db.checks]
      .filter((c) => c.weight && c.date <= today && c.date >= shift(today, -84))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((c) => [c.date, c.weight]),
  );
  if (weights.size) {
    const list = [...weights],
      [last, kg] = list.at(-1)!,
      span = (Date.parse(last) - Date.parse(list[0][0])) / 86400000;
    let detail =
      "Latest " + short(last) + " · add more weigh-ins to see a direction";
    if (list.length >= 3 && span >= 14) {
      const xs = list.map(([d]) => Date.parse(d) / 604800000),
        ys = list.map(([, v]) => v),
        mx = mean(xs),
        my = mean(ys),
        slope =
          xs.reduce((n, x, i) => n + (x - mx) * (ys[i] - my), 0) /
          xs.reduce((n, x) => n + (x - mx) ** 2, 0);
      detail =
        (slope >= 0 ? "+" : "−") +
        Math.abs(Math.round(slope * 100) / 100) +
        " kg a week across " +
        list.length +
        " weigh-ins since " +
        short(list[0][0]);
    }
    out.push({ label: "Weight", value: kg + " kg", detail });
  }
  const lifts = exercises(db).flatMap((name) => {
    const top = (ds: string[]) =>
      Math.max(
        0,
        ...db.workouts
          .filter(
            (w) => sameName(w.name, name) && w.weight && ds.includes(w.date),
          )
          .map((w) => w.weight),
      );
    const a = top(prior),
      b = top(days);
    return a && b && a !== b ? [{ name, a, b }] : [];
  });
  for (const l of lifts
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
    .slice(0, 3))
    out.push({
      label: l.name,
      value: l.a + " → " + l.b + " kg",
      detail: "Heaviest logged set, previous 4 weeks against the last 4",
    });
  const retinol = days.filter(
    (d) =>
      db.tasks[d + "/pm"]?.steps?.includes("retinol") ||
      (db.tasks[d + "/pm"]?.status === "Completed" &&
        db.history[d]?.some(
          (r) => r.id === "pm" && r.title === "Retinol night",
        )),
  );
  const skin = db.checks.filter((c) => c.skin && days.includes(c.date));
  if (retinol.length || skin.length)
    out.push({
      label: "Skin routine",
      value: retinol.length + " retinol nights",
      detail:
        (skin.length
          ? "Skin concern averaged " +
            one(mean(skin.map((c) => c.skin))) +
            " / 5 over " +
            skin.length +
            " check-ins"
          : "No skin check-ins to compare with") +
        " · ASCEND never changes treatment frequency for you",
    });
  return out;
}

export function gaps(db: DB, today: string): string[] {
  const days = range(shift(today, -WINDOW), WINDOW),
    began = [
      ...Object.keys(db.sleep),
      ...Object.keys(db.water),
      ...Object.keys(db.history),
      ...db.meals.map((m) => m.date),
      ...db.workouts.map((w) => w.date),
    ].sort()[0],
    seen = days.filter((d) => began && d >= began),
    out: string[] = [];
  const quiet = seen.length - activeDays(db, seen).length;
  if (quiet)
    out.push(
      quiet +
        " of the last " +
        seen.length +
        " days have no routine entries. They are left out of the averages, not counted as missed.",
    );
  const nosets = days.filter(
      (d) =>
        db.tasks[d + "/gym"]?.status === "Completed" &&
        !isRest(db.profile.plan[dow(d)]) &&
        !trainedOn(db, d),
    ),
    unmarked = days.filter(
      (d) => trainedOn(db, d) && db.tasks[d + "/gym"]?.status !== "Completed",
    );
  if (nosets.length)
    out.push(
      "Training is marked complete without any sets on " +
        nosets.map(short).join(", ") +
        ".",
    );
  if (unmarked.length)
    out.push(
      "Sets are logged but the session is not marked complete on " +
        unmarked.map(short).join(", ") +
        ".",
    );
  for (const n of sleepDrafts(db, today).filter((x) => x.odd))
    out.push(
      "Check Sleep on " +
        short(shift(n.date, -1)) +
        " and Wake on " +
        short(n.date) +
        ": " +
        say(n.bed) +
        " to " +
        say(n.wake) +
        " is " +
        n.hours +
        " hours, so it is not offered as sleep.",
    );
  const used = days.filter(
    (d) =>
      db.tasks[d + "/pm"]?.status === "Skipped" &&
      db.tasks[d + "/pm"]?.steps?.length,
  );
  if (used.length)
    out.push(
      "Evening skincare is skipped but has products marked used on " +
        used.map(short).join(", ") +
        ".",
    );
  return out;
}

const dayFitKey = "day-fit",
  weekendFitKey = "weekend-fit";
/**
 * One proposal that fits a whole weekday, or a whole weekend day, to the times actually recorded.
 * Well-recorded activities use their usual time; the rest keep their place between those.
 * Weekdays and weekends are learned apart. Supplements never move.
 */
function dayFit(db: DB, days: string[], weekend: boolean): Proposal | null {
  const all = activeDays(db, days),
    ours = (w: number) => [0, 6].includes(w) === weekend,
    active = all.filter((d) => ours(dow(d))),
    // A four-week window holds few weekends, so two agreeing days are enough there.
    enough = weekend ? 2 : 3,
    current = (r: DB["rules"][number]) => (weekend && r.weekend) || r.time;
  if (all.length < 5 || active.length < (weekend ? 2 : 5)) return null;
  // Minutes on one line that runs from morning to late night, so 04:00 sorts after 23:00.
  const line = (t: string, id: string) => mins(t) + (isLate(t, id) ? 1440 : 0);
  const rows = db.rules
    .filter((r) => r.category !== "Supplements" && r.days.some(ours))
    .map((r) => {
      const seen = active.flatMap((d) => {
        const log = db.tasks[d + "/" + r.id],
          plan = db.history[d]?.find((x) => x.id === r.id)?.time;
        if (!log || log.status === "Skipped") return [];
        // A time the user set, or a completed activity that says when it happened.
        if (log.time && (log.time !== plan || !log.doneAt))
          return log.status === "Completed" || log.time !== plan
            ? [line(log.time, r.id)]
            : [];
        if (log.status !== "Completed" || !log.doneAt) return [];
        const at = Date.parse(log.doneAt),
          burst = (db.history[d] || []).filter((x) => {
            const other = db.tasks[d + "/" + x.id]?.doneAt;
            return other && Math.abs(Date.parse(other) - at) <= 600000;
          }).length;
        return burst >= 3 ? [] : [line(tickedAt(db, log.doneAt), r.id)];
      });
      const now = line(current(r), r.id),
        usual = seen.length ? median(seen) : now,
        steady =
          seen.length >= enough &&
          median(seen.map((x) => Math.abs(x - usual))) <= 90;
      return { r, now, usual, n: seen.length, steady };
    })
    .sort((a, b) => a.now - b.now);
  const anchors = rows.filter((x) => x.steady);
  if (
    anchors.length < 3 ||
    anchors.filter((x) => Math.abs(x.usual - x.now) >= 30).length < 2
  )
    return null;
  const place = (now: number) => {
    const a = anchors.filter((x) => x.now <= now).at(-1),
      b = anchors.find((x) => x.now > now);
    if (!a || !b) return now + (a || b)!.usual - (a || b)!.now;
    return (
      a.usual +
      ((now - a.now) / (b.now - a.now)) * Math.max(0, b.usual - a.usual)
    );
  };
  const changes: PlanChange[] = [],
    evidence: string[] = [],
    moving = rows.map((x) => {
      // One or two entries are used only when they are plausible for that activity.
      const few =
        !x.steady &&
        x.n > 0 &&
        x.n < enough &&
        Math.abs(x.usual - x.now) <= 360;
      return { ...x, few, to: x.steady || few ? x.usual : place(x.now) };
    }),
    used = new Set(
      db.rules
        .flatMap((r) =>
          rows.some((x) => x.r.id === r.id)
            ? weekend
              ? []
              : [r.weekend]
            : weekend
              ? [current(r)]
              : [r.time, r.weekend],
        )
        .filter(Boolean),
    );
  // Well-recorded activities take their slot first; reminders never share a minute.
  for (const x of [
    ...moving.filter((x) => x.steady),
    ...moving.filter((x) => !x.steady),
  ]) {
    let v = Math.round(x.to / 5) * 5;
    if (Math.abs(v - x.now) < 10) v = x.now;
    while (used.has(clock(v))) v += 5;
    const after = clock(v);
    // Crossing the night boundary would move the activity to another date.
    if (isLate(after, x.r.id) !== isLate(current(x.r), x.r.id)) {
      used.add(current(x.r));
      continue;
    }
    used.add(after);
    if (after === current(x.r)) continue;
    changes.push(
      weekend
        ? { kind: "weekend", id: x.r.id, before: x.r.weekend, after }
        : { kind: "time", id: x.r.id, before: x.r.time, after },
    );
    evidence.push(
      x.r.title +
        (x.steady
          ? ": usual time over " + x.n + " recorded days"
          : x.few
            ? ": recorded on only " +
              (x.n === 1 ? "1 day" : x.n + " days") +
              ", so check it"
            : ": no steady record, so it keeps its place between the others"),
    );
  }
  if (changes.length < 2) return null;
  const order = (c: PlanChange) =>
    c.kind === "time" || c.kind === "weekend" ? line(c.after, c.id) : 0;
  const sorted = changes
    .map((c, i) => ({ c, e: evidence[i] }))
    .sort((a, b) => order(a.c) - order(b.c));
  const end = moving.find((x) => x.r.id === "sleep"),
    up = moving.find((x) => x.r.id === "wake"),
    hours =
      end?.steady && up?.steady ? one((up.usual + 1440 - end.usual) / 60) : 0;
  return {
    key: weekend ? weekendFitKey : dayFitKey,
    title: weekend
      ? "Build my weekend routine around my logs"
      : "Build my weekday routine around my logs",
    reason: weekend
      ? "Your Saturdays and Sundays run at different hours. This sets separate weekend times and leaves weekdays alone."
      : "Your recorded weekdays run at different hours from your plan. This moves the whole day at once.",
    evidence: [
      "Based on " +
        active.length +
        (weekend ? " recorded weekend days" : " recorded weekdays") +
        " between " +
        short(active[0]) +
        " and " +
        short(active.at(-1)!),
      ...sorted.map((x) => x.e),
    ],
    limits:
      (hours && hours < db.profile.sleepGoal - 0.5
        ? "This copies your usual hours, which leave about " +
          hours +
          " h of sleep against your " +
          db.profile.sleepGoal +
          " h goal. "
        : "") +
      (weekend
        ? "Only " +
          active.length +
          " weekend days are behind this, so check each time. Supplement times stay as they are."
        : "Supplement times stay as they are. Weekends follow these times unless they have their own; if your weekend logs differ, weekend times are suggested next."),
    changes: sorted.map((x) => x.c),
  };
}

export function proposals(db: DB, today: string): Proposal[] {
  const days = range(shift(today, -WINDOW), WINDOW),
    out: Proposal[] = [],
    rule = (id: string) => db.rules.find((r) => r.id === id);
  const taken = (id: string[], t: string) =>
    db.rules.some(
      (r) => !id.includes(r.id) && (r.time === t || r.weekend === t),
    );
  // Reminders never share a minute, so step to the nearest earlier free slot.
  const free = (ids: string[], t: string) => {
    let v = t;
    for (let i = 0; i < 12 && taken(ids, v); i++) v = clock(mins(v) - 5);
    return v;
  };

  for (const weekend of [false, true]) {
    const whole = dayFit(db, days, weekend);
    if (whole) out.push(whole);
  }

  // 1. Sleep timing
  const nights = days.filter((d) => db.sleep[d]),
    sleep = rule("sleep"),
    wind = rule("wind"),
    wake = rule("wake");
  if (nights.length >= 5 && sleep) {
    const logs = nights.map((d) => db.sleep[d]),
      avg = mean(logs.map((s) => s.hours)),
      bed = median(logs.map((s) => night(s.bed))),
      up = median(logs.map((s) => mins(s.wake))),
      evidence = [
        nights.length +
          " nights logged between " +
          short(nights[0]) +
          " and " +
          short(nights.at(-1)!),
        "Average " +
          one(avg) +
          " h against your " +
          db.profile.sleepGoal +
          " h goal",
        "Usual bedtime " +
          say(fromNight(bed)) +
          ", usual wake time " +
          say(clock(up)),
      ];
    if (avg < db.profile.sleepGoal - 0.5) {
      const ideal = night(clock(up - db.profile.sleepGoal * 60)),
        target = Math.max(ideal, bed - 30),
        now = night(sleep.time);
      if (target <= now - 15) {
        const after = free(["sleep", "wind"], fromNight(target)),
          moved = gap(mins(after), mins(sleep.time)),
          changes: PlanChange[] = [
            { kind: "time", id: "sleep", before: sleep.time, after },
          ];
        if (wind)
          changes.push({
            kind: "time",
            id: "wind",
            before: wind.time,
            after: free(["sleep", "wind"], clock(mins(wind.time) + moved)),
          });
        out.push({
          key: "sleep-earlier",
          title: "Bring bedtime a little earlier",
          reason:
            "You are sleeping less than your goal. This moves the reminder by a small step from your usual bedtime rather than straight to the ideal.",
          evidence,
          limits:
            "Based only on nights you logged. It does not know about shift changes, travel or illness.",
          changes,
        });
      }
    } else {
      // Nights that are all over the place have no usual time to match.
      const steady = (a: number[]) =>
          median(a.map((x) => Math.abs(x - median(a)))) <= 60,
        changes: PlanChange[] = [];
      if (
        wake &&
        steady(logs.map((s) => mins(s.wake))) &&
        Math.abs(gap(up, mins(wake.time))) >= 45
      )
        changes.push({
          kind: "time",
          id: "wake",
          before: wake.time,
          after: free(["wake"], clock(up)),
        });
      if (
        steady(logs.map((s) => night(s.bed))) &&
        Math.abs(gap(bed, night(sleep.time))) >= 45
      ) {
        const after = free(["sleep", "wind"], fromNight(bed));
        changes.push({ kind: "time", id: "sleep", before: sleep.time, after });
        if (wind)
          changes.push({
            kind: "time",
            id: "wind",
            before: wind.time,
            after: free(
              ["sleep", "wind"],
              clock(mins(wind.time) + gap(mins(after), mins(sleep.time))),
            ),
          });
      }
      if (changes.length)
        out.push({
          key: "sleep-align",
          title: "Match sleep reminders to your real rhythm",
          reason:
            "You are close to your sleep goal at different hours from the ones in your plan.",
          evidence,
          limits:
            "Skip this if the recent hours were temporary. Other activities keep their times.",
          changes,
        });
    }
  }

  // 2. Activities regularly done at another time
  const active = activeDays(db, days);
  const shifts = db.rules
    .filter(
      (r) =>
        r.category !== "Supplements" &&
        !r.monthDay &&
        r.days.length &&
        !["sleep", "wind", "wake"].includes(r.id),
    )
    .flatMap((r) => {
      const seen = active.flatMap((d) => {
        const plannedTime = db.history[d].find((x) => x.id === r.id)?.time,
          log = db.tasks[d + "/" + r.id];
        if (plannedTime !== r.time || !log) return [];
        if (log.time && log.time !== plannedTime)
          return [{ d, t: log.time, by: "moved" }];
        if (log.status !== "Completed" || !log.doneAt) return [];
        // Several ticks within ten minutes means catching up, not real timing.
        const at = Date.parse(log.doneAt),
          burst = db.history[d].filter((x) => {
            const other = db.tasks[d + "/" + x.id]?.doneAt;
            return other && Math.abs(Date.parse(other) - at) <= 600000;
          }).length;
        return burst >= 3
          ? []
          : [{ d, t: tickedAt(db, log.doneAt), by: "ticked" }];
      });
      if (seen.length < 5) return [];
      const deltas = seen.map((s) => gap(mins(s.t), mins(r.time))),
        mid = median(deltas);
      if (
        Math.abs(mid) < 30 ||
        median(deltas.map((x) => Math.abs(x - mid))) > 30
      )
        return [];
      const after = free([r.id], clock(mins(r.time) + mid));
      // Crossing the night boundary would move the activity to another date.
      if (isLate(after) !== isLate(r.time) || after === r.time) return [];
      return [{ r, seen, after, mid }];
    })
    .sort((a, b) => b.seen.length - a.seen.length)
    .slice(0, 2);
  for (const { r, seen, after, mid } of shifts)
    out.push({
      key: "time:" + r.id,
      title: "Move " + r.title + " to " + say(after),
      reason:
        "It usually happens about " +
        Math.abs(Math.round(mid)) +
        " minutes " +
        (mid > 0 ? "later" : "earlier") +
        " than planned.",
      evidence: seen.map(
        (s) =>
          short(s.d) +
          " · " +
          say(s.t) +
          (s.by === "moved"
            ? " (you rescheduled it)"
            : " (when you ticked it)"),
      ),
      limits:
        "Tick times are inferred from when you tapped, so they can run later than the activity. Days with several ticks at once are ignored." +
        (r.weekend ? " Your weekend time stays as it is." : ""),
      changes: [{ kind: "time", id: r.id, before: r.time, after }],
    });

  // 3. Training days that do not match the week you actually live
  const onDay = (w: number) => active.filter((d) => dow(d) === w),
    plan = db.profile.plan,
    did = (d: string) =>
      trainedOn(db, d) || db.tasks[d + "/gym"]?.status === "Completed";
  const missed = [1, 2, 3, 4, 5, 6, 0].filter(
      (w) => !isRest(plan[w]) && onDay(w).length >= 3 && !onDay(w).some(did),
    ),
    extra = [1, 2, 3, 4, 5, 6, 0].filter(
      (w) =>
        isRest(plan[w]) &&
        days.filter((d) => dow(d) === w && trainedOn(db, d)).length >= 2,
    );
  if (missed.length && extra.length) {
    const [a, b] = [missed[0], extra[0]];
    out.push({
      key: "swap:" + a + ":" + b,
      title: "Swap " + week[a] + " and " + week[b],
      reason:
        "You train on " + week[b] + ", a rest day, and not on " + week[a] + ".",
      evidence: [
        week[a] +
          ": no training recorded on " +
          onDay(a).map(short).join(", ") +
          " (days you did use ASCEND)",
        week[b] +
          ": sets logged on " +
          days
            .filter((d) => dow(d) === b && trainedOn(db, d))
            .map(short)
            .join(", "),
      ],
      limits:
        "A session you did but never logged looks the same as one you did not do. Check that hard sessions still have rest between them.",
      changes: [
        { kind: "session", day: a, before: plan[a], after: plan[b] },
        { kind: "session", day: b, before: plan[b], after: plan[a] },
      ],
    });
  }

  // 4. Activities explicitly skipped every time on some weekdays
  for (const r of db.rules) {
    if (
      ["Supplements", "Skincare", "Haircare"].includes(r.category) ||
      ["gym", "sleep", "wake"].includes(r.id) ||
      r.monthDay
    )
      continue;
    const status = (d: string) => db.tasks[d + "/" + r.id]?.status,
      drop = r.days.filter((w) => {
        const list = active.filter((d) => dow(d) === w);
        return (
          list.filter((d) => status(d) === "Skipped").length >= 3 &&
          !list.some((d) => status(d) === "Completed")
        );
      });
    if (!drop.length) continue;
    const after = r.days.filter((w) => !drop.includes(w));
    out.push({
      key: "days:" + r.id + ":" + drop.join(""),
      title: after.length
        ? "Drop " + r.title + " on " + drop.map((w) => week[w]).join(", ")
        : "Pause " + r.title,
      reason: "You skip it every time, so the reminder is only noise.",
      evidence: active
        .filter((d) => drop.includes(dow(d)) && status(d) === "Skipped")
        .map(
          (d) =>
            fmt(d, { weekday: "short", day: "numeric", month: "short" }) +
            " · skipped",
        ),
      limits:
        "Only days you marked Skipped count. Unrecorded days are ignored.",
      changes: [{ kind: "days", id: r.id, before: r.days, after }],
    });
  }

  // 5. Profile weight out of date
  const latest = [...db.checks]
    .filter((c) => c.weight && c.date <= today && c.date >= shift(today, -60))
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  if (latest && Math.abs(latest.weight - db.profile.weight) >= 0.5)
    out.push({
      key: "weight:" + latest.weight,
      title: "Update your profile weight",
      reason: "Your latest weigh-in differs from the weight in your profile.",
      evidence: [short(latest.date) + " · " + latest.weight + " kg"],
      limits: "Protein, calorie and other targets stay exactly as they are.",
      changes: [
        { kind: "weight", before: db.profile.weight, after: latest.weight },
      ],
    });

  // An answered suggestion stays quiet: four weeks after a no, two after a yes so it can be tried.
  const open = out.filter((p) => {
    const last = db.planLog.filter((e) => e.key === p.key).at(-1);
    return (
      !last || last.date < shift(today, last.status === "Approved" ? -14 : -28)
    );
  });
  // While the whole weekday is on offer, single time changes would only compete with it. The weekend
  // is worked out from the weekday times, so it waits for that answer.
  return open.some((p) => p.key === dayFitKey)
    ? open.filter(
        (p) =>
          p.key === dayFitKey ||
          p.changes.every((c) => c.kind !== "time" && c.kind !== "weekend"),
      )
    : open;
}

export function describe(db: DB, c: PlanChange) {
  const days = (ds: number[]) =>
    ds.map((d) => week[d].slice(0, 3)).join(", ") || "Paused";
  const title = (id: string) => db.rules.find((r) => r.id === id)?.title || id;
  return c.kind === "time"
    ? { what: title(c.id), before: say(c.before), after: say(c.after) }
    : c.kind === "weekend"
      ? {
          what: title(c.id) + " · Sat and Sun",
          before: c.before ? say(c.before) : "Weekday time",
          after: c.after ? say(c.after) : "Weekday time",
        }
      : c.kind === "days"
        ? { what: title(c.id), before: days(c.before), after: days(c.after) }
        : c.kind === "session"
          ? {
              what: week[c.day],
              before: c.before.split(" — ").pop()!,
              after: c.after.split(" — ").pop()!,
            }
          : {
              what: "Profile weight",
              before: c.before + " kg",
              after: c.after + " kg",
            };
}
export const reversed = (changes: PlanChange[]) =>
  changes.map(
    (c) => ({ ...c, before: c.after, after: c.before }) as PlanChange,
  );
/** Applies an approved change set, or throws without a partial write if the plan moved on meanwhile. */
export function applyChanges(db: DB, changes: PlanChange[]) {
  const stale = () => {
    throw Error(
      "Your plan has changed since then, so nothing was applied. Edit it directly instead.",
    );
  };
  for (const c of changes) {
    if (c.kind === "weight") {
      if (db.profile.weight !== c.before) stale();
      db.profile.weight = c.after;
    } else if (c.kind === "session") {
      if (db.profile.plan[c.day] !== c.before || !(c.after in sessions))
        stale();
      db.profile.plan[c.day] = c.after;
    } else {
      const r = db.rules.find((x) => x.id === c.id);
      if (!r) return stale();
      if (r.category === "Supplements")
        throw Error("Supplement schedules are only changed in Routines.");
      if (c.kind === "time") {
        if (r.time !== c.before) stale();
        r.time = c.after;
      } else if (c.kind === "weekend") {
        if (r.weekend !== c.before) stale();
        r.weekend = c.after;
      } else {
        if (r.days.join() !== c.before.join()) stale();
        r.days = [...c.after];
      }
    }
  }
}

const plain = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export const sameName = (a: string, b: string) => plain(a) === plain(b);
/** Exercises already logged, latest first, one spelling each: the one used most. */
export function exercises(db: DB) {
  const seen = new Map<string, { last: string; names: Map<string, number> }>();
  for (const w of db.workouts) {
    const x = seen.get(plain(w.name)) || { last: "", names: new Map() };
    if (w.date > x.last) x.last = w.date;
    x.names.set(w.name, (x.names.get(w.name) || 0) + 1);
    seen.set(plain(w.name), x);
  }
  return [...seen.values()]
    .sort((a, b) => b.last.localeCompare(a.last))
    .map((x) => [...x.names].sort((a, b) => b[1] - a[1])[0][0]);
}
/** Reuses a known spelling, so "leg Press" does not start a second history. */
export const exerciseName = (db: DB, typed: string) =>
  [
    ...exercises(db),
    ...Object.values(sessions).flatMap((l) => l.map(([n]) => n)),
  ].find((n) => sameName(n, typed)) || typed.trim().replace(/\s+/g, " ");
/** Every set line from the last day an exercise was logged, with equal neighbours joined. */
export function lastSets(db: DB, name: string, before: string) {
  const all = db.workouts.filter(
      (w) => sameName(w.name, name) && w.date <= before,
    ),
    date = all
      .map((w) => w.date)
      .sort()
      .at(-1),
    out: { sets: number; reps: number; weight: number }[] = [];
  for (const w of all.filter((x) => x.date === date)) {
    const p = out.at(-1);
    if (p && p.reps === w.reps && p.weight === w.weight) p.sets += w.sets;
    else out.push({ sets: w.sets, reps: w.reps, weight: w.weight });
  }
  return out;
}

/** Last logged performance and a cautious next step for one exercise. */
export function lastTime(db: DB, name: string, before: string, max?: number) {
  const all = db.workouts.filter(
      (w) => sameName(w.name, name) && w.date <= before,
    ),
    date = all
      .map((w) => w.date)
      .sort()
      .at(-1);
  if (!date) return null;
  const sets = all.filter((w) => w.date === date),
    top = sets.reduce((a, b) => (b.weight > a.weight ? b : a)),
    count = sets.reduce((n, w) => n + w.sets, 0),
    pain = sets.some((w) => /pain|hurt|ache|injur|dard|दर्द/i.test(w.note));
  const ready =
    !!max && sets.every((w) => w.reps >= max && (!w.rpe || w.rpe <= 8));
  return {
    date,
    sets: count,
    reps: top.reps,
    weight: top.weight,
    hint: pain
      ? "You noted pain last time. Keep it light or leave it out."
      : ready && top.weight
        ? "Top of the range last time. You could try " +
          (top.weight + 2.5) +
          " kg."
        : "",
  };
}
