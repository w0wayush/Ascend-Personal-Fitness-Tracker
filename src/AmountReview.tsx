import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { applyAmounts, type Amount } from "./amounts";
import { totals } from "./model";
import { Section, shortTime, useApp } from "./ui";

export type AmountRow = Amount & { key: string };
const label = {
  food: "Food",
  water: "Water",
  sleep: "Sleep",
  weight: "Weight",
};
const one = (n: number) => Math.round(n * 10) / 10;

/** Every amount read from the text, editable, with its effect. Nothing is saved before the button. */
export function AmountReview({
  rows,
  set,
  saved,
}: {
  rows: AmountRow[];
  set: (rows: AmountRow[]) => void;
  saved: (message: string) => void;
}) {
  const { db, save, today } = useApp(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer Chromium returns a promise here, which React would call as cleanup.
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  const edit = (key: string, patch: object) => {
    setError("");
    set(
      rows.map((r) => (r.key === key ? ({ ...r, ...patch } as AmountRow) : r)),
    );
  };
  const effect = (r: AmountRow) => {
    if (r.kind === "food") {
      const food = db.foods.find((f) => f.name === r.food),
        // Includes the other foods in this list for the same day.
        listed = rows.reduce((n, x) => {
          const f =
            x.kind === "food" && x.date === r.date
              ? db.foods.find((y) => y.name === x.food)
              : undefined;
          return x.kind === "food" && f ? n + (f.protein * x.grams) / 100 : n;
        }, 0);
      return (
        food &&
        one((food.protein * r.grams) / 100) +
          " g protein · day total becomes " +
          one(totals(db, r.date).protein + listed) +
          " g"
      );
    }
    if (r.kind === "water")
      return (
        "Day total becomes " +
        Math.round(
          (db.water[r.date] || 0) * 1000 +
            rows.reduce(
              (n, x) =>
                x.kind === "water" && x.date === r.date ? n + x.ml : n,
              0,
            ),
        ) /
          1000 +
        " L"
      );
    if (r.kind === "sleep") {
      const old = db.sleep[r.date];
      return old
        ? "Replaces " +
            shortTime(old.bed) +
            "–" +
            shortTime(old.wake) +
            ", already logged"
        : r.bed && r.wake
          ? shortTime(r.bed) + " to " + shortTime(r.wake)
          : "";
    }
    return "Added as a weigh-in. Your targets stay as they are.";
  };
  return (
    <div ref={top} className="amount-review">
      <Section
        title="Review amounts"
        action={<span className="count">{rows.length}</span>}
      >
        <p>Read on this device. Nothing is saved until you approve.</p>
        {rows.map((r) => {
          const number = (
            field: string,
            text: string,
            value: number,
            max: number,
          ) => (
            <label>
              {text}
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                max={max}
                defaultValue={value}
                onChange={(e) =>
                  edit(r.key, { [field]: Number(e.target.value) })
                }
              />
            </label>
          );
          return (
            <fieldset
              className="session-row amount-row"
              key={r.key}
              disabled={busy}
            >
              <header>
                <span>
                  <strong>{label[r.kind]}</strong>
                  <small>“{r.source}”</small>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={"Leave out " + r.source}
                  onClick={() => set(rows.filter((x) => x.key !== r.key))}
                >
                  <X size={18} />
                </button>
              </header>
              <div className="two">
                {r.kind === "food" && (
                  <>
                    <label>
                      Food
                      <select
                        value={r.food}
                        onChange={(e) => edit(r.key, { food: e.target.value })}
                      >
                        {db.foods.map((f) => (
                          <option key={f.name}>{f.name}</option>
                        ))}
                      </select>
                    </label>
                    {number("grams", "Portion (g)", r.grams, 10000)}
                  </>
                )}
                {r.kind === "water" && number("ml", "Amount (ml)", r.ml, 10000)}
                {r.kind === "weight" && number("kg", "Weight (kg)", r.kg, 600)}
                {r.kind === "sleep" && (
                  <>
                    <label>
                      Bedtime
                      <input
                        type="time"
                        value={r.bed}
                        onChange={(e) => edit(r.key, { bed: e.target.value })}
                      />
                    </label>
                    <label>
                      Wake time
                      <input
                        type="time"
                        value={r.wake}
                        onChange={(e) => edit(r.key, { wake: e.target.value })}
                      />
                    </label>
                    <label>
                      Sleep quality
                      <select
                        value={r.quality}
                        onChange={(e) =>
                          edit(r.key, { quality: e.target.value })
                        }
                      >
                        {["Unrated", "Poor", "Fair", "Good", "Excellent"].map(
                          (q) => (
                            <option key={q}>{q}</option>
                          ),
                        )}
                      </select>
                    </label>
                  </>
                )}
                <label>
                  {r.kind === "sleep" ? "Date you woke up" : "Log date"}
                  <input
                    type="date"
                    max={today}
                    value={r.date}
                    onChange={(e) => edit(r.key, { date: e.target.value })}
                  />
                </label>
              </div>
              <small>
                {[effect(r), "hint" in r && r.hint].filter(Boolean).join(". ")}
              </small>
            </fieldset>
          );
        })}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await applyAmounts(save, db, rows);
                saved(
                  rows.length +
                    (rows.length === 1 ? " entry" : " entries") +
                    " saved on this device.",
                );
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save.");
                setBusy(false);
              }
            }}
          >
            {busy
              ? "Saving…"
              : "Approve & save " +
                (rows.length === 1 ? "1 entry" : rows.length + " entries")}
          </button>
          <button className="secondary" disabled={busy} onClick={() => set([])}>
            Discard all
          </button>
        </div>
      </Section>
    </div>
  );
}
