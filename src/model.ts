import { z } from "zod";
import {
  createStore,
  get,
  getMany,
  set,
  update,
  promisifyRequest,
} from "idb-keyval";
import {
  allDays,
  bodyText,
  categories,
  foods,
  hairWash,
  inventory,
  oldBodyText,
  oldPostShowerText,
  postShowerText,
  routines,
  states,
} from "./catalog";
import {
  names,
  offers,
  suppIds,
  supplementSchema,
  taskId,
  OFFER_CHECKED,
} from "./release";
import { sessions } from "./training";
const str = z.string(),
  num = z.number().finite().nonnegative(),
  positive = num.positive(),
  date = z.iso.date(),
  time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const days = z
  .array(z.number().int().min(0).max(6))
  .refine((a) => new Set(a).size === a.length);
const record = <T extends z.ZodType>(s: T) => z.record(str, s);
const rule = z.object({
  id: str,
  title: str.min(1),
  category: z.enum(categories),
  time,
  days,
  monthDay: z.number().int().min(0).max(31).optional(),
  weekend: time.or(z.literal("")),
  instructions: str,
  products: z.array(str),
});
const product = z.object({
  id: str,
  name: str.min(1),
  category: str,
  brand: str,
  status: z.enum(states),
  size: str,
  stock: num,
  price: num,
  purchased: date.or(z.literal("")),
  expiry: date.or(z.literal("")),
  merchant: str.default(""),
  verified: str.default(""),
  verifiedBy: z.enum(["", "user", "link-check"]).default(""),
  verification: str.default(""),
  offerPrice: num.nullable().default(null),
  offerSize: str.default(""),
  url: str.refine((s) => !s || /^https?:\/\//i.test(s)),
  frequency: str,
  instructions: str,
  safety: str,
});
const food = z.object({ name: str.min(1), protein: num, carbs: num, fat: num });
const taskLog = z.object({
  status: z.enum(["Pending", "Completed", "Skipped"]),
  time: time.optional(),
  note: str,
  steps: z.array(str).optional(),
  // When the circle was tapped, recorded only for the day in progress. Used to learn realistic times.
  doneAt: z.iso.datetime().optional(),
});
// The only plan fields a history-based suggestion may ever change. Supplements, treatments, targets
// and products have no representation here on purpose.
const planChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("time"), id: str, before: time, after: time }),
  // Empty means Saturday and Sunday follow the weekday time.
  z.object({
    kind: z.literal("weekend"),
    id: str,
    before: time.or(z.literal("")),
    after: time.or(z.literal("")),
  }),
  z.object({ kind: z.literal("days"), id: str, before: days, after: days }),
  z.object({
    kind: z.literal("session"),
    day: z.number().int().min(0).max(6),
    before: str,
    after: str,
  }),
  z.object({ kind: z.literal("weight"), before: positive, after: positive }),
]);
const planEntry = z.object({
  id: str,
  key: str,
  date,
  title: str,
  evidence: z.array(str),
  status: z.enum(["Approved", "Dismissed", "Undone"]),
  changes: z.array(planChange),
});
const workout = z.object({
  date,
  name: str.min(1),
  sets: positive.int(),
  reps: positive,
  weight: num,
  rpe: num.max(10),
  note: str,
});
const check = z.object({
  date,
  weight: num,
  waist: num,
  skin: num.max(5),
  scalp: str,
  shedding: str,
  haircut: str,
  styling: num.max(5),
  note: str,
  // Kept in its own record and referenced here. Backups, and records from earlier versions, hold the
  // image itself.
  photo: str.regex(
    /^$|^photo\/[\w-]+$|^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/,
  ),
  kind: z.enum(["Face", "Hairline", "Physique"]),
});
const profile = z
  .object({
    name: str.min(1),
    country: str,
    diet: str,
    height: positive,
    weight: positive,
    goal: str,
    secondary: str,
    budget: str,
    training: str,
    skin: str,
    hair: str,
    zone: str.refine((s) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: s });
        return true;
      } catch {
        return false;
      }
    }),
    protein: positive,
    upper: positive,
    water: positive,
    kcal: num,
    sleepGoal: positive.max(24),
    retinol: days.refine(
      (ds) => ds.length <= 3 && ds.every((d) => !ds.includes((d + 1) % 7)),
    ),
    wash: days,
    acid: date.or(z.literal("")),
    acidInterval: z.number().int().min(10).max(14),
    supp: z.enum(["Not started", "Not approved", "Approved"]),
    reviewed: z.boolean(),
    conditions: str,
    meds: str,
    reminders: z.boolean(),
    plan: z.array(str).length(7),
    restricted: z.array(str),
  })
  .refine((p) => p.upper >= p.protein && (p.supp !== "Approved" || p.reviewed));
