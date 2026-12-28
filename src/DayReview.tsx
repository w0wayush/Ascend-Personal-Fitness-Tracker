import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { applyDay, nextDay, type Timed } from "./day";
import { fmt } from "./model";
import { Section, shortTime, useApp } from "./ui";

/** Activities and times read from the text. Nothing is saved before the button. */
export function DayReview({
  rows,
  set,
  saved,
}: {
  rows: Timed[];
  set: (rows: Timed[]) => void;
  saved: (message: string) => void;
}) {
  const { db, save, today } = useApp(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  const edit = (i: number, patch: Partial<Timed>) => {
    setError("");
    set(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  };
  return (
    <div ref={top} className="amount-review">
      <Section
        title="Review your day"
        action={<span className="count">{rows.length}</span>}
      >
        <p>
          Check each time, then approve once to mark them all complete. Your
          routine itself does not change.
        </p>
        {rows.map((r, i) => {
          const old = db.tasks[r.date + "/" + r.id];
          return (
            <fieldset
              className="session-row amount-row"
              key={r.id + i}
              disabled={busy}
            >
              <header>
                <span>
                  <strong>{r.title}</strong>
                  <small>“{r.source}”</small>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={"Leave out " + r.title}
                  onClick={() => set(rows.filter((_, n) => n !== i))}
                >
                  <X size={18} />
                </button>
              </header>
              <div className="two">
                <label>
                  {r.time ? "Time" : "Time (optional)"}
                  <input
                    type="time"
                    aria-label={r.title + " time"}
                    value={r.time}
                    onChange={(e) => edit(i, { time: e.target.value })}
                  />
                </label>
                <label>
                  Date
                  <input
                    type="date"
                    aria-label={r.title + " date"}
                    max={today}
                    value={r.date}
                    onChange={(e) => edit(i, { date: e.target.value })}
                  />
                </label>
              </div>
              <small>
                {[
                  r.time &&
                    r.date &&
                    nextDay(r) &&
                    "The night after " +
                      fmt(r.date, { day: "numeric", month: "short" }),
                  old?.status === "Completed" &&
                    "Replaces " +
                      (old.time ? shortTime(old.time) : "an earlier entry"),
                ]
                  .filter(Boolean)
                  .join(". ")}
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
              try {
                await save((s) => applyDay(s, rows));
                saved(
                  (rows.length === 1
                    ? "1 activity"
                    : rows.length + " activities") + " saved on this device.",
                );
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not save.");
                setBusy(false);
              }
            }}
          >
            Approve & save {rows.length}
          </button>
          <button className="secondary" disabled={busy} onClick={() => set([])}>
            Discard
          </button>
        </div>
      </Section>
    </div>
  );
}
