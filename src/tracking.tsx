import { Select } from "./Select";
import { useState } from "react";
import {
  Activity,
  ChevronRight,
  Droplets,
  Dumbbell,
  Leaf,
  Moon,
  Pencil,
  Plus,
  Scale,
} from "lucide-react";
import { dow, fmt, planned, schedule, shift, totals, type DB } from "./model";
import {
  activeDays,
  exerciseName,
  lastTime,
  sameName,
  sleepDrafts,
} from "./insights";
import { SetRows } from "./SetRows";
import { preparePhoto } from "./photo";
import { PrivatePhoto } from "./PrivatePhoto";
import { noFuture, sleepHours, weighIn } from "./amounts";
import { sessions } from "./training";
import { week } from "./catalog";
import { choice, f, LinkBtn, numeric, PageTitle, Section, useApp } from "./ui";
const round = (n: number) => Math.round(n * 10) / 10;
// Entries have no ids, so find the exact record again inside the transaction instead of trusting an index.
function locate<T extends object>(list: T[], item: T) {
  const i = list.findIndex((x) =>
    (Object.keys(item) as (keyof T)[]).every((k) => x[k] === item[k]),
  );
  if (i < 0)
    throw Error("This entry was already changed. Close and reopen it.");
  return i;
}
export function useLogger() {
  const { db, day, today, save, open, close, toast, go } = useApp();
  const loggedDate = f("date", "Log date", day, "date", { required: true });
  function meal() {
    open({
      title: "Log food",
      body: (
        <p>
          Amounts use grams of food, as weighed. Nutrition values are estimates
          per 100 g.
        </p>
      ),
      fields: [
        loggedDate,
        choice(
          "food",
          "Food",
          db.foods[0].name,
          db.foods.map((f) => f.name),
        ),
        numeric("grams", "Portion (g)", 100, 0.1, 10000),
      ],
      submit: (v) =>
        save((s) => {
          const food = s.foods.find((x) => x.name === v.food);
          if (!food) throw Error("Food is unavailable.");
          noFuture(s, v.date);
          s.meals.push({ ...food, date: v.date, grams: +v.grams });
        }),
    });
  }
  function editMeal(m: DB["meals"][number]) {
    open({
      title: "Edit " + m.name,
      fields: [
        { ...loggedDate, value: m.date },
        numeric("grams", "Portion (g)", m.grams, 0.1, 10000),
      ],
      submit: (v) =>
        save((s) => {
          noFuture(s, v.date);
          Object.assign(s.meals[locate(s.meals, m)], {
            date: v.date,
            grams: +v.grams,
          });
        }),
      remove: () =>
        save((s) => {
          s.meals.splice(locate(s.meals, m), 1);
        }),
    });
  }
  const instant = (fn: (s: DB) => void, done: string) =>
    save(fn)
      .then(() => {
        close();
        toast(done);
      })
      .catch((e) => toast(e.message));
  const addMeal = (m: DB["meals"][number]) =>
    instant(
      (s) => {
        noFuture(s, day);
        s.meals.push({ ...m, date: day });
      },
      m.name + " · " + m.grams + " g added. Tap it in the diary to change it.",
    );
  const addWater = (ml: number) =>
    instant((s) => {
      noFuture(s, day);
      s.water[day] =
        Math.round(((s.water[day] || 0) + ml / 1000) * 1000) / 1000;
    }, ml + " ml added.");
  function repeatDay(from: string) {
    const list = db.meals.filter((m) => m.date === from);
    open({
      title: "Repeat these meals?",
      body: (
        <>
          <p>
            Copies{" "}
            {fmt(from, { weekday: "long", day: "numeric", month: "short" })} to{" "}
            {fmt(day, { weekday: "long", day: "numeric", month: "short" })}.
            Only confirm what you ate.
          </p>
          {list.map((m, i) => (
            <p key={i}>
              {m.name} · {m.grams} g
            </p>
          ))}
        </>
      ),
      action:
        "Add " + list.length + (list.length === 1 ? " entry" : " entries"),
      submit: () =>
        save((s) => {
          noFuture(s, day);
          s.meals.push(...list.map((m) => ({ ...m, date: day })));
        }),
    });
  }
  function fixWater() {
    open({
      title: "Correct water total",
      fields: [
        numeric("litres", "Total for the day (L)", db.water[day] || 0, 0, 20),
      ],
      submit: (v) =>
        save((s) => {
          if (+v.litres) s.water[day] = +v.litres;
          else delete s.water[day];
        }),
    });
  }
  function weight() {
    const last = [...db.checks]
      .filter((c) => c.weight)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    open({
      title: "Log weight",
      fields: [
        loggedDate,
        numeric("kg", "Weight (kg)", last?.weight || db.profile.weight, 1, 600),
      ],
      submit: (v) =>
        save((s) => {
          noFuture(s, v.date);
          s.checks.push(weighIn(v.date, +v.kg));
        }),
    });
  }
  function water() {
    open({
      title: "Log water",
      fields: [loggedDate, numeric("ml", "Amount (ml)", 250, 1, 10000)],
      submit: (v) =>
        save((s) => {
          noFuture(s, v.date);
          s.water[v.date] =
            Math.round(((s.water[v.date] || 0) + Number(v.ml) / 1000) * 1000) /
            1000;
        }),
    });
  }
  function sleep() {
    const saved = db.sleep[day],
      draft = sleepDrafts(db, today).find((n) => n.date === day && !n.odd),
      latest = Object.keys(db.sleep)
        .filter((d) => d < day)
        .sort()
        .at(-1),
      prev =
        saved ||
        (draft && { ...draft, quality: "Unrated" }) ||
        (latest ? db.sleep[latest] : undefined);
    open({
      title: "Log sleep",
      body: !saved && prev && (
        <p>
          {draft
            ? "Starts from your Sleep and Wake activities. Check the times."
            : "Starts from your last logged night. Set the times you actually slept."}
        </p>
      ),
      remove: saved
        ? () =>
            save((s) => {
              delete s.sleep[day];
            })
        : undefined,
      fields: [
        { ...loggedDate, label: "Date you woke up" },
        f("bed", "Bedtime", prev?.bed || "02:00", "time", { required: true }),
        f("wake", "Wake time", prev?.wake || "09:45", "time", {
          required: true,
        }),
        choice("quality", "Sleep quality", prev?.quality || "Fair", [
          "Unrated",
          "Poor",
          "Fair",
          "Good",
          "Excellent",
        ]),
      ],
      submit: async (v) => {
        const hours = await sleepHours(db.profile.zone, v.date, v.bed, v.wake);
        await save((s) => {
          noFuture(s, v.date);
          s.sleep[v.date] = {
            bed: v.bed,
            wake: v.wake,
            hours,
            quality: v.quality,
          };
        });
      },
    });
  }
  function exercise(name = "", max?: number) {
    open({
      title: "Log exercise",
      body: <SetRows db={db} day={day} start={name} max={max} />,
      fields: [
        loggedDate,
        numeric("rpe", "RPE (0 if unrecorded)", 0, 0, 10),
        f("note", "Pain or training notes", "", "textarea"),
      ],
      submit: (v) =>
        save((s) => {
          const name = exerciseName(s, v.name);
          if (!name) throw Error("Enter an exercise.");
          if (s.profile.restricted.some((x) => sameName(x, name)))
            throw Error(
              "This exercise is restricted. Update your restrictions before logging it.",
            );
          noFuture(s, v.date);
          const lines: { sets: number; reps: number; weight: number }[] =
            JSON.parse(v.lines);
          s.workouts.push(
            ...lines.map((line, i) => ({
              date: v.date,
              name,
              ...line,
              rpe: +v.rpe,
              // One note for the exercise, so it is not repeated on every line.
              note: i ? "" : v.note,
            })),
          );
        }),
    });
  }
  // Nights worked out from the Sleep and Wake activities. Only ticked nights are saved.
  function nights() {
    const list = sleepDrafts(db, today).filter((n) => !n.odd);
    open({
      title: "Review sleep",
      body: (
        <>
          <p>
            Each night uses the times on your Sleep and Wake activities. Correct
            them, or untick a night to leave it out.
          </p>
          {list.map((n, i) => {
            const label =
              fmt(shift(n.date, -1), { day: "numeric", month: "short" }) +
              " to " +
              fmt(n.date, { day: "numeric", month: "short" });
            return (
              <fieldset className="session-row" key={n.date}>
                <label className="inline">
                  <input type="checkbox" name={"on" + i} defaultChecked />
                  <strong>{label}</strong>
                </label>
                <div className="two">
                  <label>
                    Bedtime
                    <input
                      type="time"
                      name={"bed" + i}
                      aria-label={label + " bedtime"}
                      defaultValue={n.bed}
                      required
                    />
                  </label>
                  <label>
                    Wake time
                    <input
                      type="time"
                      name={"wake" + i}
                      aria-label={label + " wake time"}
                      defaultValue={n.wake}
                      required
                    />
                  </label>
                </div>
                <small>
                  About {n.hours} h{n.note && " · " + n.note}
                </small>
              </fieldset>
            );
          })}
        </>
      ),
      action: "Add sleep",
      submit: async (v) => {
        const chosen = list.flatMap((n, i) =>
          v["on" + i]
            ? [{ date: n.date, bed: v["bed" + i], wake: v["wake" + i] }]
            : [],
        );
        if (!chosen.length) throw Error("Tick at least one night.");
        const hours = await Promise.all(
          chosen.map((n) => sleepHours(db.profile.zone, n.date, n.bed, n.wake)),
        );
        await save((s) => {
          for (const [i, n] of chosen.entries()) {
            noFuture(s, n.date);
            // An entry you made yourself always wins.
            if (s.sleep[n.date])
              throw Error(
                "Sleep for " +
                  fmt(n.date, { day: "numeric", month: "short" }) +
                  " was logged meanwhile. Close and review again.",
              );
            s.sleep[n.date] = {
              bed: n.bed,
              wake: n.wake,
              hours: hours[i],
              quality: "Unrated",
            };
          }
        });
        toast(
          (chosen.length === 1 ? "1 night" : chosen.length + " nights") +
            " added.",
        );
      },
    });
  }
  function editWorkout(w: DB["workouts"][number]) {
    open({
      title: "Edit " + w.name,
      fields: [
        f("name", "Exercise", w.name, "text", { required: true }),
        { ...loggedDate, value: w.date },
        numeric("sets", "Completed sets", w.sets, 1, 100),
        numeric(
          "reps",
          "Reps per set (or seconds for holds)",
          w.reps,
          0.01,
          9999,
        ),
        numeric("weight", "Weight (kg, 0 for bodyweight)", w.weight, 0, 1000),
        numeric("rpe", "RPE (0 if unrecorded)", w.rpe, 0, 10),
        f("note", "Pain or training notes", w.note, "textarea"),
      ],
      submit: (v) =>
        save((s) => {
          noFuture(s, v.date);
          const i = locate(s.workouts, w),
            typed = v.name.trim().replace(/\s+/g, " ");
          if (!typed) throw Error("Enter an exercise.");
          Object.assign(s.workouts[i], {
            name: typed,
            date: v.date,
            sets: +v.sets,
            reps: +v.reps,
            weight: +v.weight,
            rpe: +v.rpe,
            note: v.note,
          });
        }),
      remove: () =>
        save((s) => {
          s.workouts.splice(locate(s.workouts, w), 1);
        }),
    });
  }
  // One form for the whole workout. Nothing is recorded for an exercise until its box is ticked.
  function session() {
    const list = (sessions[db.profile.plan[dow(day)]] || []).filter(
      ([name]) => !db.profile.restricted.includes(name),
    );
    open({
      title: "Log whole session",
      body: (
        <>
          <p>
            Tick what you did. Numbers start from your last session, or the plan
            if there is none.
          </p>
          {list.map(([name, sets, min, max], i) => {
            const last = lastTime(db, name, day, max),
              timed = /\((minutes|seconds)\)/.exec(name)?.[1];
            const cell = (
              key: string,
              label: string,
              value: number,
              low: number,
              top: number,
              step: number | "any",
            ) => (
              <label>
                {label}
                <input
                  name={key + i}
                  type="number"
                  inputMode="decimal"
                  aria-label={name + " " + label}
                  defaultValue={value}
                  min={low}
                  max={top}
                  step={step}
                  required
                />
              </label>
            );
            return (
              <fieldset className="session-row" key={name}>
                <label className="inline">
                  <input type="checkbox" name={"on" + i} />
                  <strong>{name}</strong>
                </label>
                <div>
                  {cell("sets", "Sets", last?.sets || sets, 1, 100, 1)}
                  {cell(
                    "reps",
                    timed || "Reps",
                    last?.reps || min,
                    0.5,
                    9999,
                    "any",
                  )}
                  {!timed &&
                    cell("kg", "kg", last?.weight || 0, 0, 1000, "any")}
                </div>
                {last && (
                  <small>
                    Last {fmt(last.date, { day: "numeric", month: "short" })} ·{" "}
                    {last.sets} × {last.reps}
                    {last.weight ? " · " + last.weight + " kg" : ""}
                    {last.hint ? ". " + last.hint : ""}
                  </small>
                )}
              </fieldset>
            );
          })}
          <label className="inline">
            <input type="checkbox" name="finish" defaultChecked />
            Also mark this training session complete
          </label>
        </>
      ),
      fields: [f("note", "Pain or training notes", "", "textarea")],
      action: "Save session",
      submit: (v) =>
        save((s) => {
          noFuture(s, day);
          const done = list.flatMap(([name], i) =>
            v["on" + i]
              ? [
                  {
                    date: day,
                    name,
                    sets: +v["sets" + i],
                    reps: +v["reps" + i],
                    weight: +(v["kg" + i] || 0),
                    rpe: 0,
                    note: v.note,
                  },
                ]
              : [],
          );
          if (!done.length) throw Error("Tick at least one exercise you did.");
          s.workouts.push(...done);
          if (v.finish && schedule(s, day).some((t) => t.id === "gym")) {
            const key = day + "/gym";
            s.history[day] ??= planned(s, day);
            s.tasks[key] = {
              ...s.tasks[key],
              note: s.tasks[key]?.note || "",
              status: "Completed",
            };
          }
        }),
    });
  }
  function note() {
    open({
      title: "Daily note",
      fields: [
        f(
          "note",
          "Mood, reflections and personal projects",
          db.notes[day] || "",
          "textarea",
        ),
      ],
      submit: (v) =>
        save((s) => {
          s.notes[day] = v.note;
        }),
    });
  }
  function quick() {
    open({
      title: "Quick log",
      body: (
        <div className="quick-options">
          {[250, 500].map((ml) => (
            <button
              type="button"
              key={ml}
              className="secondary"
              onClick={() => addWater(ml)}
            >
              <Droplets size={18} />+{ml} ml
            </button>
          ))}
          {(
            [
              [Leaf, "Food", meal],
              [Droplets, "Water", water],
              [Moon, "Sleep", sleep],
              [Dumbbell, "Whole session", session],
              [Dumbbell, "Exercise", () => exercise()],
              [Scale, "Weight", weight],
              [Activity, "Daily note", note],
              [
                Pencil,
                "Type it",
                () => {
                  close();
                  go("AI Coach");
                },
              ],
            ] as const
          ).map(([Icon, label, fn]) => (
            <button
              type="button"
              key={label}
              className="secondary"
              onClick={fn}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>
      ),
    });
  }
  return {
    meal,
    editMeal,
    addMeal,
    repeatDay,
    water,
    fixWater,
    sleep,
    nights,
    exercise,
    editWorkout,
    session,
    weight,
    note,
    quick,
  };
}
function DayInput() {
  const { day, choose } = useApp();
  return (
    <input
      className="date-input"
      aria-label="Tracking date"
      type="date"
      value={day}
      onChange={(e) => {
        // Browsers without a date picker show a text box, so this can be any text.
        const d = e.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)))
          choose(d);
      }}
    />
  );
}
export function Fitness() {
  const { db, day, open, save } = useApp(),
    log = useLogger(),
    session = db.profile.plan[dow(day)],
    template = sessions[session] || [],
    restricted = db.profile.restricted;
  function configure() {
    open({
      title: "Training plan",
      fields: [
        ...week.map((w, i) =>
          choice("d" + i, w, db.profile.plan[i], Object.keys(sessions)),
        ),
        f(
          "restricted",
          "Restricted exercises (one per line)",
          restricted.join("\n"),
          "textarea",
        ),
      ],
      submit: (v) =>
        save((s) => {
          s.profile.plan = week.map((_, i) => v["d" + i]);
          s.profile.restricted = v.restricted
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean);
        }),
    });
  }
  return (
    <>
      <PageTitle title="Fitness" sub="Training journal" action={<DayInput />} />
      <Section
        title={session.split(" — ").pop() || session}
        action={<LinkBtn onClick={configure}>Edit plan</LinkBtn>}
      >
        <p>
          {fmt(day, { weekday: "long" })} · Log actual completed sets. Stop
          movements that cause pain.
        </p>
        {template.length > 0 && (
          <div className="actions">
            <button className="primary" onClick={log.session}>
              Log whole session
            </button>
          </div>
        )}
        {template.map(([name, sets, min, max]) => (
          <button
            className="list-row"
            key={name}
            disabled={restricted.includes(name)}
            onClick={() => log.exercise(name, max)}
          >
            <Dumbbell size={19} />
            <span>
              <strong>{name}</strong>
              <small>
                {restricted.includes(name)
                  ? "Restricted"
                  : sets +
                    " sets · " +
                    min +
                    "–" +
                    max +
                    (name.includes("minutes")
                      ? " minutes"
                      : name.includes("seconds")
                        ? " seconds"
                        : " reps")}
              </small>
            </span>
            <Plus size={16} />
          </button>
        ))}
        <button className="secondary" onClick={() => log.exercise()}>
          <Plus size={15} />
          Log another exercise
        </button>
      </Section>
      <Section title="Exercise history">
        {db.workouts.length ? (
          [...db.workouts]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((w, i) => (
              <button
                className="data-row"
                key={i}
                onClick={() => log.editWorkout(w)}
              >
                <span>
                  <strong>{w.name}</strong>
                  <small>
                    {w.date} · {w.sets} × {w.reps} · RPE {w.rpe || "—"} {w.note}
                  </small>
                </span>
                <b>{w.weight} kg</b>
                <ChevronRight size={14} />
              </button>
            ))
        ) : (
          <p>Your completed sets will appear here.</p>
        )}
      </Section>
    </>
  );
}
export function Nutrition() {
  const { db, day, open, save } = useApp(),
    log = useLogger(),
    m = totals(db, day),
    p = db.profile,
    recent = useRecent(),
    hasMeals = db.meals.some((x) => x.date === day),
    previous = [...new Set(db.meals.map((x) => x.date))]
      .filter((d) => d < day)
      .sort()
      .at(-1);
  function custom() {
    open({
      title: "Add custom food",
      body: <p>Use the package values per 100 g.</p>,
      fields: [
        f("name", "Food name", "", "text", { required: true }),
        ...["protein", "carbs", "fat"].map((k) =>
          numeric(k, k + " (g per 100 g)", 0, 0, 100),
        ),
      ],
      submit: (v) =>
        save((s) => {
          if (
            s.foods.some(
              (x) => x.name.toLowerCase() === v.name.trim().toLowerCase(),
            )
          )
            throw Error("This food already exists.");
          s.foods.push({
            name: v.name.trim(),
            protein: +v.protein,
            carbs: +v.carbs,
            fat: +v.fat,
          });
        }),
    });
  }
  return (
    <>
      <PageTitle
        title="Nutrition"
        sub="Food & hydration"
        action={<DayInput />}
      />
      <Section title="Daily totals">
        <div className="stat-grid">
          {[
            ["Protein", round(m.protein) + " g"],
            ["Carbohydrates", round(m.carbs) + " g"],
            ["Fat", round(m.fat) + " g"],
            ["Water", (db.water[day] || 0) + " L"],
            ...(p.kcal
              ? [
                  [
                    "Calories",
                    Math.round(4 * (m.protein + m.carbs) + 9 * m.fat) +
                      " / " +
                      p.kcal +
                      " kcal",
                  ],
                ]
              : []),
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <h3>{v}</h3>
            </div>
          ))}
        </div>
        <p>
          {Math.max(0, round(p.protein - m.protein))} g to your minimum protein
          goal.
        </p>
        <div className="actions">
          <button className="primary" onClick={log.meal}>
            <Plus size={16} />
            Log food
          </button>
          <button className="secondary" onClick={log.water}>
            <Droplets size={16} />
            Log water
          </button>
          {db.water[day] !== undefined && (
            <button className="secondary" onClick={log.fixWater}>
              Correct water
            </button>
          )}
        </div>
      </Section>
      {(recent.length > 0 || (previous && !hasMeals)) && (
        <Section title="Log again">
          <p>One tap adds the same portion to this day.</p>
          <div className="chips">
            {recent.map((x) => (
              <button
                className="secondary"
                key={x.name + x.grams}
                onClick={() => log.addMeal(x)}
              >
                <Plus size={14} />
                {x.name} · {x.grams} g
              </button>
            ))}
            {previous && !hasMeals && (
              <button
                className="secondary"
                onClick={() => log.repeatDay(previous)}
              >
                Repeat meals from{" "}
                {fmt(previous, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })}
              </button>
            )}
          </div>
        </Section>
      )}
      <Section
        title="Food diary"
        action={<LinkBtn onClick={custom}>Custom food</LinkBtn>}
      >
        {db.meals
          .filter((x) => x.date === day)
          .map((x, i) => (
            <button
              className="data-row"
              key={i}
              onClick={() => log.editMeal(x)}
            >
              <span>
                <strong>{x.name}</strong>
                <small>{x.grams} g portion</small>
              </span>
              <b>{round((x.protein * x.grams) / 100)} g protein</b>
              <ChevronRight size={14} />
            </button>
          ))}
        {!hasMeals && <p>No meals logged for this date.</p>}
      </Section>
      <Weekly />
    </>
  );
}
// The portions logged most often in the last three weeks.
function useRecent() {
  const { db, day } = useApp(),
    seen = new Map<string, { n: number; m: DB["meals"][number] }>();
  for (const m of db.meals)
    if (
      m.date <= day &&
      m.date >= shift(day, -21) &&
      !m.name.startsWith("Imported ")
    ) {
      const k = m.name + "/" + m.grams;
      seen.set(k, { n: (seen.get(k)?.n || 0) + 1, m });
    }
  return [...seen.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
    .map((x) => x.m);
}
function Weekly() {
  const { db, day } = useApp(),
    ds = Array.from({ length: 7 }, (_, i) => shift(day, i - 6)),
    sleeps = ds
      .map((d) => db.sleep[d]?.hours)
      .filter((h): h is number => typeof h === "number");
  const bedtimeMinutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const changes = ds.slice(1).flatMap((d, i) => {
    const a = db.sleep[ds[i]],
      b = db.sleep[d];
    if (!a || !b) return [];
    const delta = Math.abs(bedtimeMinutes(a.bed) - bedtimeMinutes(b.bed));
    return [Math.min(delta, 1440 - delta)];
  });
  const weekly = ds
    .filter((d) => db.meals.some((m) => m.date === d))
    .map((d) => totals(db, d));
  return (
    <Section title="Last seven days">
      <div className="stat-grid">
        <div>
          <small>Protein goal reached</small>
          <h3>
            {weekly.length
              ? weekly.filter((d) => d.protein >= db.profile.protein).length +
                " of " +
                weekly.length
              : "—"}
          </h3>
          <small>Days with food logged</small>
        </div>
        <div>
          <small>Protein logged</small>
          <h3>{round(weekly.reduce((n, d) => n + d.protein, 0))} g</h3>
        </div>
        <div>
          <small>Bedtime variation</small>
          <h3>
            {changes.length
              ? Math.round(
                  changes.reduce((a, b) => a + b, 0) / changes.length,
                ) + " min"
              : "—"}
          </h3>
          <small>Average across consecutive logged nights</small>
        </div>
        <div>
          <small>Water logged</small>
          <h3>{round(ds.reduce((n, d) => n + (db.water[d] || 0), 0))} L</h3>
        </div>
        <div>
          <small>Average logged sleep</small>
          <h3>
            {sleeps.length
              ? round(sleeps.reduce((a, b) => a + b, 0) / sleeps.length) + " h"
              : "—"}
          </h3>
        </div>
        <div>
          <small>Sleep target reached</small>
          <h3>
            {sleeps.length
              ? sleeps.filter((h) => h >= db.profile.sleepGoal).length +
                " of " +
                sleeps.length
              : "—"}
          </h3>
          <small>Nights logged</small>
        </div>
      </div>
    </Section>
  );
}
export function Progress() {
  const { db, day, open, save } = useApp(),
    log = useLogger(),
    [kind, setKind] = useState("Hairline"),
    [before, setBefore] = useState(""),
    [after, setAfter] = useState("");
  function check(c?: DB["checks"][number]) {
    let photo: File | undefined;
    open({
      title: c ? "Edit check-in" : "Progress check-in",
      body: (
        <label>
          {c?.photo
            ? "Replace private photo (optional)"
            : "Private photo (optional, JPEG, PNG or WebP). Saved smaller, without location data."}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              photo = e.target.files?.[0];
            }}
          />
        </label>
      ),
      fields: [
        f("date", "Date", c?.date || day, "date", { required: true }),
        choice("kind", "Photo category", c?.kind || kind, [
          "Face",
          "Hairline",
          "Physique",
        ]),
        numeric("weight", "Weight (kg, 0 to omit)", c?.weight || 0, 0, 600),
        numeric("waist", "Waist (cm, 0 to omit)", c?.waist || 0, 0, 350),
        numeric("skin", "Skin concern (1–5, 0 to omit)", c?.skin || 0, 0, 5),
        f("scalp", "Scalp condition", c?.scalp),
        f("shedding", "Shedding observations", c?.shedding),
        f("haircut", "Haircut history", c?.haircut),
        numeric(
          "styling",
          "Styling satisfaction (1–5, 0 to omit)",
          c?.styling || 0,
          0,
          5,
        ),
        f("note", "Product tolerance and observations", c?.note, "textarea"),
      ],
      submit: async (v) => {
        const data = photo ? await preparePhoto(photo) : c?.photo || "";
        await save((s) => {
          noFuture(s, v.date);
          const entry = {
            date: v.date,
            kind: v.kind as "Face",
            weight: +v.weight,
            waist: +v.waist,
            skin: +v.skin,
            scalp: v.scalp,
            shedding: v.shedding,
            haircut: v.haircut,
            styling: +v.styling,
            note: v.note,
            photo: data,
          };
          if (c) s.checks[locate(s.checks, c)] = entry;
          else s.checks.push(entry);
        });
      },
      remove: c
        ? () =>
            save((s) => {
              s.checks.splice(locate(s.checks, c), 1);
            })
        : undefined,
    });
  }
  const month = day.slice(0, 7),
    review = db.reviews[month];
  function reviewMonth() {
    open({
      title: "Monthly review",
      fields: [
        f("wins", "Wins", review?.wins, "textarea"),
        f("adjust", "What to adjust", review?.adjust, "textarea"),
        f("focus", "Next month’s focus", review?.focus, "textarea"),
      ],
      submit: (v) =>
        save((s) => {
          s.reviews[month] = { wins: v.wins, adjust: v.adjust, focus: v.focus };
        }),
    });
  }
  const photos = db.checks
      .filter((c) => c.kind === kind && c.photo)
      .sort((a, b) => a.date.localeCompare(b.date)),
    records = new Map<string, number>();
  for (const w of db.workouts)
    records.set(
      exerciseName(db, w.name),
      Math.max(w.weight, records.get(exerciseName(db, w.name)) || 0),
    );
  const ds = Array.from({ length: 7 }, (_, i) => shift(day, i - 6)),
    used = activeDays(db, ds),
    track = used.flatMap((d) => schedule(db, d));
  return (
    <>
      <PageTitle
        title="Progress"
        sub="Your field journal"
        action={<DayInput />}
      />
      <div className="actions">
        <button className="primary" onClick={() => check()}>
          <Plus size={16} />
          Check-in
        </button>
        <button className="secondary" onClick={log.weight}>
          Log weight
        </button>
        <button className="secondary" onClick={log.sleep}>
          Log sleep
        </button>
        <button className="secondary" onClick={log.note}>
          Daily note
        </button>
      </div>
      <Weekly />
      <Section title="Routine consistency">
        <p>
          Across the {used.length} days you used the timeline this week ·{" "}
          {track.filter((t) => t.status === "Completed").length} of{" "}
          {track.length} activities recorded as done. Skincare ·{" "}
          {
            track.filter(
              (t) => t.category === "Skincare" && t.status === "Completed",
            ).length
          }{" "}
          of {track.filter((t) => t.category === "Skincare").length}.
        </p>
        {db.sleep[day] && (
          <p>
            Sleep · {db.sleep[day].bed}–{db.sleep[day].wake} ·{" "}
            {db.sleep[day].quality}. Estimated recovery from sleep duration ·{" "}
            {Math.min(
              100,
              Math.round((db.sleep[day].hours / db.profile.sleepGoal) * 100),
            )}
            %.
          </p>
        )}
        {db.notes[day] && <p>{db.notes[day]}</p>}
      </Section>
      <Section title="Strength records">
        <p>
          Weekly logged volume ·{" "}
          {round(
            db.workouts
              .filter((x) => ds.includes(x.date))
              .reduce((n, w) => n + w.weight * w.sets * w.reps, 0),
          )}{" "}
          kg
        </p>
        {Array.from(records).map(([name, kg]) => (
          <div className="data-row" key={name}>
            <strong>{name}</strong>
            <span>{kg} kg best</span>
          </div>
        ))}
      </Section>
      <Section
        title="Monthly review"
        action={<LinkBtn onClick={reviewMonth}>Edit review</LinkBtn>}
      >
        <p>
          {month} ·{" "}
          {review
            ? [review.wins, review.adjust, review.focus]
                .filter(Boolean)
                .join(" · ")
            : "Record your wins and next month’s focus."}
        </p>
      </Section>
      <Section title="Photo comparison">
        <label>
          Photo category
          <Select
            label="Photo category"
            value={kind}
            onChange={(k) => {
              setKind(k);
              setBefore("");
              setAfter("");
            }}
            options={["Face", "Hairline", "Physique"]}
          />
        </label>
        {photos.length >= 2 ? (
          <div className="comparison">
            {[
              [before, setBefore, "Before"],
              [after, setAfter, "After"],
            ].map((tuple, i) => {
              const val = String(tuple[0] || (i ? photos.length - 1 : 0)),
                set = tuple[1] as (s: string) => void;
              return (
                <label key={i}>
                  {String(tuple[2])}
                  <Select
                    label={String(tuple[2])}
                    value={val}
                    onChange={set}
                    options={photos.map((p, j) => ({
                      value: String(j),
                      label: p.date + " · " + (j + 1),
                    }))}
                  />
                  <PrivatePhoto
                    value={photos[+val]?.photo}
                    alt={kind + " on " + photos[+val]?.date}
                  />
                </label>
              );
            })}
          </div>
        ) : (
          <p>
            Add two dated {kind.toLowerCase()} photos to compare them on this
            device.
          </p>
        )}
      </Section>
      <Section title="Check-in history">
        {db.checks.length ? (
          [...db.checks]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((c, i) => (
              <button className="data-row" key={i} onClick={() => check(c)}>
                <span>
                  <strong>
                    {c.date} · {c.kind}
                  </strong>
                  <small>
                    {[
                      c.weight && c.weight + " kg",
                      c.waist && c.waist + " cm waist",
                      c.skin && "Skin " + c.skin + "/5",
                      c.scalp,
                      c.shedding,
                      c.haircut,
                      c.styling && "Styling " + c.styling + "/5",
                      c.note,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                {c.photo && (
                  <PrivatePhoto
                    className="thumb"
                    value={c.photo}
                    alt={"Private " + c.kind + " check-in"}
                  />
                )}
                <ChevronRight size={14} />
              </button>
            ))
        ) : (
          <p>Your measurements and observations will appear here.</p>
        )}
      </Section>
    </>
  );
}
