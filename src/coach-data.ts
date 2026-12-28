import { planned, schedule, shift, totals, dow, type DB } from "./model";
import { names, taskId } from "./release";
import { week } from "./catalog";
import {
  ACTION,
  evidenceFor,
  datedClauses,
  isUncertain,
} from "../netlify/functions/lib/guard.mjs";
export type Draft = { id: string; date: string; note: string };
export const topics = [
  "profile",
  "skin",
  "hair",
  "body",
  "supplements",
  "fitness",
  "nutrition",
  "hydration",
  "sleep",
  "inventory",
  "progress",
  "schedule",
] as const;
const dayNames = (ds: number[]) => ds.map((d) => week[d]);
const nextTitled = (db: DB, from: string, title: string) => {
  for (let i = 0; i <= 14; i++) {
    const d = shift(from, i);
    if (
      planned(db, d).some((r) => r.id === "pm" && r.title === title) ||
      (title === "Hair wash & styling" &&
        planned(db, d).some(
          (r) => r.id === "hair" && db.profile.wash.includes(dow(d)),
        ))
    )
      return d;
  }
  return null;
};
// Minimum necessary context: only the topics the question needs, never photos, conditions,
// medicines, lab values or free-text notes.
export function relevantData(db: DB, date: string, requested: string[]) {
  const p = db.profile,
    days = Array.from({ length: 7 }, (_, i) => shift(date, -i)),
    out: Record<string, unknown> = { date };
  for (const topic of new Set(requested)) {
    switch (topic) {
      case "profile":
        out.profile = {
          goals: [p.goal, p.secondary],
          diet: p.diet,
          training: p.training,
          heightCm: p.height,
          weightKg: p.weight,
          budget: p.budget,
        };
        break;
      case "skin":
        out.skin = {
          profile: p.skin,
          retinolWeekdays: dayNames(p.retinol),
          salicylicAcidStart: p.acid,
          salicylicAcidEveryDays: p.acidInterval,
          nextRetinolNight: nextTitled(db, date, "Retinol night"),
          nextSalicylicAcidNight: nextTitled(db, date, "Salicylic acid night"),
          routines: schedule(db, date)
            .filter((r) => r.category === "Skincare")
            .map((r) => ({
              title: r.title,
              time: r.time,
              status: r.status,
              instructions: r.instructions,
              products: r.products.map(
                (id) => db.products.find((p) => p.id === id)?.name,
              ),
            })),
        };
        break;
      case "hair":
        out.hair = {
          profile: p.hair,
          washWeekdays: dayNames(p.wash),
          nextWashDay: nextTitled(db, date, "Hair wash & styling"),
          today: schedule(db, date)
            .filter((r) => r.category === "Haircare")
            .map((r) => ({
              title: r.title,
              status: r.status,
              instructions: r.instructions,
              products: r.products.map(
                (id) => db.products.find((p) => p.id === id)?.name,
              ),
            })),
        };
        break;
      case "body": {
        const m = db.products.find((p) => p.id === db.bodyMoisturizer);
        out.body = {
          skin: "dry",
          routineSteps: [
            "Shower with body wash",
            "Pat skin dry",
            "Apply body moisturizer while slightly damp",
          ],
          today: schedule(db, date)
            .filter((r) => r.id === "body" || r.id === "post-shower")
            .map((r) => ({ title: r.title, time: r.time, status: r.status })),
          bodyWash: db.products.find((p) => p.id === "wash")?.status,
          moisturizer: m
            ? { name: m.name, status: m.status }
            : "Not selected yet",
        };
        break;
      }
      case "supplements":
        out.supplements = db.supplements.map((s) => ({
          name: names[s.id],
          approval: s.review,
          evidenceOrClinicianRecorded: !!s.evidence.trim() || s.clinician,
          dose: s.dose,
          units: s.units,
          start: s.start,
          stop: s.stop,
          purchase: db.products.find((x) => x.id === s.productId)?.status,
          today: db.tasks[date + "/" + taskId(s.id)]?.status || "Unrecorded",
        }));
        break;
      case "fitness":
        out.fitness = {
          plan: p.plan,
          restricted: p.restricted,
          today: schedule(db, date)
            .filter((r) => r.id === "gym")
            .map((r) => ({ title: r.title, status: r.status })),
          recent: db.workouts
            .filter((w) => days.includes(w.date))
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-24)
            .map(({ date, name, sets, reps, weight }) => ({
              date,
              name,
              sets,
              reps,
              weight,
            })),
        };
        break;
      case "nutrition":
        out.nutrition = {
          diet: p.diet,
          target: [p.protein, p.upper],
          totals: db.meals.some((m) => m.date === date)
            ? totals(db, date)
            : "Nothing logged yet",
          foods: db.meals
            .filter((m) => m.date === date)
            .map((m) => ({ food: m.name, grams: m.grams })),
        };
        break;
      case "hydration":
        out.hydration = {
          litres: db.water[date] ?? null,
          target: p.water,
          week: days.map((d) => ({ date: d, litres: db.water[d] ?? null })),
        };
        break;
      case "sleep":
        out.sleep = {
          goal: p.sleepGoal,
          week: days.map((d) => ({
            date: d,
            hours: db.sleep[d]?.hours,
            quality: db.sleep[d]?.quality,
          })),
        };
        break;
      case "inventory":
        out.inventory = db.products.map((x) => ({
          name: x.name,
          brand: x.brand,
          category: x.category,
          status: x.status,
          stock: x.stock,
          size: x.size,
          merchant: x.merchant,
          listedPriceInr: x.offerPrice,
          linkVerified: !!x.verified,
          hasLink: !!x.url,
        }));
        break;
      case "progress":
        out.progress = {
          measurements: db.checks
            .filter((c) => c.date <= date)
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-12)
            // Zero means "left blank" in a check-in, so it is sent as null.
            .map(({ date, weight, waist, skin, styling }) => ({
              date,
              weight: weight || null,
              waist: waist || null,
              skin: skin || null,
              styling: styling || null,
            })),
          week: days.map((d) => ({
            date: d,
            protein: db.meals.some((m) => m.date === d)
              ? totals(db, d).protein
              : null,
            water: db.water[d] ?? null,
            sleep: db.sleep[d]?.hours,
            completed: Object.entries(db.tasks).filter(
              ([k, v]) => k.startsWith(d + "/") && v.status === "Completed",
            ).length,
          })),
        };
        break;
      case "schedule":
        out.schedule = schedule(db, date).map(
          ({ id, title, time, status }) => ({ id, title, time, status }),
        );
        break;
    }
  }
  return out;
}
export const observed = [
  ["step/hair/wash", "Washed hair"],
  ["step/hair/conditioner", "Used conditioner"],
  ["step/pm/retinol", "Applied retinol"],
  ["step/pm/acid", "Used salicylic acid"],
  ["step/body/wash", "Used body wash"],
] as const;
export function candidates(db: DB, d: string) {
  const m = db.products.find((p) => p.id === db.bodyMoisturizer);
  return [
    ...schedule(db, d).map((r) => ({ id: r.id, title: r.title })),
    ...observed.map(([id, title]) => ({ id, title })),
    ...(m
      ? [{ id: "step/post-shower/" + m.id, title: "Applied " + m.name }]
      : []),
    { id: "note", title: "Explicit observation" },
  ];
}
// Whole-routine ids lose to the product step they contain ("applied lotion" is the step, not the routine).
const narrow = (hits: { id: string; title: string }[]) =>
  hits.filter(
    (h) =>
      h.id.startsWith("step/") ||
      !hits.some((o) => o.id.startsWith("step/" + h.id + "/")),
  );
export function localDrafts(db: DB, t: string, today: string) {
  const drafts: Draft[] = [],
    questions: string[] = [];
  for (const { clause: part, date } of datedClauses(t, today)) {
    if (isUncertain(part)) {
      questions.push("Please confirm what happened and on which date: " + part);
      continue;
    }
    const hits = ACTION.test(part)
      ? narrow(
          candidates(db, date).filter(
            (c) => c.id !== "note" && evidenceFor(c.id, c.title)?.test(part),
          ),
        )
      : [];
    if (hits.length !== 1) {
      questions.push(
        (hits.length > 1
          ? "Which of these did you do? "
          : "Which activity and date should this describe? ") + part,
      );
      continue;
    }
    if (!drafts.some((x) => x.id === hits[0].id && x.date === date))
      drafts.push({ id: hits[0].id, date, note: part });
  }
  return { drafts, questions };
}