export const schema = z.object({
  version: z.literal(2),
  revision: z.union([z.literal(1), z.literal(2)]).optional(),
  supplements: z.array(supplementSchema).default([]),
  bodyMoisturizer: str.default(""),
  profile,
  rules: z.array(rule),
  products: z.array(product),
  tasks: record(taskLog),
  foods: z.array(food),
  meals: z.array(food.extend({ date, grams: positive })),
  water: record(num),
  sleep: record(
    z.object({ bed: time, wake: time, hours: num.max(24), quality: str }),
  ),
  workouts: z.array(workout),
  checks: z.array(check),
  notes: record(str),
  legacy: record(z.unknown()),
  reviews: record(z.object({ wins: str, adjust: str, focus: str })).default({}),
  history: record(z.array(rule)).default({}),
  planLog: z.array(planEntry).default([]),
});
export type DB = z.infer<typeof schema>;
export type Rule = z.infer<typeof rule>;
export type Product = z.infer<typeof product>;
export type PlanChange = z.infer<typeof planChange>;
export type Profile = DB["profile"];
export type Mutate = (
  fn: (db: DB) => void,
  options?: { restoring?: boolean },
) => Promise<void>;
export const id = () => crypto.randomUUID();
export const dateAt = (zone: string, now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export const clockAt = (zone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d + "T12:00Z") + 86400000 * n).toISOString().slice(0, 10);
export const dow = (d: string) => new Date(d + "T12:00Z").getUTCDay();
// Times before 05:00 belong to the night that follows the listed date, as the timeline shows them.
// Wind-down and sleep run later than that on some nights, so any morning time for them is the same night.
const nightEnd = "12:00";
export const isLate = (t: string, id = "") =>
  t < (id === "sleep" || id === "wind" ? nightEnd : "05:00");
export const occursAt = (d: string, t: string, id = "") =>
  (isLate(t, id) ? shift(d, 1) : d) + "T" + t;
/** When the previous day stops being "still going": 05:00, or three hours after a later planned bedtime. */
export const nightEnds = (db: DB) => {
  const t = db.rules.find((r) => r.id === "sleep")?.time || "";
  if (!t || !isLate(t, "sleep")) return "05:00";
  const end = String(+t.slice(0, 2) + 3).padStart(2, "0") + t.slice(2);
  return end < "05:00" ? "05:00" : end > nightEnd ? nightEnd : end;
};
export const nowIn = (zone: string) => dateAt(zone) + "T" + clockAt(zone);
export const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(d + "T12:00Z").toLocaleDateString("en-GB", {
    ...opts,
    timeZone: "UTC",
  });
