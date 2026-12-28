import { useState } from "react";
import { Plus, X } from "lucide-react";
import { fmt, type DB } from "./model";
import { exercises, lastSets, lastTime, sameName } from "./insights";

type Row = { id: number; sets: string; reps: string; weight: string };
let next = 0;
const row = (sets = 1, reps = 8, weight = 0): Row => ({
  id: next++,
  sets: String(sets),
  reps: String(reps),
  weight: String(weight),
});
/** Exercise name plus one line per weight or rep count, so a whole exercise is one save. */
export function SetRows({
  db,
  day,
  start,
  max,
}: {
  db: DB;
  day: string;
  start: string;
  max?: number;
}) {
  const from = (name: string) => {
      const last = name ? lastSets(db, name, day) : [];
      return last.length
        ? last.map((s) => row(s.sets, s.reps, s.weight))
        : [row()];
    },
    [name, setName] = useState(start),
    [rows, setRows] = useState(() => from(start)),
    [touched, setTouched] = useState(false),
    known = exercises(db),
    last = name.trim() ? lastTime(db, name, day, max) : null,
    words = name.toLowerCase().split(/\s+/).filter(Boolean),
    matches = known.some((n) => sameName(n, name))
      ? []
      : known
          .filter((n) => words.every((w) => n.toLowerCase().includes(w)))
          .slice(0, 6);
  const rename = (value: string) => {
    setName(value);
    // Never replace numbers that were already typed.
    if (!touched) setRows(from(value));
  };
  const edit = (list: Row[]) => {
    setTouched(true);
    setRows(list);
  };
  const cell = (
    r: Row,
    i: number,
    key: "sets" | "reps" | "weight",
    label: string,
    min: number,
    top: number,
    step: number | "any",
  ) => (
    <label>
      {label}
      <input
        type="number"
        inputMode={key === "sets" ? "numeric" : "decimal"}
        aria-label={"Line " + (i + 1) + " " + label}
        value={r[key]}
        min={min}
        max={top}
        step={step}
        required
        onChange={(e) =>
          edit(
            rows.map((x) =>
              x.id === r.id ? { ...x, [key]: e.target.value } : x,
            ),
          )
        }
      />
    </label>
  );
  return (
    <div className="set-rows">
      <label>
        Exercise
        <input
          name="name"
          value={name}
          required
          autoComplete="off"
          autoCapitalize="sentences"
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      {matches.length > 0 && (
        <div className="chips" aria-label="Exercises you have logged">
          {matches.map((n) => (
            <button
              type="button"
              className="secondary"
              key={n}
              onClick={() => rename(n)}
            >
              {n}
            </button>
          ))}
        </div>
      )}
      {last && (
        <p>
          Last time, {fmt(last.date, { day: "numeric", month: "short" })}:{" "}
          {lastSets(db, name, day)
            .map(
              (s) =>
                s.sets +
                " × " +
                s.reps +
                (s.weight ? " at " + s.weight + " kg" : ""),
            )
            .join(", ")}
          . {last.hint}
          {!touched && " Change or remove what you did not do today."}
        </p>
      )}
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(
          rows.map((r) => ({
            sets: +r.sets,
            reps: +r.reps,
            weight: +r.weight,
          })),
        )}
      />
      {rows.map((r, i) => (
        <div className="set-row" key={r.id}>
          {cell(r, i, "sets", "Sets", 1, 100, 1)}
          {cell(r, i, "reps", "Reps", 0.5, 9999, "any")}
          {cell(r, i, "weight", "kg", 0, 1000, "any")}
          <button
            type="button"
            className="icon-btn"
            aria-label={"Remove line " + (i + 1)}
            disabled={rows.length === 1}
            onClick={() => edit(rows.filter((x) => x.id !== r.id))}
          >
            <X size={17} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => {
          const p = rows.at(-1)!;
          edit([...rows, { ...p, id: next++, sets: "1" }]);
        }}
      >
        <Plus size={15} />
        Add a different weight or reps
      </button>
      <small>Use seconds for holds, and 0 kg for bodyweight.</small>
    </div>
  );
}
