import { names, taskId, type Supplement } from "./release";
import { week, states } from "./catalog";
import { dateAt, type DB } from "./model";
import { useApp, choice, days, f, Section } from "./ui";
export function Supplements({
  verify,
}: {
  verify: (db: DB, id: string) => void;
}) {
  const { db, open, save } = useApp();
  function edit(s: Supplement) {
    const p = db.products.find((p) => p.id === s.productId)!,
      r = db.rules.find((r) => r.id === taskId(s.id))!;
    open({
      title: names[s.id],
      body: (
        <p>
          Record your own reviewed plan. Supplement doses can have side effects
          or interactions. For B12, D3 and magnesium, record a relevant lab
          result with units and date or confirm clinician guidance. Magnesium
          units should identify elemental magnesium.
        </p>
      ),
      fields: [
        f("brand", "Brand", p.brand),
        f("product", "Product name", p.name, "text", { required: true }),
        choice("purchase", "Purchase status", p.status, [...states]),
        f("dose", "Dose", s.dose, "number", { min: 0, step: 0.001 }),
        f("units", "Dose units", s.units),
        f("purpose", "Intended purpose", s.purpose),
        f(
          "evidence",
          "Relevant test, result, units and date",
          s.evidence,
          "textarea",
        ),
        choice(
          "clinical",
          "Clinician guidance confirmed",
          s.clinician ? "Yes" : "No",
          ["No", "Yes"],
        ),
        choice("review", "Medical review and activation", s.review, [
          "Pending",
          "Not approved",
          "Approved",
        ]),
        f("conditions", "Conditions reviewed (or none)", db.profile.conditions),
        f("meds", "Medicines reviewed (or none)", db.profile.meds),
        f("start", "Start date", s.start, "date"),
        f("stop", "Stop date", s.stop, "date"),
        days("days", "Days taken", r.days),
        f("time", "Reminder time", r.time, "time", { required: true }),
        f("effect", "New side-effect observation", "", "textarea"),
        f("on", "Observation date", dateAt(db.profile.zone), "date", {
          required: true,
        }),
      ],
      submit: (v) =>
        save((db) => {
          const sup = db.supplements.find((x) => x.id === s.id)!,
            product = db.products.find((x) => x.id === s.productId)!,
            rule = db.rules.find((x) => x.id === r.id)!;
          const days = v.days.trim()
            ? v.days
                .split(",")
                .map((x) =>
                  week.findIndex(
                    (w) =>
                      w.slice(0, 3).toLowerCase() ===
                      x.trim().slice(0, 3).toLowerCase(),
                  ),
                )
            : [];
          if (days.includes(-1) || new Set(days).size !== days.length)
            throw Error("Use distinct weekday names.");
          if (
            v.review === "Approved" &&
            (!v.conditions.trim() || !v.meds.trim() || !days.length)
          )
            throw Error(
              "Review conditions, medicines and frequency before approval.",
            );
          if (
            s.id === "creatine" &&
            v.review === "Approved" &&
            db.profile.supp !== "Approved"
          )
            throw Error("Use Review regimen to approve creatine first.");
          if (
            ["b12", "d3", "magnesium"].includes(s.id) &&
            v.review === "Approved" &&
            v.clinical !== "Yes" &&
            !v.evidence.trim()
          )
            throw Error(
              "Record a relevant test result or confirm clinician guidance before approval.",
            );
          if (
            v.review === "Approved" &&
            (!(Number(v.dose) > 0) || !v.units.trim())
          )
            throw Error("Enter the reviewed dose and units.");
          if (v.stop && v.start && v.stop < v.start)
            throw Error("Stop date must follow start date.");
          Object.assign(sup, {
            dose: v.dose,
            units: v.units,
            purpose: v.purpose,
            review: v.review,
            evidence: v.evidence,
            clinician: v.clinical === "Yes",
            start: v.start,
            stop: v.stop,
          });
          if (v.effect.trim())
            sup.observations.push({ date: v.on, text: v.effect.trim() });
          db.profile.conditions = v.conditions;
          db.profile.meds = v.meds;
          if (s.id === "creatine" && v.review !== "Approved")
            db.profile.supp =
              v.review === "Pending" ? "Not started" : "Not approved";
          Object.assign(product, {
            brand: v.brand,
            name: v.product,
            status: v.purchase,
          });
          Object.assign(rule, { days, time: v.time });
          verify(db, rule.id);
        }),
    });
  }
  return (
    <Section title="Supplement inventory">
      {db.supplements.map((s) => {
        const rid = taskId(s.id),
          logs = Object.entries(db.tasks)
            .filter(([k]) => k.endsWith("/" + rid))
            .sort(([a], [b]) => b.localeCompare(a));
        return (
          <div key={s.id}>
            <button className="list-row" onClick={() => edit(s)}>
              <span>
                <strong>{names[s.id]}</strong>
                <small>
                  {s.review} ·{" "}
                  {s.dose ? s.dose + " " + s.units : "Dose unspecified"}
                </small>
              </span>
            </button>
            <details>
              <summary>
                Adherence & observations ({logs.length + s.observations.length})
              </summary>
              {logs.map(([k, v]) => (
                <p key={k}>
                  {k.slice(0, 10)} · {v.status} {v.note}
                </p>
              ))}
              {s.observations.map((o, i) => (
                <p key={i}>
                  {o.date} · {o.text}
                </p>
              ))}
              {!logs.length && !s.observations.length && <p>No entries yet.</p>}
            </details>
          </div>
        );
      })}
    </Section>
  );
}
