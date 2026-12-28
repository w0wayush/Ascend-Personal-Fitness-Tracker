import { useState } from "react";
import { ArrowRight, Check, Undo2 } from "lucide-react";
import { dateAt, fmt, id, type DB, type PlanChange } from "./model";
import {
  adherence,
  applyChanges,
  describe,
  findings,
  gaps,
  proposals,
  reversed,
  sleepDrafts,
  WINDOW,
  type Proposal,
} from "./insights";
import { sessions } from "./training";
import { useLogger } from "./tracking";
import { Trends } from "./Trends";
import { verifyReminderTime } from "./organize";
import { choice, f, numeric, PageTitle, Section, useApp } from "./ui";

function Diff({ changes }: { changes: PlanChange[] }) {
  const { db } = useApp();
  return (
    <div className="diff">
      {changes.map((c, i) => {
        const d = describe(db, c);
        return (
          <div key={i}>
            <small>{d.what}</small>
            <span>
              <s>{d.before}</s>
              <ArrowRight size={14} aria-label="changes to" />
              <b>{d.after}</b>
            </span>
          </div>
        );
      })}
    </div>
  );
}
function commit(db: DB, changes: PlanChange[]) {
  applyChanges(db, changes);
  for (const c of changes)
    if (c.kind === "time" || c.kind === "weekend" || c.kind === "days")
      verifyReminderTime(db, c.id);
}
export function Insights() {
  const { db, today, save, open, toast } = useApp(),
    [busy, setBusy] = useState(false),
    found = findings(db, today),
    list = proposals(db, today),
    missing = gaps(db, today),
    kept = adherence(db, today),
    nights = sleepDrafts(db, today).filter((n) => !n.odd).length,
    log = useLogger();
  const record = (
    s: DB,
    p: Proposal,
    status: "Approved" | "Dismissed",
    changes: PlanChange[],
  ) =>
    s.planLog.push({
      id: id(),
      key: p.key,
      date: dateAt(s.profile.zone),
      title: p.title,
      evidence: p.evidence,
      status,
      changes,
    });
  const run = async (fn: (s: DB) => void, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await save(fn);
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  const approve =
    (p: Proposal, changes = p.changes) =>
    (s: DB) => {
      commit(s, changes);
      record(s, p, "Approved", changes);
    };
  function edit(p: Proposal) {
    open({
      title: "Edit suggestion",
      body: <p>{p.title}. Adjust it, then approve.</p>,
      action: "Approve edited change",
      fields: p.changes.map((c, i) => {
        const label = describe(db, c).what;
        return c.kind === "time" || c.kind === "weekend"
          ? f("c" + i, label, c.after, "time", { required: true })
          : c.kind === "session"
            ? choice("c" + i, label, c.after, Object.keys(sessions))
            : numeric(
                "c" + i,
                label,
                c.kind === "weight" ? c.after : 0,
                1,
                600,
              );
      }),
      submit: async (v) => {
        const changes = p.changes.map((c, i) =>
          c.kind === "weight"
            ? { ...c, after: +v["c" + i] }
            : c.kind === "days"
              ? c
              : { ...c, after: v["c" + i] },
        );
        await save(approve(p, changes));
        toast("Plan updated. You can undo it below.");
      },
    });
  }
  const buttons = (p: Proposal) => (
    <div className="actions">
      <button
        className="primary"
        disabled={busy}
        onClick={() => run(approve(p), "Plan updated. You can undo it below.")}
      >
        <Check size={15} />
        Approve
      </button>
      {p.changes.every((c) => c.kind !== "days") && (
        <button className="secondary" disabled={busy} onClick={() => edit(p)}>
          Edit
        </button>
      )}
      <button
        className="secondary"
        disabled={busy}
        onClick={() =>
          run(
            (s) => record(s, p, "Dismissed", p.changes),
            "Dismissed for four weeks.",
          )
        }
      >
        Not now
      </button>
    </div>
  );
  return (
    <>
      <PageTitle title="Insights" sub="LEARNED FROM YOUR HISTORY" />
      <Section
        title="Suggested plan changes"
        action={<span className="count">{list.length}</span>}
      >
        <p>
          Worked out on this device from the last {WINDOW} days. Nothing changes
          until you approve it. Supplements, treatments, targets and purchases
          are never suggested here.
        </p>
        {list.map((p) => (
          <article className="proposal" key={p.key}>
            <h3>{p.title}</h3>
            <p>{p.reason}</p>
            {/* A whole day is a long list, so its buttons must not be below the screen. */}
            {p.changes.length > 4 && (
              <>
                <p>
                  <strong>Preview only.</strong> Your routine changes when you
                  approve. Tap Edit to correct any time first.
                </p>
                {buttons(p)}
              </>
            )}
            <Diff changes={p.changes} />
            <details>
              <summary>Why this is suggested</summary>
              <ul>
                {p.evidence.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
              <small>{p.limits}</small>
            </details>
            {p.changes.length <= 4 && buttons(p)}
          </article>
        ))}
        {!list.length && (
          <p>
            No change is supported by your records right now. Suggestions need a
            repeated pattern, such as five logged nights or an activity done at
            a different time on five days.
          </p>
        )}
      </Section>
      {nights > 0 && (
        <Section title="Sleep from your activities">
          <p>
            {nights === 1 ? "1 night has" : nights + " nights have"} no sleep
            entry, but you recorded Sleep and Wake up times. Check them before
            they are added.
          </p>
          <div className="actions">
            <button className="primary" onClick={log.nights}>
              Review {nights === 1 ? "1 night" : nights + " nights"}
            </button>
          </div>
        </Section>
      )}
      <Trends />
      <Section title="Last four weeks">
        {found.length ? (
          <div className="stat-grid wide">
            {found.map((x) => (
              <div key={x.label}>
                <small>{x.label}</small>
                <h3>{x.value}</h3>
                <small>{x.detail}</small>
              </div>
            ))}
          </div>
        ) : (
          <p>Log sleep, food, training or weight and trends appear here.</p>
        )}
      </Section>
      {missing.length > 0 && (
        <Section title="Gaps and mismatches">
          {missing.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </Section>
      )}
      {kept.days > 0 && (
        <Section title="Routine by routine">
          <p>
            Across the {kept.days} days you used the timeline. Unrecorded is not
            counted as missed.
          </p>
          {kept.rows.map((r) => (
            <div className="data-row" key={r.id}>
              <span>
                <strong>{r.title}</strong>
                <small>
                  {[
                    r.skipped && r.skipped + " skipped",
                    r.open && r.open + " unrecorded",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Every one recorded as done"}
                </small>
              </span>
              <b>
                {r.done} / {r.due}
              </b>
            </div>
          ))}
        </Section>
      )}
      {db.planLog.length > 0 && (
        <Section title="Plan history">
          {[...db.planLog].reverse().map((e) => (
            <article className="proposal" key={e.id}>
              <strong>{e.title}</strong>
              <br />
              <small>
                {e.status} ·{" "}
                {fmt(e.date, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </small>
              <Diff changes={e.changes} />
              {e.status === "Approved" && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    run((s) => {
                      commit(s, reversed(e.changes));
                      s.planLog.find((x) => x.id === e.id)!.status = "Undone";
                    }, "Change undone.")
                  }
                >
                  <Undo2 size={15} />
                  Undo
                </button>
              )}
            </article>
          ))}
        </Section>
      )}
    </>
  );
}
