import { native, shareJson, syncAlerts } from "./device";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Droplets,
  Dumbbell,
  House,
  Leaf,
  Lightbulb,
  Menu,
  Moon,
  Mountain,
  Package,
  Plus,
  Settings as Gear,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Utensils,
  X,
} from "lucide-react";
import {
  change,
  clockAt,
  dateAt,
  dow,
  fmt,
  planned,
  isLate,
  nightEnds,
  lastExport,
  nowIn,
  occursAt,
  rawState,
  read,
  schedule,
  shift,
  totals,
  withPhotos,
  type DB,
  type Mutate,
} from "./model";
import {
  Ctx,
  FormDialog,
  Section,
  TaskList,
  shortTime,
  useApp,
  useTaskUpdate,
  type Dialog,
  type Page,
} from "./ui";
import { Routines, CalendarPage, Products, Settings } from "./organize";
import { Fitness, Nutrition, Progress, useLogger } from "./tracking";
import { Coach } from "./coach";
import { Insights } from "./plan";
import { proposals, sleepDrafts } from "./insights";
import "./style.css";
const nav = {
  Home: House,
  Routines: ClipboardList,
  Calendar: CalendarDays,
  Fitness: Dumbbell,
  Nutrition: Utensils,
  Products: Package,
  Progress: TrendingUp,
  Insights: Lightbulb,
  "AI Coach": Sparkles,
  Settings: Gear,
};
const pageFromHash = (): Page => {
  const found = Object.keys(nav).find(
    (k) => k.toLowerCase().replace(" ", "-") === location.hash.slice(1),
  );
  return (found || "Home") as Page;
};
function Brand() {
  return (
    <div className="brand">
      <span className="mark">
        <Mountain size={26} strokeWidth={1.7} />
      </span>
      ASCEND
    </div>
  );
}
// At most three things worth a tap, each with the reason it is shown.
function Attention() {
  const { db, day, today, go, choose } = useApp(),
    logger = useLogger(),
    now = clockAt(db.profile.zone),
    prev = shift(today, -1),
    [exported, setExported] = useState<string | null>(null);
  useEffect(() => {
    lastExport()
      .then((x) => setExported(x || ""))
      .catch(() => {});
  }, []);
  const count = proposals(db, today).length,
    rows: [string, string, () => void][] = [];
  if (day !== today)
    rows.push([
      "You are viewing " +
        fmt(day, { weekday: "long", day: "numeric", month: "short" }),
      "Back to today",
      () => choose(today),
    ]);
  else if (
    db.history[prev] &&
    (isLate(now) ||
      (now < nightEnds(db) &&
        db.tasks[today + "/wake"]?.status !== "Completed"))
  )
    rows.push([
      "Still finishing " + fmt(prev, { weekday: "long" }) + "?",
      "Log to " + fmt(prev, { weekday: "long" }),
      () => choose(prev),
    ]);
  if (count)
    rows.push([
      count +
        (count === 1 ? " plan suggestion" : " plan suggestions") +
        " from your history",
      "Review",
      () => go("Insights"),
    ]);
  const nights = sleepDrafts(db, today).filter(
    (n) => !n.odd && n.date >= shift(today, -7),
  ).length;
  if (nights)
    rows.push([
      (nights === 1 ? "1 night" : nights + " nights") +
        " of sleep can be filled in from your activities",
      "Review",
      logger.nights,
    ]);
  else if (
    day === today &&
    now >= nightEnds(db) &&
    !db.sleep[today] &&
    Object.keys(db.sleep).length
  )
    rows.push(["Last night’s sleep is not logged", "Log sleep", logger.sleep]);
  const used = Object.keys(db.history).length;
  if (
    exported !== null &&
    used >= 14 &&
    (!exported || Date.now() - Date.parse(exported) > 30 * 86400000)
  )
    rows.push([
      exported
        ? "No backup for over 30 days"
        : "Your data has never been backed up",
      "Open backup",
      () => go("Settings"),
    ]);
  if (!rows.length) return null;
  return (
    <div className="attention">
      {rows.slice(0, 3).map(([text, label, fn]) => (
        <button key={text} onClick={fn}>
          <span>{text}</span>
          <b>{label}</b>
          <ChevronRight size={14} />
        </button>
      ))}
    </div>
  );
}
function Dashboard() {
  const { db, day, today, go, choose, toast } = useApp(),
    update = useTaskUpdate(),
    logger = useLogger(),
    tasks = schedule(db, day),
    done = tasks.filter((t) => t.status === "Completed").length,
    pct = Math.round((100 * done) / (tasks.length || 1)),
    ordered = [
      ...tasks.filter((t) => !isLate(t.time, t.id)),
      ...tasks.filter((t) => isLate(t.time, t.id)),
    ],
    now = nowIn(db.profile.zone);
  const next = ordered.find(
      (t) => t.status === "Pending" && occursAt(day, t.time, t.id) >= now,
    ),
    weekStart = shift(day, -((dow(day) + 6) % 7)),
    protein = totals(db, day).protein,
    water = db.water[day] || 0;
  const [filter, setFilter] = useState("All");
  const metric = (
    label: string,
    value: string,
    unit: string,
    detail: string,
    Icon: typeof Leaf,
    cls: string,
    progress: number,
    action: () => void,
  ) => (
    <button className={"metric " + cls} onClick={action}>
      <span className="metric-name">
        <Icon size={15} />
        {label}
      </span>
      <span className="metric-value">
        {value}
        <em>{unit}</em>
      </span>
      <span className="meter">
        <i style={{ width: Math.min(100, progress) + "%" }} />
      </span>
      <small>{detail}</small>
    </button>
  );
  return (
    <>
      <div className="home-heading">
        <div className="eyebrow">
          <i className="gold-line" />
          PERSONAL DASHBOARD
        </div>
        <span className="date-top">
          <CalendarDays size={15} />
          {fmt(day, {
            weekday: "short",
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
      </div>
      <div className="hero">
        <div className="hero-copy">
          <span className="hero-label">
            <Mountain size={16} /> DAILY OVERVIEW
          </span>
          <h1>
            Your daily ascent<span>.</span>
          </h1>
          <button className="hero-button" onClick={logger.quick}>
            <Plus size={15} /> Quick log
          </button>
        </div>
      </div>
      <div className="now">
        <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
          <circle cx="28" cy="28" r="24" />
          {done > 0 && (
            <circle
              cx="28"
              cy="28"
              r="24"
              className="filled"
              pathLength={tasks.length}
              strokeDasharray={done + " " + tasks.length}
            />
          )}
          <text x="28" y="32" textAnchor="middle">
            {done}/{tasks.length}
          </text>
        </svg>
        <div>
          <small>
            {next ? "Next · " + shortTime(next.time) : "Nothing else scheduled"}
          </small>
          <strong>
            {next?.title ||
              (done === tasks.length ? "All done" : "Check earlier activities")}
          </strong>
          {next && <p>{next.instructions}</p>}
        </div>
        {next && day === today && (
          <button
            className="secondary"
            aria-label={"Mark " + next.title + " done"}
            onClick={() =>
              update(next, "Completed", next.time, next.note, undefined, true)
                .then(() => toast(next.title + " done."))
                .catch((e) => toast(e.message))
            }
          >
            <Check size={16} /> Done
          </button>
        )}
      </div>
      <div className="section-heading">
        <h2>Daily snapshot</h2>
        <small>{fmt(day, { day: "numeric", month: "short" })}</small>
      </div>
      <div className="metrics">
        {metric(
          "Routine",
          String(pct),
          "% ",
          done + " of " + tasks.length + " complete",
          CheckCheck,
          "sage",
          pct,
          () => go("Routines"),
        )}
        {metric(
          "Protein",
          String(Math.round(protein)),
          "g",
          "Target " + db.profile.protein + "–" + db.profile.upper + " g",
          Leaf,
          "gold",
          (protein / db.profile.protein) * 100,
          logger.meal,
        )}
        {metric(
          "Hydration",
          String(+water.toFixed(2)),
          "L",
          "Target " + db.profile.water + " L",
          Droplets,
          "blue",
          (water / db.profile.water) * 100,
          logger.water,
        )}
        {metric(
          "Sleep",
          db.sleep[day] ? String(db.sleep[day].hours) : "—",
          "h",
          "Goal " + db.profile.sleepGoal + " hours",
          Moon,
          "lilac",
          ((db.sleep[day]?.hours || 0) / db.profile.sleepGoal) * 100,
          logger.sleep,
        )}
      </div>
      <Attention />
      <div className="home-grid">
        <Section
          title={
            day === today
              ? "Today’s timeline"
              : fmt(day, { weekday: "long" }) + "’s timeline"
          }
          action={
            <span className="count">
              {done} / {tasks.length}
            </span>
          }
        >
          <div className="filters">
            {["All", "Morning", "Afternoon", "Evening"].map((k) => (
              <button
                className={filter === k ? "active" : ""}
                key={k}
                onClick={() => setFilter(k)}
              >
                {k}
              </button>
            ))}
          </div>
          <TaskList
            items={ordered.filter(
              (t) =>
                filter === "All" ||
                (filter === "Morning"
                  ? !isLate(t.time, t.id) && t.time < "12:00"
                  : filter === "Afternoon"
                    ? t.time >= "12:00" && t.time < "18:00"
                    : t.time >= "18:00" || isLate(t.time, t.id)),
            )}
          />
        </Section>
        <aside className="right">
          <Section
            title="This week"
            action={
              <button
                aria-label="Open calendar"
                className="icon-btn"
                onClick={() => go("Calendar")}
              >
                <CalendarDays size={17} />
              </button>
            }
          >
            <small>
              {fmt(weekStart, { month: "short", day: "numeric" })} –{" "}
              {fmt(shift(weekStart, 6), { month: "short", day: "numeric" })}
            </small>
            <div className="week-strip">
              {Array.from({ length: 7 }, (_, i) => {
                const d = shift(weekStart, i);
                return (
                  <button
                    key={d}
                    className={day === d ? "selected" : ""}
                    onClick={() => {
                      choose(d);
                      go("Calendar");
                    }}
                  >
                    <small>{fmt(d, { weekday: "narrow" })}</small>
                    {+d.slice(-2)}
                  </button>
                );
              })}
            </div>
          </Section>
          <button className="coach-link" onClick={() => go("AI Coach")}>
            <Sparkles />
            <span>
              <strong>Ask ASCEND</strong>
              <small>Your personal wellness coach</small>
            </span>
            <ArrowRight size={16} />
          </button>
        </aside>
      </div>
    </>
  );
}
function Shell({ initial }: { initial: DB }) {
  const [db, setDB] = useState(initial),
    [page, setPage] = useState(pageFromHash),
    [day, choose] = useState(dateAt(initial.profile.zone)),
    [dialog, setDialog] = useState<Dialog | null>(null),
    [menu, setMenu] = useState(false),
    [msg, toast] = useState(""),
    [tick, refresh] = useState(0),
    [online, setOnline] = useState(navigator.onLine);
  const today = dateAt(db.profile.zone),
    prior = useRef(today),
    asked = useRef(false),
    sent = useRef(new Set<string>()),
    channel = useRef<BroadcastChannel | null>(null);
  const save: Mutate = useCallback(async (fn, options) => {
    setDB(await change(fn, options));
    // Ask the browser not to evict local records. Silent in Safari and Chrome, once per launch.
    if (!asked.current && !native) {
      asked.current = true;
      navigator.storage?.persist?.().catch(() => {});
    }
    channel.current?.postMessage("updated");
  }, []);
  useEffect(() => {
    const ch =
      "BroadcastChannel" in window
        ? new BroadcastChannel("ascend-state")
        : null;
    channel.current = ch;
    if (ch)
      ch.onmessage = () =>
        read()
          .then(setDB)
          .catch(() => toast("Could not refresh local storage."));
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      ch?.close();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    const route = () => {
      setPage(pageFromHash());
      setMenu(false);
      window.scrollTo(0, 0);
    };
    // The address may have changed between first render and this listener.
    setPage(pageFromHash());
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => toast(""), 4200);
    return () => clearTimeout(timer);
  }, [msg]);
  useEffect(() => {
    const timer = setInterval(() => refresh((n) => n + 1), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (prior.current !== today) {
      if (day === prior.current) choose(today);
      prior.current = today;
    }
    if (!db.history[today])
      save((s) => {
        const last = Object.keys(s.history)
          .filter((k) => k < today)
          .sort()
          .at(-1);
        for (let d = last ? shift(last, 1) : today; d <= today; d = shift(d, 1))
          s.history[d] ??= planned(s, d);
      }).catch(() => toast("Could not save today’s schedule."));
  }, [today, db.history, today === day]);
  useEffect(() => {
    if (!db.profile.reminders || native) return;
    const now = nowIn(db.profile.zone),
      t = now.slice(11);
    // After midnight, last night's activities still belong to yesterday.
    for (const r of [shift(today, -1), today].flatMap((d) =>
      schedule(db, d).filter((x) => occursAt(d, x.time, x.id) === now),
    )) {
      const k = today + "/" + r.id + "/" + t;
      if (r.status !== "Pending" || sent.current.has(k)) continue;
      sent.current.add(k);
      toast(r.title + " · " + shortTime(t));
      if (
        "Notification" in window &&
        Notification.permission === "granted" &&
        "serviceWorker" in navigator
      )
        navigator.serviceWorker
          .getRegistration()
          .then((sw) =>
            sw?.showNotification(r.title, { body: r.instructions, tag: k }),
          )
          .catch(() => {});
    }
  }, [tick, db, today]);
  useEffect(() => {
    syncAlerts(db).catch(() =>
      toast(
        "Could not schedule device reminders. Check notification permissions.",
      ),
    );
  }, [db, today]);
  const go = (p: Page) => {
    setMenu(false);
    if (p === "Home") choose(today);
    location.hash = p.toLowerCase().replace(" ", "-");
    setPage(p);
    window.scrollTo(0, 0);
  };
  const navButton = (p: Page) => {
    const Icon = nav[p];
    return (
      <button
        key={p}
        aria-current={p === page ? "page" : undefined}
        className={p === page ? "selected" : ""}
        onClick={() => go(p)}
      >
        <Icon size={19} />
        <span>{p}</span>
      </button>
    );
  };
  const menuItems = Object.keys(nav) as Page[];
  return (
    <Ctx.Provider
      value={{
        db,
        save,
        day,
        today,
        choose,
        go,
        open: setDialog,
        close: () => setDialog(null),
        toast,
      }}
    >
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Brand />
        <div className="nav-label">WORKSPACE</div>
        <nav>{menuItems.slice(0, 8).map(navButton)}</nav>
        <div className="nav-label">PERSONAL</div>
        <nav>{menuItems.slice(8).map(navButton)}</nav>
        <button className="profile" onClick={() => go("Settings")}>
          <b>{db.profile.name[0]}</b>
          <span>
            <strong>{db.profile.name}</strong>
            <small>Personal workspace</small>
          </span>
          <SlidersHorizontal size={16} />
        </button>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="desktop-crumb">
            <Mountain size={15} />
            Workspace <ChevronRight size={13} />
            <strong>{page}</strong>
          </div>
          <div className="mobile-brand">
            <Brand />
          </div>
          <div className="top-right">
            <span className="device">
              <i />
              {online ? "Local workspace" : "Offline"}
            </span>
            <button
              aria-label="Upcoming reminders"
              className="icon-btn"
              onClick={() =>
                setDialog({
                  title: "Upcoming reminders",
                  body: (
                    <>
                      <p>
                        {db.profile.reminders
                          ? "Reminders are enabled while ASCEND is running."
                          : "Enable reminders in Settings."}
                      </p>
                      {schedule(db, today)
                        .filter(
                          (t) =>
                            t.status === "Pending" &&
                            t.time >= clockAt(db.profile.zone),
                        )
                        .map((t) => (
                          <p key={t.id}>
                            {shortTime(t.time)} · {t.title}
                          </p>
                        ))}
                    </>
                  ),
                })
              }
            >
              <Bell size={18} />
            </button>
          </div>
        </header>
        <main id="main" key={page}>
          {page === "Home" ? (
            <Dashboard />
          ) : page === "Routines" ? (
            <Routines />
          ) : page === "Calendar" ? (
            <CalendarPage />
          ) : page === "Fitness" ? (
            <Fitness />
          ) : page === "Nutrition" ? (
            <Nutrition />
          ) : page === "Products" ? (
            <Products />
          ) : page === "Progress" ? (
            <Progress />
          ) : page === "Insights" ? (
            <Insights />
          ) : page === "Settings" ? (
            <Settings />
          ) : (
            <Coach />
          )}
        </main>
      </div>
      {menu && (
        <div className="more-sheet">
          <header>
            <h2>Workspace</h2>
            <button
              className="icon-btn"
              aria-label="Close menu"
              onClick={() => setMenu(false)}
            >
              <X />
            </button>
          </header>
          <nav>{menuItems.map(navButton)}</nav>
        </div>
      )}
      <nav className="bottom-nav">
        {(["Home", "Routines", "Calendar", "AI Coach"] as Page[]).map(
          navButton,
        )}
        <button
          className={menu ? "selected" : ""}
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
        >
          <Menu size={19} />
          More
        </button>
      </nav>
      {msg && (
        <div role="status" className="toast">
          {msg}
        </div>
      )}
      {dialog && (
        <FormDialog
          key={dialog.title}
          dialog={dialog}
          close={() => setDialog(null)}
        />
      )}
    </Ctx.Provider>
  );
}
const root = createRoot(document.getElementById("root")!);
root.render(<div className="loading">Opening ASCEND…</div>);
read()
  .then((db) => root.render(<Shell initial={db} />))
  .catch((e) =>
    root.render(
      <div className="loading">
        <h1>Storage needs attention</h1>
        <p>{String(e.message)}</p>
        <p>
          Your existing data is still on this device. Check available storage or
          open ASCEND in your normal browser.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => location.reload()}>
            Retry
          </button>
          <button
            className="secondary"
            onClick={() =>
              rawState()
                // Still export the records if the photos cannot be read.
                .then((x) => withPhotos(x).catch(() => ({ data: x })))
                .then(({ data: x }) => shareJson("ascend-raw-copy.json", x))
                .catch(() => alert("The stored records could not be read."))
            }
          >
            Export raw records
          </button>
        </div>
      </div>,
    ),
  );
if (!native && import.meta.env.PROD && "serviceWorker" in navigator)
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(() => {}),
  );