export function initial(): DB {
  return upgrade(
    schema.parse({
      version: 2,
      profile: {
        name: "You",
        country: "Not set",
        diet: "Not set",
        height: 170,
        weight: 70,
        training: "Not set",
        goal: "Not set",
        secondary: "Not set",
        budget: "Not set",
        skin: "Not set",
        hair: "Not set",
        zone: "Asia/Kolkata",
        protein: 115,
        upper: 130,
        water: 2.5,
        kcal: 0,
        sleepGoal: 8,
        retinol: [2, 6],
        wash: [1, 4, 6],
        acid: "",
        acidInterval: 14,
        supp: "Not started",
        reviewed: false,
        conditions: "",
        meds: "",
        reminders: false,
        plan: [Object.keys(sessions)[6], ...Object.keys(sessions).slice(0, 6)],
        restricted: [],
      },
      rules: routines.map(
        ([id, title, category, time, instructions, products]) => ({
          id,
          title,
          category,
          time,
          weekend: "",
          monthDay: id === "photos" ? 1 : 0,
          instructions,
          products: products.split(" ").filter(Boolean),
          days: id === "work" || id === "projects" ? [1, 2, 3, 4, 5] : allDays,
        }),
      ),
      products: inventory.map(
        ([id, name, category, brand, status, frequency, instructions]) => ({
          id,
          name,
          category,
          brand,
          status,
          frequency,
          instructions,
          size: id === "conditioner" ? "175 ml" : id === "wash" ? "400 ml" : "",
          price: 0,
          stock: status === "Already owned" ? 1 : 0,
          purchased: "",
          expiry: "",
          url: "",
          safety:
            id === "retinol"
              ? "Avoid during pregnancy. Stop if significant irritation occurs."
              : "",
        }),
      ),
      foods: foods.map(([name, protein, carbs, fat]) => ({
        name,
        protein,
        carbs,
        fat,
      })),
      tasks: {},
      meals: [],
      water: {},
      sleep: {},
      workouts: [],
      checks: [],
      notes: {},
      legacy: {},
      history: {},
    }),
  );
}
export function supplementEnabled(db: DB, rid: string, d?: string) {
  const sup = db.supplements.find((s) => taskId(s.id) === rid);
  if (!sup) return rid !== "supp" && !rid.startsWith("supp-");
  return (
    sup.review === "Approved" &&
    (sup.id !== "creatine" ||
      (db.profile.supp === "Approved" && db.profile.reviewed)) &&
    (!d || ((!sup.start || d >= sup.start) && (!sup.stop || d <= sup.stop)))
  );
}
export const REVISION = 2;
// Revision 1 -> 2 (ASCEND 2.1 final): seeded purchase links keep provenance, the body routine gets
// explicit steps, nothing the user wrote is overwritten, and re-running changes nothing.
export function upgrade(db: DB): DB {
  if (db.revision === REVISION) return db;
  if (!db.revision) {
    for (const p of db.products) {
      const offer = offers[p.id];
      if (
        offer &&
        !p.url &&
        p.name === inventory.find((i) => i[0] === p.id)?.[1]
      )
        Object.assign(p, { merchant: offer.merchant, url: offer.url });
      if (p.id === "wash" && p.status === "Need to purchase" && !p.stock) {
        p.status = "Already owned";
        p.stock = 1;
      }
    }
    for (const [i, id] of suppIds.entries()) {
      const product =
        db.products.find((p) => p.id === id) ||
        db.products.find(
          (p) => p.name.toLowerCase() === names[id].toLowerCase(),
        );
      const productId = product?.id || id;
      if (!product)
        db.products.push(
          productSchemaDefault(productId, names[id], "Supplements"),
        );
      if (!db.supplements.some((s) => s.id === id))
        db.supplements.push({
          id,
          productId,
          dose: id === "creatine" ? "3" : "",
          units: id === "creatine" ? "g" : "",
          purpose: "",
          review:
            id === "creatine" && db.profile.supp === "Approved"
              ? "Approved"
              : id === "creatine" && db.profile.supp === "Not approved"
                ? "Not approved"
                : "Pending",
          evidence: "",
          clinician: false,
          start: "",
          stop: "",
          observations: [],
        });
      if (!db.rules.some((r) => r.id === taskId(id)))
        db.rules.push({
          id: taskId(id),
          title: names[id],
          category: "Supplements",
          time: "10:" + String(20 + i),
          days: allDays,
          weekend: "",
          instructions: "Follow your reviewed regimen.",
          products: [productId],
        });
    }
  }
  // Seeded links only: a URL you changed or confirmed yourself is never touched.
  for (const p of db.products) {
    const offer = offers[p.id];
    if (!offer || p.url !== offer.url || p.verifiedBy === "user") continue;
    if (offer.check === "match")
      Object.assign(p, {
        verified: OFFER_CHECKED,
        verifiedBy: "link-check",
        verification: offer.note,
        offerSize: offer.size,
        offerPrice: offer.price,
      });
    else
      Object.assign(p, {
        verified: "",
        verifiedBy: "",
        verification: offer.note,
        offerSize: "",
        offerPrice: null,
      });
  }
  const shower = db.rules.find((r) => r.id === "body");
  if (shower && shower.instructions === oldBodyText)
    shower.instructions = bodyText;
  const post = db.rules.find((r) => r.id === "post-shower");
  if (post && post.instructions === oldPostShowerText)
    post.instructions = postShowerText;
  if (shower && !post) {
    const minutes =
      Number(shower.time.slice(0, 2)) * 60 + Number(shower.time.slice(3));
    for (let n = 1; n < 1440; n++) {
      const t = (minutes + n) % 1440,
        time =
          String(Math.floor(t / 60)).padStart(2, "0") +
          ":" +
          String(t % 60).padStart(2, "0");
      if (!db.rules.some((r) => r.time === time || r.weekend === time)) {
        db.rules.push({
          ...shower,
          id: "post-shower",
          title: "Post-shower moisturizing",
          time,
          weekend: "",
          products: [],
          instructions: postShowerText,
        });
        break;
      }
    }
  }
  db.revision = REVISION;
  return schema.parse(db);
}
function productSchemaDefault(id: string, name: string, category: string) {
  return product.parse({
    id,
    name,
    category,
    brand: "",
    status: "Conditional",
    stock: 0,
    size: "",
    price: 0,
    purchased: "",
    expiry: "",
    url: "",
    frequency: "",
    instructions: "",
    safety: "",
  });
}
function acidDue(d: string, p: Profile) {
  if (!p.acid || d < p.acid) return false;
  let next = p.acid;
  while (next <= d) {
    if (p.retinol.includes(dow(next))) next = shift(next, 1);
    if (next === d) return true;
    next = shift(next, p.acidInterval);
  }
  return false;
}
export function planned(db: DB, d: string): Rule[] {
  const p = db.profile,
    w = dow(d);
  return db.rules
    .filter(
      (r) =>
        (!r.monthDay || Number(d.slice(-2)) === r.monthDay) &&
        r.days.includes(w) &&
        supplementEnabled(db, r.id, d),
    )
    .map((base) => {
      const r = {
        ...base,
        time: ([0, 6].includes(w) && base.weekend) || base.time,
      };
      if (r.id === "post-shower") {
        const m = db.products.find((x) => x.id === db.bodyMoisturizer);
        r.products = m ? [m.id] : [];
        if (!m)
          r.instructions +=
            " No body moisturizer is selected yet. Choose one in Routines, Care guide.";
        else if (["Need to purchase", "Ordered"].includes(m.status))
          r.instructions +=
            " " +
            m.name +
            " is not in hand yet (" +
            m.status.toLowerCase() +
            ").";
      }
      const sup = db.supplements.find((s) => taskId(s.id) === r.id);
      if (sup)
        r.instructions = [
          r.instructions,
          sup.dose + " " + sup.units,
          sup.purpose,
        ]
          .filter(Boolean)
          .join(" · ");
      if (r.id === "gym") r.title = p.plan[w].split(" — ").pop() || "Training";
      if (r.id === "hair" && p.wash.includes(w))
        Object.assign(r, {
          title: "Hair wash & styling",
          instructions: hairWash,
          products: ["shampoo", "conditioner", "heat", "cream"],
        });
      if (r.id === "pm") {
        if (p.retinol.includes(w))
          Object.assign(r, {
            title: "Retinol night",
            instructions:
              "Cleanse and let skin dry. Use a pea-sized amount of 0.3% retinol, avoiding eyelids, nose creases and lip corners. Moisturize and apply jelly to lips. Avoid retinoids during pregnancy.",
            products: ["cleanser", "retinol", "moist", "jelly"],
          });
        else if (acidDue(d, p)) {
          Object.assign(r, {
            title: "Salicylic acid night",
            instructions:
              "For persistent clogged pores only. Cleanse, use the salicylic acid as directed, then moisturize and apply jelly to lips.",
            products: ["cleanser", "acid", "moist", "jelly"],
          });
        }
      }
      return r;
    });
}
export function schedule(db: DB, d: string) {
  const past = d < dateAt(db.profile.zone);
  return ((past && db.history[d]) || planned(db, d))
    .map((r) => ({
      ...r,
      time: db.tasks[d + "/" + r.id]?.time || r.time,
      ...{
        status: db.tasks[d + "/" + r.id]?.status || "Pending",
        note: db.tasks[d + "/" + r.id]?.note || "",
      },
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
}
export function totals(db: DB, d: string) {
  return db.meals
    .filter((m) => m.date === d)
    .reduce(
      (v, m) => ({
        protein: v.protein + (m.protein * m.grams) / 100,
        carbs: v.carbs + (m.carbs * m.grams) / 100,
        fat: v.fat + (m.fat * m.grams) / 100,
      }),
      { protein: 0, carbs: 0, fat: 0 },
    );
}
type Legacy = Record<string, any>;
export function migrate(raw: Legacy): DB {
  if (raw.version === 2) return upgrade(schema.parse(raw));
  if (
    !Object.keys(raw).some((k) =>
      /^(daily_|recovery_|workout_|nutrition_|measurements$|photoChecks$|products$|review_|amSkin_|pmSkin_|hair|skin|supp|dayNotes_|foodNotes_|dermDate|nightWeight_|gymWeight_|morningSleep_)/.test(
        k,
      ),
    ) &&
    Object.keys(raw).length
  )
    throw Error("Unrecognized ASCEND backup.");
  const db = initial();
  db.legacy = raw;
  // V1 sunscreen was a single unambiguous inventory slot. Other generic
  // purchases can refer to several products and stay in the original archive.
  const priorSpf = raw.products?.[1];
  const sunscreen = db.products.find((p) => p.id === "spf")!;
  if (priorSpf?.status === "received") {
    sunscreen.status = "Delivered";
    sunscreen.stock = 1;
  }
  if (priorSpf?.status === "ordered") sunscreen.status = "Ordered";
  if (typeof priorSpf?.notes === "string" && priorSpf.notes.trim())
    sunscreen.instructions += " Previous product note: " + priorSpf.notes;

  const n = (v: unknown) => Math.max(0, Number(v) || 0);
  for (const [key, v] of Object.entries(raw)) {
    if (/^review_\d{4}-\d{2}$/.test(key) && v && typeof v === "object")
      db.reviews[key.slice(7)] = {
        wins: String(v.wins || ""),
        adjust: String(v.adjust || ""),
        focus: String(v.focus || ""),
      };
    const d = key.slice(-10);
    if (!date.safeParse(d).success) continue;
    if (key.startsWith("daily_"))
      Object.entries(v || {}).forEach(([i, done]) => {
        const rid = [
          "wake",
          "am",
          "breakfast",
          "move",
          "lunch",
          "snack",
          "gym",
          "dinner",
          "pm",
          "projects",
          "wind",
        ][+i];
        if (rid && done === true)
          db.tasks[d + "/" + rid] = {
            ...db.tasks[d + "/" + rid],
            status: "Completed",
            note: "Imported from ASCEND.",
          };
      });
    if (key.startsWith("amSkin_") || key.startsWith("pmSkin_")) {
      const am = key.startsWith("amSkin_"),
        rid = am ? "am" : "pm",
        ids = am
          ? ["cleanser", "moist", "spf", "lip"]
          : ["cleanser", "moist", "jelly"],
        old = db.tasks[d + "/" + rid];
      db.tasks[d + "/" + rid] = {
        status: old?.status || "Pending",
        note: old?.note || "Imported skincare steps.",
        steps: ids.filter((_, i) => v?.[i] === true),
      };
    }
    if (key.startsWith("nutrition_")) {
      if (n(v.protein))
        db.meals.push({
          date: d,
          name: "Imported protein total",
          grams: 100,
          protein: n(v.protein),
          carbs: 0,
          fat: 0,
        });
      db.water[d] = n(v.water);
    }
    if (key.startsWith("recovery_") && n(v.hours) <= 24 && n(v.hours) > 0)
      db.sleep[d] = {
        hours: n(v.hours),
        bed: time.safeParse(v.bed).success ? v.bed : "02:00",
        wake: time.safeParse(v.wake).success ? v.wake : "09:45",
        quality: String(v.energy || "Unrated"),
      };
    if (key.startsWith("workout_"))
      for (const e of v.exercises || [])
        for (const s of e.sets || [])
          if (n(s.reps) > 0)
            db.workouts.push({
              date: d,
              name: String(e.name),
              sets: 1,
              reps: n(s.reps),
              weight: n(s.weight),
              rpe: Math.min(10, n(s.rpe)),
              note: "Imported workout",
            });
    if (key.startsWith("dayNotes_"))
      db.notes[d] = [v.mood, v.notes].filter(Boolean).join(" · ");
  }
  for (const m of raw.measurements || [])
    if (date.safeParse(m.date).success)
      db.checks.push({
        date: m.date,
        weight: n(m.weight),
        waist: n(m.waist),
        skin: 0,
        scalp: "",
        shedding: "",
        styling: 0,
        haircut: "",
        note: String(m.notes || ""),
        photo: "",
        kind: "Physique",
      });
  return schema.parse(db);
}
const store = createStore("ascend-personal-os", "data");
const isRef = (p: unknown): p is string =>
  typeof p === "string" && p.startsWith("photo/");
const inline = (db: DB) => db.checks.some((c) => c.photo.startsWith("data:"));
const refsIn = (data: any): string[] =>
  Array.isArray(data?.checks)
    ? data.checks.map((c: any) => c?.photo).filter(isRef)
    : [];
/** Stores the state, with each photo in its own record, inside the caller's transaction. */
function putState(objectStore: IDBObjectStore, state: DB) {
  for (const c of state.checks)
    if (c.photo.startsWith("data:")) {
      const key = "photo/" + id();
      objectStore.put(c.photo, key);
      c.photo = key;
    }
  objectStore.put(state, "state");
}
/** Deletes photos that neither the state nor any safety copy uses. */
async function sweepPhotos(objectStore: IDBObjectStore, state: DB) {
  const used = new Set(refsIn(state));
  for (const key of Object.keys(snapshotLabels))
    for (const ref of refsIn(await promisifyRequest(objectStore.get(key))))
      used.add(ref);
  const keys = await promisifyRequest(
    objectStore.getAllKeys(IDBKeyRange.bound("photo/", "photo/\uffff")),
  );
  for (const key of keys) if (!used.has(String(key))) objectStore.delete(key);
}
export const loadPhoto = async (value: string) =>
  isRef(value) ? await get<string>(value, store) : value;
/** A self-contained copy for export, in the same format as earlier backups. */
export async function withPhotos<T>(
  data: T,
): Promise<{ data: T; missing: number }> {
  const refs = refsIn(data);
  if (!refs.length) return { data, missing: 0 };
  const found = new Map(
    (await getMany<string>(refs, store)).map((p, i) => [refs[i], p]),
  );
  let missing = 0;
  const checks = (data as any).checks.map((c: any) => {
    if (!isRef(c?.photo)) return c;
    const photo = found.get(c.photo);
    if (!photo) missing++;
    return { ...c, photo: photo || "" };
  });
  return { data: { ...data, checks }, missing };
}
export async function read() {
  const existing = await get("state", store);
  if (existing?.revision === REVISION) {
    const state = schema.parse(existing);
    if (!inline(state)) return state;
    // Photos saved by earlier versions move out once. If that fails, for example when storage is
    // full, nothing has changed and the photos still open from where they were.
    try {
      return await change(() => {});
    } catch {
      return state;
    }
  }
  // Snapshots are written before any migration touches stored data, and never overwritten.
  if (existing?.revision === 1)
    await update("pre-2.1-final", (previous) => previous ?? existing, store);
  const original =
    existing ?? JSON.parse(localStorage.getItem("transformOS") || "null");
  if (original && !existing?.revision)
    await update("pre-2.1", (previous) => previous ?? original, store);
  return store("readwrite", async (objectStore) => {
    const saved = await promisifyRequest<any>(objectStore.get("state"));
    if (saved?.revision === REVISION) return schema.parse(saved);
    const legacy = saved ? null : localStorage.getItem("transformOS");
    const raw = saved ?? (legacy ? JSON.parse(legacy) : null);
    const next = raw ? migrate(raw) : initial();
    putState(objectStore, next);
    await promisifyRequest(objectStore.transaction);
    return next;
  });
}
export async function change(
  fn: (s: DB) => void,
  { restoring = false }: { restoring?: boolean } = {},
) {
  // One transaction: the state, its photos and the pre-restore copy are saved together or not at all.
  return store("readwrite", async (objectStore) => {
    try {
      const old = await promisifyRequest<DB | undefined>(
        objectStore.get("state"),
      );
      if (!old) throw Error("Storage unavailable");
      const before = refsIn(old);
      // The workspace being replaced is kept on this device so a mistaken restore can be undone.
      if (restoring) objectStore.put(old, "pre-restore");
      // Fields added after this workspace was last written.
      old.planLog ??= [];
      fn(old);
      const today = dateAt(old.profile.zone);
      old.history[today] = planned(old, today);
      const result = schema.parse(old);
      putState(objectStore, result);
      const after = new Set(refsIn(result));
      if (restoring || before.some((ref) => !after.has(ref)))
        await sweepPhotos(objectStore, result);
      await promisifyRequest(objectStore.transaction);
      return result;
    } catch (err) {
      try {
        objectStore.transaction.abort();
      } catch {
        // Already finished or aborted.
      }
      throw err;
    }
  });
}

// Unvalidated copy, so records stay exportable even when they cannot be opened.
export const rawState = async () =>
  (await get("state", store)) ?? localStorage.getItem("transformOS");
export const markExported = () =>
  set("last-export", new Date().toISOString(), store);
export const lastExport = () => get<string>("last-export", store);

// Stays out of the state, so it is never part of a backup or sent as tracker data.
export const coachCode = () => get<string>("coach-code", store);
export const saveCoachCode = (code: string) => set("coach-code", code, store);

export const snapshotLabels = {
  "pre-2.1": "Original data before ASCEND 2.1",
  "pre-2.1-final": "Data before the 2.1 final update",
  "pre-restore": "Workspace before the last restore",
} as const;
export async function snapshots() {
  const out: {
    key: keyof typeof snapshotLabels;
    label: string;
    data: unknown;
  }[] = [];
  for (const key of Object.keys(
    snapshotLabels,
  ) as (keyof typeof snapshotLabels)[]) {
    const data = await get(key, store);
    if (data) out.push({ key, label: snapshotLabels[key], data });
  }
  return out;
}
