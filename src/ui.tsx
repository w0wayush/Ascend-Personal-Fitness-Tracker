import { Select } from "./Select";
import { supplementEnabled } from "./model";
import { week } from "./catalog";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  Droplet,
  Dumbbell,
  Flower2,
  Leaf,
  Moon,
  ScanFace,
  Sun,
  Pill,
  X,
  BriefcaseBusiness,
} from "lucide-react";
import {
  type DB,
  type Mutate,
  type Rule,
  dateAt,
  fmt,
  schedule,
  planned,
  isLate,
  nightEnds,
  nowIn,
  occursAt,
  shift,
} from "./model";
export type Page =
  | "Home"
  | "Routines"
  | "Calendar"
  | "Fitness"
  | "Nutrition"
  | "Products"
  | "Progress"
  | "Insights"
  | "AI Coach"
  | "Settings";
export type Field = {
  key: string;
  label: string;
  type?: string;
  value?: string | number;
  options?: string[];
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  help?: string;
  /** Tap-to-choose values, submitted as one comma-separated string. */
  picks?: { value: string; label: string }[];
};
export type Values = Record<string, string>;
export type Dialog = {
  title: string;
  body?: ReactNode;
  fields?: Field[];
  action?: string;
  submit?: (v: Values) => void | Promise<void>;
  remove?: () => Promise<void>;
};
export const Ctx = createContext<null | {
  db: DB;
  save: Mutate;
  day: string;
  today: string;
  choose: (d: string) => void;
  go: (p: Page) => void;
  open: (d: Dialog) => void;
  close: () => void;
  toast: (s: string) => void;
}>(null);
export const useApp = () => useContext(Ctx)!;
export const categoryIcons: Record<string, typeof Activity> = {
  Skincare: ScanFace,
  Haircare: Flower2,
  "Body care": Droplet,
  Recovery: Moon,
  Fitness: Dumbbell,
  Nutrition: Leaf,
  Supplements: Pill,
  Focus: BriefcaseBusiness,
};
export function Tile({ category }: { category: string }) {
  const Icon = categoryIcons[category] || Sun;
  return (
    <span className={"tile t-" + category.split(" ")[0].toLowerCase()}>
      <Icon size={19} strokeWidth={1.6} />
    </span>
  );
}
function Picks({ field }: { field: Field }) {
  const [chosen, setChosen] = useState(
      String(field.value || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
    // A saved value that is no longer offered stays visible, so it can be removed.
    all = [
      ...field.picks!,
      ...chosen
        .filter((v) => !field.picks!.some((p) => p.value === v))
        .map((v) => ({ value: v, label: v })),
    ],
    [options] = useState(all);
  return (
    <fieldset className="picks">
      <legend>{field.label}</legend>
      <input type="hidden" name={field.key} value={chosen.join(", ")} />
      <div className={options.every((o) => o.label.length < 4) ? "short" : ""}>
        {options.map((p) => {
          const on = chosen.includes(p.value);
          return (
            <button
              type="button"
              key={p.value}
              aria-pressed={on}
              onClick={() =>
                setChosen(
                  on
                    ? chosen.filter((v) => v !== p.value)
                    : options
                        .map((o) => o.value)
                        .filter((v) => v === p.value || chosen.includes(v)),
                )
              }
            >
              {p.label}
            </button>
          );
        })}
      </div>
      {field.help && <small>{field.help}</small>}
    </fieldset>
  );
}
export function FormDialog({
  dialog,
  close,
}: {
  dialog: Dialog;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [sure, setSure] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    // Otherwise the close button starts out ringed, as if it had been chosen.
    el.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label={dialog.title}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setError("");
          setBusy(true);
          try {
            await dialog.submit?.(
              Object.fromEntries(new FormData(e.currentTarget)) as Values,
            );
            close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>{dialog.title}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close dialog"
            onClick={close}
            disabled={busy}
          >
            <X size={20} />
          </button>
        </header>
        {dialog.body}
        <div className="fields">
          {dialog.fields?.map((f) =>
            f.picks ? (
              <Picks key={f.key} field={f} />
            ) : (
              <label key={f.key}>
                {f.label}
                {f.options ? (
                  <Select
                    name={f.key}
                    label={f.label}
                    initial={String(f.value ?? "")}
                    options={f.options}
                  />
                ) : f.type === "textarea" ? (
                  <textarea
                    name={f.key}
                    defaultValue={f.value}
                    required={f.required}
                  />
                ) : (
                  <input
                    type={f.type || "text"}
                    name={f.key}
                    defaultValue={f.value}
                    required={f.required}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    inputMode={f.type === "number" ? "decimal" : undefined}
                  />
                )}{" "}
                {f.help && <small>{f.help}</small>}
              </label>
            ),
          )}
        </div>
        <footer>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {dialog.remove && (
            <button
              type="button"
              className="secondary danger"
              disabled={busy}
              onClick={async () => {
                if (!sure) return setSure(true);
                setBusy(true);
                try {
                  await dialog.remove!();
                  close();
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "Could not remove.",
                  );
                  setBusy(false);
                }
              }}
            >
              {sure ? "Tap again to remove" : "Remove"}
            </button>
          )}
          <button
            type="button"
            className="secondary"
            onClick={close}
            disabled={busy}
          >
            {dialog.submit ? "Cancel" : "Close"}
          </button>
          {dialog.submit && (
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : dialog.action || "Save changes"}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
export const f = (
  key: string,
  label: string,
  value: string | number = "",
  type = "text",
  extra: Partial<Field> = {},
): Field => ({ key, label, value, type, ...extra });
export const numeric = (
  k: string,
  label: string,
  v: number,
  min = 0,
  max = 99999,
): Field => f(k, label, v, "number", { min, max, step: 0.01, required: true });
export const days = (k: string, label: string, chosen: number[]): Field => ({
  key: k,
  label,
  value: chosen.map((n) => week[n].slice(0, 3)).join(", "),
  picks: [1, 2, 3, 4, 5, 6, 0].map((n) => ({
    value: week[n].slice(0, 3),
    label: week[n].slice(0, 3),
  })),
});
export const choice = (
  k: string,
  label: string,
  v: string,
  options: string[],
): Field => ({ key: k, label, value: v, options });
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
export const shortTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (
    (h % 12 || 12) +
    ":" +
    String(m).padStart(2, "0") +
    " " +
    (h < 12 ? "AM" : "PM")
  );
};
/** Saves a status, time or note for one activity on the selected day. */
export function useTaskUpdate() {
  const { day, save } = useApp();
  return updateTask;
  async function updateTask(
    r: Rule,
    status: "Completed" | "Pending" | "Skipped",
    time: string,
    note: string,
    steps?: string[],
    ticked = false,
  ) {
    await save((s) => {
      if (status === "Completed" && !supplementEnabled(s, r.id, day))
        throw Error("Approve the regimen in Routines first.");
      if (status === "Completed" && day > dateAt(s.profile.zone))
        throw Error("Future tasks cannot be completed.");
      if (
        time !== r.time &&
        schedule(s, day).some(
          (x) => x.id !== r.id && x.time === time && x.status !== "Skipped",
        )
      )
        throw Error(
          "Another reminder is scheduled at this time. Choose another time.",
        );
      s.history[day] ??= planned(s, day);
      s.tasks[day + "/" + r.id] = {
        ...s.tasks[day + "/" + r.id],
        status,
        time,
        note,
        ...(steps ? { steps } : {}),
      };
      const log = s.tasks[day + "/" + r.id],
        now = nowIn(s.profile.zone);
      // Real timing is only known when ticking the day in progress, which can run past midnight.
      if (status !== "Completed") delete log.doneAt;
      else if (
        ticked &&
        (day === now.slice(0, 10)
          ? !isLate(now.slice(11))
          : day === shift(now.slice(0, 10), -1) &&
            (isLate(now.slice(11), r.id) || now.slice(11) < nightEnds(s)))
      )
        log.doneAt = new Date().toISOString();
    });
  }
}
export function TaskList({ items }: { items: ReturnType<typeof schedule> }) {
  const { db, day, open, toast } = useApp(),
    updateTask = useTaskUpdate();
  return (
    <div className="task-list">
      {items.map((r) => (
        <div
          className={"task " + (r.status === "Completed" ? "done" : "")}
          key={r.id}
        >
          <button
            className={"tick " + (r.status === "Completed" ? "checked" : "")}
            aria-label={
              (r.status === "Completed" ? "Undo " : "Complete ") + r.title
            }
            onClick={() =>
              updateTask(
                r,
                r.status === "Completed" ? "Pending" : "Completed",
                r.time,
                r.note,
                undefined,
                true,
              ).catch((e) => toast(e.message))
            }
          >
            {r.status === "Completed" && <Check size={14} />}
          </button>
          <Tile category={r.category} />
          <button
            className="task-detail"
            onClick={() =>
              open({
                title: r.title,
                body: (
                  <>
                    <p>{r.instructions}</p>
                    {r.products.map((id) => {
                      const p = db.products.find((x) => x.id === id);
                      return (
                        p && (
                          <small className="product-line" key={id}>
                            {p.name} · {p.status}
                          </small>
                        )
                      );
                    })}
                  </>
                ),
                fields: [
                  ...r.products.map((id) =>
                    choice(
                      "step-" + id,
                      db.products.find((p) => p.id === id)?.name || id,
                      db.tasks[day + "/" + r.id]?.steps?.includes(id)
                        ? "Used"
                        : "Unrecorded",
                      ["Unrecorded", "Used"],
                    ),
                  ),
                  choice("status", "Activity status", r.status, [
                    "Pending",
                    "Completed",
                    "Skipped",
                  ]),
                  f("time", "Scheduled time", r.time, "time", {
                    required: true,
                  }),
                  f("note", "Notes", r.note, "textarea"),
                ],
                submit: (v) =>
                  updateTask(
                    r,
                    v.status as "Completed",
                    v.time,
                    v.note,
                    r.products.filter((id) => v["step-" + id] === "Used"),
                  ),
              })
            }
          >
            <span>
              <strong>{r.title}</strong>
              <small>
                {r.category}
                {r.status !== "Pending"
                  ? " · " + r.status
                  : occursAt(day, r.time, r.id) >= nowIn(db.profile.zone)
                    ? ""
                    : day < dateAt(db.profile.zone)
                      ? " · Not recorded"
                      : " · Overdue"}
              </small>
            </span>
            <time>{shortTime(r.time)}</time>
            <ChevronRight size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
export function PageTitle({
  title,
  sub,
  action,
}: {
  title: string;
  sub: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <span className="eyebrow">{sub}</span>
        <h1>{title}</h1>
      </div>
      {action}
    </div>
  );
}
export function LinkBtn({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="text-btn" onClick={onClick}>
      {children}
      <ArrowUpRight size={14} />
    </button>
  );
}
export const dateTitle = (d: string) =>
  fmt(d, { weekday: "long", day: "numeric", month: "long" });
