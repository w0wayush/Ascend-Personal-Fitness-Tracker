import { useEffect, useRef, useState } from "react";
import { fmt, shift, totals, type DB } from "./model";
import { one } from "./insights";
import { Section, useApp } from "./ui";

type Point = { day: string; value: number | null };
type Trend = {
  title: string;
  unit: string;
  color: string;
  kind: "bars" | "line";
  goal?: number;
  /** Totals still growing today, so today is left out of the average. */
  running?: boolean;
  points: Point[];
};
const H = 124,
  TOP = 10,
  BASE = 100,
  LEFT = 30,
  RIGHT = 50;
const day = (d: string) => fmt(d, { day: "numeric", month: "short" });

/** One value per day. Days without an entry stay empty: they are gaps, not zeros. */
export function trends(db: DB, today: string, span: number): Trend[] {
  const days = Array.from({ length: span }, (_, i) =>
    shift(today, i - span + 1),
  );
  const fed = new Set(db.meals.map((m) => m.date)),
    weights = new Map(
      db.checks.filter((c) => c.weight).map((c) => [c.date, c.weight]),
    );
  const over = (value: (d: string) => number | null | undefined): Point[] =>
    days.map((d) => ({ day: d, value: value(d) ?? null }));
  return [
    {
      title: "Sleep",
      unit: "h",
      color: "#a99bd6",
      kind: "bars",
      goal: db.profile.sleepGoal,
      points: over((d) => db.sleep[d]?.hours),
    },
    {
      title: "Protein",
      unit: "g",
      color: "#e0b15a",
      kind: "bars",
      goal: db.profile.protein,
      running: true,
      points: over((d) => (fed.has(d) ? totals(db, d).protein : null)),
    },
    {
      title: "Water",
      unit: "L",
      color: "#6fa9cf",
      kind: "bars",
      goal: db.profile.water,
      running: true,
      points: over((d) => db.water[d] || null),
    },
    {
      title: "Weight",
      unit: "kg",
      color: "#5cc48a",
      kind: "line",
      points: over((d) => weights.get(d)),
    },
  ];
}
function Chart({ t, today }: { t: Trend; today: string }) {
  const box = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(300),
    [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) =>
      setWidth(Math.max(200, e.contentRect.width)),
    );
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const logged = t.points.filter(
      (p): p is { day: string; value: number } => p.value !== null,
    ),
    values = logged.map((p) => p.value),
    counted = logged.filter((p) => !t.running || p.day !== today),
    average = counted.length
      ? one(counted.reduce((n, p) => n + p.value, 0) / counted.length)
      : null,
    bars = t.kind === "bars";
  const low = bars ? 0 : Math.floor(Math.min(...values) - 0.5),
    high = bars
      ? Math.max(t.goal || 0, ...values) * 1.08
      : Math.ceil(Math.max(...values) + 0.5),
    step = (width - LEFT - RIGHT) / t.points.length,
    x = (i: number) => LEFT + step * (i + 0.5),
    y = (v: number) => BASE - ((v - low) / (high - low || 1)) * (BASE - TOP),
    wide = Math.min(24, Math.max(1.5, step - 2));
  const picked = at === null ? null : t.points[at];
  const summary =
    t.kind === "line"
      ? "Latest " + one(values.at(-1) || 0) + " kg"
      : average === null
        ? "Today only so far"
        : "Average " + average + " " + t.unit;
  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    setAt(
      Math.max(
        0,
        Math.min(
          t.points.length - 1,
          Math.floor((clientX - r.left - LEFT) / step),
        ),
      ),
    );
  };
  // Rounded at the data end only, square on the baseline.
  const bar = (i: number, v: number) => {
    const l = x(i) - wide / 2,
      top = y(v),
      r = Math.min(4, wide / 2, BASE - top);
    return `M${l} ${BASE}V${top + r}Q${l} ${top} ${l + r} ${top}H${l + wide - r}Q${l + wide} ${top} ${l + wide} ${top + r}V${BASE}Z`;
  };
  return (
    <figure className="trend">
      <figcaption>
        <strong>{t.title}</strong>
        <span aria-live="polite">
          {!values.length ? (
            "Nothing logged"
          ) : picked ? (
            <>
              <b>
                {picked.value === null
                  ? "Not logged"
                  : one(picked.value) + " " + t.unit}
              </b>{" "}
              · {day(picked.day)}
            </>
          ) : (
            <>
              <b>{summary}</b> · {logged.length} of {t.points.length} days
            </>
          )}
        </span>
      </figcaption>
      <div
        ref={box}
        className="trend-plot"
        role={values.length ? "slider" : undefined}
        tabIndex={values.length ? 0 : undefined}
        aria-label={values.length ? t.title + " by day" : undefined}
        aria-valuemin={values.length ? 1 : undefined}
        aria-valuemax={values.length ? t.points.length : undefined}
        aria-valuenow={
          values.length ? (at ?? t.points.length - 1) + 1 : undefined
        }
        aria-valuetext={
          !values.length
            ? undefined
            : picked
              ? day(picked.day) +
                ": " +
                (picked.value === null
                  ? "not logged"
                  : one(picked.value) + " " + t.unit)
              : summary
        }
        onPointerDown={(e) => values.length && pick(e.clientX)}
        onPointerMove={(e) => values.length && pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const last = t.points.length - 1,
            to = {
              ArrowLeft: Math.max(0, (at ?? last + 1) - 1),
              ArrowRight: Math.min(last, (at ?? last) + 1),
              Home: 0,
              End: last,
            }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          setAt(to);
        }}
      >
        {values.length > 0 && (
          <svg width={width} height={H} aria-hidden="true">
            <line
              x1={LEFT}
              x2={width - RIGHT}
              y1={BASE}
              y2={BASE}
              className="axis"
            />
            {!bars && (
              <line
                x1={LEFT}
                x2={width - RIGHT}
                y1={TOP}
                y2={TOP}
                className="axis"
              />
            )}
            <text x={LEFT - 6} y={BASE + 4} textAnchor="end">
              {low}
            </text>
            {!bars && (
              <text x={LEFT - 6} y={TOP + 4} textAnchor="end">
                {high}
              </text>
            )}
            {bars &&
              t.points.map(
                (p, i) =>
                  p.value !== null && (
                    <path
                      key={p.day}
                      d={bar(i, p.value)}
                      fill={t.color}
                      opacity={at === null || at === i ? 1 : 0.45}
                    />
                  ),
              )}
            {t.goal ? (
              <>
                <line
                  x1={LEFT}
                  x2={width - RIGHT}
                  y1={y(t.goal)}
                  y2={y(t.goal)}
                  className="goal"
                />
                <text x={width - RIGHT + 5} y={y(t.goal) + 4}>
                  Goal {one(t.goal)}
                </text>
              </>
            ) : null}
            {!bars && (
              <>
                {at !== null && (
                  <line
                    x1={x(at)}
                    x2={x(at)}
                    y1={TOP}
                    y2={BASE}
                    className="axis"
                  />
                )}
                <polyline
                  points={t.points
                    .flatMap((p, i) =>
                      p.value === null ? [] : [x(i) + "," + y(p.value)],
                    )
                    .join(" ")}
                  fill="none"
                  stroke={t.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {t.points.map(
                  (p, i) =>
                    p.value !== null && (
                      <circle
                        key={p.day}
                        cx={x(i)}
                        cy={y(p.value)}
                        r={at === i ? 5.5 : 4}
                        fill={t.color}
                        className="dot"
                      />
                    ),
                )}
              </>
            )}
            <text x={LEFT} y={H - 6}>
              {day(t.points[0].day)}
            </text>
            <text x={width - RIGHT} y={H - 6} textAnchor="end">
              Today
            </text>
          </svg>
        )}
      </div>
    </figure>
  );
}
export function Trends() {
  const { db, today } = useApp(),
    [weeks, setWeeks] = useState(4),
    list = trends(db, today, weeks * 7);
  if (
    !trends(db, today, 84).some((t) => t.points.some((p) => p.value !== null))
  )
    return null;
  const rows = list[0].points
    .map((p, i) => ({ day: p.day, values: list.map((t) => t.points[i].value) }))
    .filter((r) => r.values.some((v) => v !== null))
    .reverse();
  return (
    <Section title="Trends">
      <div className="filters" role="group" aria-label="Trend period">
        {[2, 4, 12].map((n) => (
          <button
            key={n}
            className={weeks === n ? "active" : ""}
            aria-pressed={weeks === n}
            onClick={() => setWeeks(n)}
          >
            {n} weeks
          </button>
        ))}
      </div>
      <div className="trends">
        {list.map((t) => (
          <Chart key={t.title + weeks} t={t} today={today} />
        ))}
      </div>
      <small>
        Touch a chart to read a day. Empty days were not logged. Food and water
        averages leave out today.
      </small>
      <details>
        <summary>Show as a table</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                {list.map((t) => (
                  <th scope="col" key={t.title}>
                    {t.title} ({t.unit})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day}>
                  <th scope="row">{day(r.day)}</th>
                  {r.values.map((v, i) => (
                    <td key={i}>{v === null ? "–" : one(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Section>
  );
}
