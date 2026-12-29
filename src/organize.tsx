import { Select } from "./Select";
import { Supplements } from "./Supplements";
import {
  lastExport,
  markExported,
  supplementEnabled,
  snapshots,
  withPhotos,
} from "./model";
import { native, enableAlerts, shareBackup } from "./device";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { allDays, barber, categories, states, week } from "./catalog";
import {
  dateAt,
  dow,
  fmt,
  id,
  migrate,
  planned,
  schedule,
  shift,
  type Product,
  type Rule,
} from "./model";
import {
  choice,
  dateTitle,
  days,
  f,
  LinkBtn,
  numeric,
  PageTitle,
  Section,
  shortTime,
  TaskList,
  Tile,
  useApp,
} from "./ui";
const dayNames = (ds: number[]) =>
  ds.map((n) => week[n].slice(0, 3)).join(", ");
function parseDays(input: string) {
  if (!input.trim()) return [];
  const ns = input
    .split(",")
    .map((w) =>
      week.findIndex(
        (d) =>
          d.slice(0, 3).toLowerCase() === w.trim().slice(0, 3).toLowerCase(),
      ),
    );
  if (ns.includes(-1) || new Set(ns).size !== ns.length)
    throw Error("Enter distinct days such as Mon, Wed, Fri.");
  return ns;
}
export function verifyReminderTime(
  db: ReturnType<typeof useApp>["db"],
  id: string,
) {
  const enabled = db.rules.filter((r) => supplementEnabled(db, r.id));
  const rule = enabled.find((r) => r.id === id);
  if (!rule) return;
  const at = (r: Rule, w: number) =>
    ([0, 6].includes(w) && r.weekend) || r.time;
  for (const other of enabled) {
    if (
      other.id === id ||
      (rule.monthDay && other.monthDay && rule.monthDay !== other.monthDay)
    )
      continue;
    const weekday = rule.days.find(
      (w) => other.days.includes(w) && at(rule, w) === at(other, w),
    );
    if (weekday !== undefined)
      throw Error(
        other.title +
          " already has a reminder at " +
          shortTime(at(rule, weekday)) +
          " on " +
          week[weekday] +
          ". Choose another time.",
      );
  }
  const today = dateAt(db.profile.zone);
  const dates = new Set(
    Object.keys(db.tasks)
      .map((k) => k.slice(0, 10))
      .filter((d) => d >= today),
  );
  for (const d of dates) {
    const items = schedule(db, d),
      task = items.find((t) => t.id === id && t.status === "Pending");
    if (
      task &&
      items.some(
        (t) => t.id !== id && t.status === "Pending" && t.time === task.time,
      )
    )
      throw Error(
        "A rescheduled reminder already uses " +
          shortTime(task.time) +
          " on " +
          d +
          ".",
      );
  }
}
export function Routines() {
  const { db, open, save } = useApp(),
    [tab, setTab] = useState("Schedule"),
    p = db.profile;
  function edit(r?: Rule) {
    open({
      title: r ? "Edit " + r.title : "New routine",
      fields: [
        f("title", "Activity", r?.title || "", "text", { required: true }),
        choice(
          "cat",
          "Category",
          r?.category || "Focus",
          r?.category === "Supplements"
            ? ["Supplements"]
            : categories.filter((c) => c !== "Supplements"),
        ),
        f("time", "Time", r?.time || "09:00", "time", { required: true }),
        f("weekend", "Weekend time override", r?.weekend || "", "time"),
        days("days", "Repeat on days", r?.days || allDays),
        numeric(
          "monthDay",
          "Day of month (1–31, 0 for weekly)",
          r?.monthDay || 0,
          0,
          31,
        ),
        f("instructions", "Instructions", r?.instructions || "", "textarea"),
        {
          key: "products",
          label: "Products used",
          value: r?.products.join(", ") || "",
          picks: db.products.map((x) => ({ value: x.id, label: x.name })),
        },
      ],
      submit: async (v) => {
        const rule = {
          id: r?.id || id(),
          title: v.title.trim(),
          category: v.cat as Rule["category"],
          time: v.time,
          weekend: v.weekend,
          monthDay: +v.monthDay,
          days: parseDays(v.days),
          instructions: v.instructions,
          products: v.products
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
        };
        await save((s) => {
          if (rule.products.some((id) => !s.products.some((p) => p.id === id)))
            throw Error("Remove products that no longer exist.");
          s.rules = s.rules.filter((x) => x.id !== rule.id).concat(rule);
          verifyReminderTime(s, rule.id);
        });
      },
    });
  }
  function care() {
    open({
      title: "Care schedule",
      body: (
        <p>
          Increase retinol only after several weeks of comfortable use. Choose
          up to three non-consecutive nights. Enable salicylic acid only for
          persistent congestion.
        </p>
      ),
      fields: [
        days("retinol", "Retinol nights", p.retinol),
        days("wash", "Hair wash days", p.wash),
        f("start", "Optional salicylic acid start date", p.acid, "date"),
        numeric(
          "interval",
          "Days between acid treatments",
          p.acidInterval,
          10,
          14,
        ),
      ],
      submit: (v) =>
        save((s) => {
          const ds = parseDays(v.retinol);
          if (ds.length > 3 || ds.some((d) => ds.includes((d + 1) % 7)))
            throw Error(
              "Retinol nights must be non-consecutive, up to three per week.",
            );
          Object.assign(s.profile, {
            retinol: ds,
            wash: parseDays(v.wash),
            acid: v.start,
            acidInterval: +v.interval,
          });
          s.history[dateAt(p.zone)] = planned(s, dateAt(p.zone));
        }),
    });
  }
  function supplement() {
    open({
      title: "Review creatine regimen",
      body: (
        <p>
          Supplements can cause side effects and interact with medicines. Review
          kidney disease and relevant medications with a clinician before
          starting creatine. Typical maintenance is 3 g daily. No loading phase
          is required.
        </p>
      ),
      fields: [
        f(
          "conditions",
          "Medical conditions, including kidney disease",
          p.conditions,
        ),
        f("meds", "Current medications", p.meds),
        choice(
          "ack",
          "Conditions and medicines reviewed",
          p.reviewed ? "Yes" : "No",
          ["No", "Yes"],
        ),
        choice("state", "Regimen status", p.supp, [
          "Not started",
          "Not approved",
          "Approved",
        ]),
      ],
      submit: (v) =>
        save((s) => {
          if (
            v.state === "Approved" &&
            (v.ack !== "Yes" || !v.conditions.trim() || !v.meds.trim())
          )
            throw Error(
              "Record conditions and medications (or “none”) and confirm review first.",
            );
          Object.assign(s.profile, {
            supp: v.state,
            conditions: v.conditions,
            meds: v.meds,
            reviewed: v.ack === "Yes",
          });
          s.supplements.find((x) => x.id === "creatine")!.review =
            v.state === "Approved"
              ? "Approved"
              : v.state === "Not approved"
                ? "Not approved"
                : "Pending";
          verifyReminderTime(s, "supp");
        }),
    });
  }
  return (
    <>
      <PageTitle
        title="Routines"
        sub="Daily practice"
        action={
          <button className="primary" onClick={() => edit()}>
            <Plus size={16} />
            New routine
          </button>
        }
      />
      <div className="tabs">
        {["Schedule", "Care guide", "Supplements"].map((x) => (
          <button
            className={x === tab ? "active" : ""}
            key={x}
            onClick={() => setTab(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === "Schedule" ? (
        <Section title="Recurring activities">
          {db.rules.map((r) => (
            <button className="list-row" key={r.id} onClick={() => edit(r)}>
              <Tile category={r.category} />
              <span>
                <strong>{r.title}</strong>
                <small>
                  {r.days.length === 7
                    ? "Every day"
                    : dayNames(r.days) || "Paused"}
                  {r.weekend &&
                    r.weekend !== r.time &&
                    r.days.some((d) => [0, 6].includes(d)) && (
                      <>
                        {" · "}
                        <span className="whole">
                          Weekends {shortTime(r.weekend)}
                        </span>
                      </>
                    )}
                  {r.monthDay ? " · Monthly on day " + r.monthDay : ""}
                  {r.id === "supp" ? " · " + p.supp : ""}
                </small>
              </span>
              <time>{shortTime(r.time)}</time>
              <Edit3 size={15} />
            </button>
          ))}
        </Section>
      ) : tab === "Care guide" ? (
        <>
          <Section
            title="Skin & hair schedule"
            action={<LinkBtn onClick={care}>Edit schedule</LinkBtn>}
          >
            <p>
              Retinol · {dayNames(p.retinol) || "Paused"}
              <br />
              Hair wash · {dayNames(p.wash) || "Paused"}
              <br />
              Salicylic acid ·{" "}
              {p.acid
                ? "Every " + p.acidInterval + " days from " + p.acid
                : "Inactive"}
            </p>
            <p>
              Patch-test one new product at a time. Stop if significant
              irritation occurs. Avoid harsh scrubs, lemon, baking soda and
              toothpaste. Avoid retinoids during pregnancy. Persistent
              irritation, inflamed flakes, significant shedding or progressive
              recession warrant dermatology assessment.
            </p>
            <a
              href="https://www.aad.org/public/everyday-care/skin-care-secrets/anti-aging/retinoid-retinol"
              target="_blank"
              rel="noreferrer"
            >
              AAD retinoid guidance ↗
            </a>
          </Section>
          <Section title="Post-shower routine">
            <p>
              Shower with body wash, pat skin dry, then apply body moisturizer
              while skin is slightly damp.
            </p>
            <label>
              Selected body moisturizer
              <Select
                label="Selected body moisturizer"
                value={db.bodyMoisturizer}
                onChange={(id) => {
                  save((s) => {
                    s.bodyMoisturizer = id;
                  }).catch((err) =>
                    open({ title: "Could not save", body: String(err) }),
                  );
                }}
                options={[
                  { value: "", label: "No moisturizer selected" },
                  ...db.products
                    .filter((p) => p.category === "Body moisturizer")
                    .map((p) => ({
                      value: p.id,
                      label: p.name + " · " + p.status,
                    })),
                ]}
              />
            </label>
            <small>
              Add your specific moisturizer in Products using the Body
              moisturizer category.
            </small>
          </Section>
          <Section title="Barber instruction card">
            <blockquote>{barber}</blockquote>
            <p>
              Ask for controlled sides and minimal thinning shears. Keep monthly
              hairline photos in consistent lighting.
            </p>
            <a
              href="https://www.google.com/search?tbm=isch&q=medium+length+middle+part+curtain+wolf+cut"
              target="_blank"
              rel="noreferrer"
            >
              View haircut references ↗
            </a>
          </Section>
        </>
      ) : (
        <>
          <Supplements verify={verifyReminderTime} />
          <Section
            title="Supplement review"
            action={<LinkBtn onClick={supplement}>Review regimen</LinkBtn>}
          >
            <h3>Creatine monohydrate</h3>
            <p>{p.supp} · Only approved regimens appear in your schedule.</p>
            <h3>Food first</h3>
            <p>
              Use whey for a documented protein gap. Review B12 intake and
              consider testing or clinician guidance. Base vitamin D3 on testing
              or clinical guidance. For magnesium, check the elemental magnesium
              amount and whether diet or clinical circumstances justify it.
              Algae-derived omega-3 is a vegetarian option if needed.
            </p>
            <p>
              Avoid routine ashwagandha, iron, biotin, high-dose vitamin D and
              multivitamin stacks without an appropriate indication.
            </p>
            <a
              href="https://ods.od.nih.gov/factsheets/ExerciseAndAthleticPerformance-Consumer/"
              target="_blank"
              rel="noreferrer"
            >
              NIH supplement guide ↗
            </a>
          </Section>
        </>
      )}
    </>
  );
}
export function CalendarPage() {
  const { db, day, today, choose } = useApp(),
    [mode, setMode] = useState("Week"),
    first = day.slice(0, 8) + "01",
    start =
      mode === "Week"
        ? shift(day, -((dow(day) + 6) % 7))
        : shift(first, -((dow(first) + 6) % 7));
  function move(n: number) {
    if (mode === "Week") choose(shift(day, n * 7));
    else {
      const d = new Date(first + "T12:00Z");
      d.setUTCMonth(d.getUTCMonth() + n);
      choose(d.toISOString().slice(0, 10));
    }
  }
  return (
    <>
      <PageTitle title="Calendar" sub="Your schedule" />
      <Section
        title={fmt(day, { month: "long", year: "numeric" })}
        action={
          <div className="actions">
            <button
              aria-label="Previous period"
              className="icon-btn"
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="Next period"
              className="icon-btn"
              onClick={() => move(1)}
            >
              <ChevronRight />
            </button>
          </div>
        }
      >
        <div className="tabs">
          {["Week", "Month"].map((x) => (
            <button
              className={x === mode ? "active" : ""}
              key={x}
              onClick={() => setMode(x)}
            >
              {x}
            </button>
          ))}
          <button onClick={() => choose(today)}>Today</button>
        </div>
        <div className="calendar">
          {["M", "T", "W", "T", "F", "S", "S"].map((c, i) => (
            <small key={i}>{c}</small>
          ))}
          {Array.from({ length: mode === "Week" ? 7 : 42 }, (_, i) => {
            const d = shift(start, i);
            return (
              <button
                key={d}
                aria-label={dateTitle(d)}
                className={
                  (d === day ? "chosen " : "") +
                  (d === today ? "current " : "") +
                  (d.slice(0, 7) !== day.slice(0, 7) ? "dim" : "")
                }
                onClick={() => choose(d)}
              >
                {+d.slice(-2)}
              </button>
            );
          })}
        </div>
      </Section>
      <Section title={dateTitle(day)}>
        <TaskList items={schedule(db, day)} />
      </Section>
    </>
  );
}
export function Products() {
  const { db, open, save } = useApp(),
    [tab, setTab] = useState("Inventory"),
    [query, q] = useState("");
  function edit(p?: Product) {
    open({
      title: p ? "Edit product" : "Add product",
      fields: [
        f("name", "Product name", p?.name, "text", { required: true }),
        f("brand", "Brand", p?.brand),
        choice("category", "Category", p?.category || "Body care", [
          ...categories,
          "Body moisturizer",
        ]),
        choice("status", "Purchase status", p?.status || "Already owned", [
          ...states,
        ]),
        f("size", "Size", p?.size),
        numeric("stock", "Units in stock", p?.stock || 0),
        numeric("price", "Price (₹)", p?.price || 0),
        f("purchased", "Date purchased", p?.purchased, "date"),
        f("expiry", "Expiration", p?.expiry, "date"),
        f("url", "Purchase URL", p?.url, "url"),
        f("merchant", "Merchant", p?.merchant),
        choice("confirm", "I checked this purchase URL and variant", "No", [
          "No",
          "Yes",
        ]),
        f("frequency", "Frequency", p?.frequency),
        f("instructions", "Instructions", p?.instructions, "textarea"),
        f("safety", "Safety notes", p?.safety, "textarea"),
      ],
      submit: (v) =>
        save((s) => {
          if (
            s.products.some(
              (x) =>
                x.id !== p?.id &&
                x.name.trim().toLowerCase() === v.name.trim().toLowerCase() &&
                x.brand.trim().toLowerCase() === v.brand.trim().toLowerCase(),
            )
          )
            throw Error("That product already exists.");
          const unchanged = !!p && v.url === p.url && v.merchant === p.merchant;
          const item = {
            ...v,
            verified:
              v.confirm === "Yes" && v.url
                ? dateAt(s.profile.zone)
                : unchanged
                  ? p.verified
                  : "",
            verifiedBy:
              v.confirm === "Yes" && v.url
                ? "user"
                : unchanged
                  ? p.verifiedBy
                  : "",
            verification:
              unchanged && v.confirm !== "Yes" ? p.verification : "",
            offerSize: unchanged ? p.offerSize : "",
            offerPrice: unchanged ? p.offerPrice : null,
            id: p?.id || id(),
            stock: +v.stock,
            price: +v.price,
          } as Product;
          s.products = s.products.filter((x) => x.id !== item.id).concat(item);
        }),
    });
  }
  const items = db.products.filter(
    (p) =>
      (tab === "Inventory"
        ? p.status !== "Conditional" && p.status !== "Need to purchase"
        : tab === "Shopping list"
          ? ["Need to purchase", "Ordered"].includes(p.status)
          : p.status === "Conditional") &&
      (p.name + " " + p.brand).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageTitle
        title="Products"
        sub="Personal inventory"
        action={
          <button className="primary" onClick={() => edit()}>
            <Plus size={16} />
            Add product
          </button>
        }
      />
      <div className="tabs">
        {["Inventory", "Shopping list", "Conditional"].map((x) => (
          <button
            key={x}
            className={x === tab ? "active" : ""}
            onClick={() => setTab(x)}
          >
            {x}
          </button>
        ))}
      </div>
      <Section
        title={tab}
        action={<span className="count">{items.length}</span>}
      >
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            aria-label="Search products"
            placeholder="Search products"
            onChange={(e) => q(e.target.value)}
          />
        </label>
        {items.map((p) => (
          <div className="product" key={p.id}>
            <button className="list-row" onClick={() => edit(p)}>
              <Tile category={p.category} />
              <span>
                <strong>{p.name}</strong>
                <small>
                  {[p.brand, p.status, p.size].filter(Boolean).join(" · ")}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
            {p.url && (
              <small className="product-line">
                {p.verified ? "Link checked " + p.verified : "Unverified URL"}
                {p.offerPrice ? " · Listed ₹" + p.offerPrice : ""} {p.offerSize}
              </small>
            )}
            {p.url && (
              <a href={p.url} target="_blank" rel="noreferrer">
                {p.merchant || "Purchase link"} ↗
              </a>
            )}
          </div>
        ))}
        {!items.length && <p>No matching products.</p>}
      </Section>
    </>
  );
}
export function Settings() {
  const { db, save, open, toast } = useApp(),
    file = useRef<HTMLInputElement>(null),
    [saved, setSaved] = useState<Awaited<ReturnType<typeof snapshots>>>([]),
    [exported, setExported] = useState(""),
    [kept, setKept] = useState<boolean | null>(null),
    p = db.profile;
  useEffect(() => {
    lastExport()
      .then((x) => setExported(x || ""))
      .catch(() => {});
    navigator.storage
      ?.persisted?.()
      .then(setKept)
      .catch(() => {});
    snapshots()
      .then(setSaved)
      .catch(() => {});
  }, [db]);
  function profile() {
    open({
      title: "Edit profile",
      fields: [
        ...(
          [
            "name",
            "country",
            "diet",
            "training",
            "goal",
            "secondary",
            "budget",
            "skin",
            "hair",
            "zone",
          ] as const
        ).map((k, i) =>
          f(
            k,
            [
              "Name",
              "Country",
              "Diet",
              "Fitness activities",
              "Primary goal",
              "Secondary goal",
              "Monthly product budget",
              "Skin profile",
              "Hair profile",
              "Time zone (IANA)",
            ][i],
            p[k],
            "text",
            { required: true },
          ),
        ),
        numeric("height", "Height (cm)", p.height, 1, 300),
        numeric("weight", "Weight (kg)", p.weight, 1, 600),
        numeric("protein", "Minimum protein (g)", p.protein, 1),
        numeric("upper", "Upper protein goal (g)", p.upper, 1),
        numeric("water", "Water target (L)", p.water, 0.1, 20),
        numeric("kcal", "Calorie target (0 disables)", p.kcal),
        numeric("sleepGoal", "Sleep target (hours)", p.sleepGoal, 1, 24),
      ],
      submit: (v) =>
        save((s) => {
          try {
            new Intl.DateTimeFormat("en", { timeZone: v.zone });
          } catch {
            throw Error("Enter a valid time zone, such as Asia/Kolkata.");
          }
          if (+v.upper < +v.protein)
            throw Error("Upper protein goal must be at least the minimum.");
          Object.assign(s.profile, v);
          for (const k of [
            "height",
            "weight",
            "protein",
            "upper",
            "water",
            "kcal",
            "sleepGoal",
          ] as const)
            s.profile[k] = +v[k];
        }),
    });
  }
  async function backup() {
    try {
      const { data, missing } = await withPhotos(db);
      await shareBackup(db, data);
      await markExported();
      setExported(new Date().toISOString());
      if (missing)
        toast(
          missing +
            (missing === 1 ? " photo" : " photos") +
            " could not be read and is not in this backup.",
        );
    } catch {
      toast("Backup export was cancelled or unavailable.");
    }
  }
  async function restore(selected?: File) {
    if (!selected) return;
    try {
      confirmRestore(JSON.parse(await selected.text()));
    } catch {
      toast("Invalid backup. Your current workspace is unchanged.");
    } finally {
      if (file.current) file.current.value = "";
    }
  }
  function confirmRestore(raw: any) {
    if (
      !raw ||
      Array.isArray(raw) ||
      typeof raw !== "object" ||
      !Object.keys(raw).length
    )
      throw Error("Select an ASCEND backup file.");
    const data = migrate(raw);
    open({
      title: "Restore backup?",
      body: (
        <p>
          This replaces the current workspace with the selected backup,
          including {data.meals.length} food entries and {data.workouts.length}{" "}
          training records. The workspace it replaces is kept on this device,
          once, so you can switch back from Settings.
        </p>
      ),
      action: "Restore backup",
      submit: async () => {
        await save((s) => void Object.assign(s, data), { restoring: true });
        toast("Backup restored.");
      },
    });
  }
  return (
    <>
      <PageTitle title="Settings" sub="Your workspace" />
      <Section
        title="Personal profile"
        action={<LinkBtn onClick={profile}>Edit profile</LinkBtn>}
      >
        <h3>{p.name}</h3>
        <p>
          {p.country} · {p.height} cm · {p.weight} kg
          <br />
          {p.diet}
          <br />
          {p.goal}
          <br />
          {p.zone}
        </p>
      </Section>
      <Section title="Reminders">
        <p>
          {native
            ? "iOS schedules the next 60 pending reminders, refreshed when you open ASCEND or edit your plan."
            : "Show due activities while ASCEND is open. System alerts depend on permission and iOS Home Screen support."}
        </p>
        <button
          className="secondary"
          onClick={async () => {
            try {
              if (!p.reminders) await enableAlerts();
              await save((s) => {
                s.profile.reminders = !p.reminders;
              });
              toast(
                p.reminders
                  ? "Reminders disabled."
                  : native
                    ? "iOS reminders enabled."
                    : "In-app reminders enabled.",
              );
            } catch {
              toast("Notification permission unavailable.");
            }
          }}
        >
          {p.reminders ? "Disable reminders" : "Enable reminders"}
        </button>
      </Section>
      <Section title="Local data & backup">
        <p>
          Your tracker and photos stay on this device. JSON exports include
          private photos and notes. Keep backups somewhere private.
        </p>
        <p>
          Last export ·{" "}
          {exported ? dateTitle(dateAt(p.zone, new Date(exported))) : "never"}
          {kept !== null && (
            <>
              <br />
              Storage protection ·{" "}
              {kept
                ? "granted by this browser"
                : "not granted, so the browser may clear unused data. Install to the Home Screen and export regularly."}
            </>
          )}
        </p>
        <div className="actions">
          <button className="secondary" onClick={backup}>
            <Download size={16} />
            Export JSON
          </button>
          <button className="secondary" onClick={() => file.current?.click()}>
            <Upload size={16} />
            Restore JSON
          </button>
        </div>
        <input
          hidden
          ref={file}
          type="file"
          accept=".json,application/json"
          onChange={(e) => restore(e.target.files?.[0])}
        />
        {saved.length > 0 && (
          <>
            <p>
              Safety copies kept on this device before upgrades and restores:
            </p>
            <div className="actions">
              {saved.map((x) => (
                <button
                  key={x.key}
                  className="secondary"
                  onClick={async () => {
                    try {
                      await shareBackup(db, (await withPhotos(x.data)).data);
                    } catch {
                      toast("Could not export this safety copy.");
                    }
                  }}
                >
                  <Download size={16} />
                  Export: {x.label}
                </button>
              ))}
              {saved.some((x) => x.key === "pre-restore") && (
                <button
                  className="secondary"
                  onClick={() => {
                    try {
                      confirmRestore(
                        saved.find((x) => x.key === "pre-restore")!.data,
                      );
                    } catch {
                      toast("Could not open this safety copy.");
                    }
                  }}
                >
                  Undo last restore
                </button>
              )}
            </div>
          </>
        )}
        {Object.keys(db.legacy).length > 0 && (
          <details>
            <summary>Previous ASCEND records</summary>
            <pre>{JSON.stringify(db.legacy, null, 2)}</pre>
          </details>
        )}
      </Section>
      <Section title="Install on iPhone">
        <p>
          Open this site in Safari, tap Share, then Add to Home Screen. Open
          once online to prepare offline access.
        </p>
      </Section>
    </>
  );
}
