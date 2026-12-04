"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { nightDates, nightLong, nightShort, nightTiny } from "@/lib/nights";
import type { DayPair } from "@/lib/patient-overview";
import "./comparison-chart.css";

const weekday = new Intl.DateTimeFormat("sv-SE", { weekday: "short", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
const date = (day: string) => new Date(day + "T00:00:00Z");
export const shortDay = (day: string) => weekday.format(date(day)).replace(".", "");
export const longDay = (day: string) => `${shortDay(day)} ${dayMonth.format(date(day))}`;

function niceStep(max: number) {
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/** Column with a 4px rounded data end, square on the baseline. */
function column(x: number, y: number, w: number, base: number) {
  const h = base - y;
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

const plotHeight = 156, axisBand = 24, gutter = 44, top = 10;

/**
 * The current period as coloured columns, each in front of a grey column for the same position in the period before,
 * with a least-squares trend line through the current period. Hover, focus and arrow keys show one day at a time.
 * With `nights`, each column is the night that ends on its day and is named by both days ("tors–fre").
 */
export function ComparisonChart({ label, days, color, trend, band, format, tick, stepFor, currentLabel, previousLabel, recent, nights }: {
  label: string;
  days: DayPair[];
  color: string;
  trend: { start: number; end: number } | null;
  band?: { low: number; high: number };
  /** Names for the newest days in the weekly view, e.g. { "2026-12-01": "igår" }. */
  recent?: Record<string, string>;
  /** Columns are nights of sleep, stored on the day the patient woke up. */
  nights?: boolean;
  format: (value: number) => string;
  tick: (value: number) => string;
  stepFor?: (max: number) => number;
  currentLabel: string;
  previousLabel: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const values = days.flatMap((d) => [d.value ?? 0, d.prev ?? 0]);
  const highest = Math.max(1, ...values, band?.high ?? 0, trend?.start ?? 0, trend?.end ?? 0);
  const step = stepFor ? stepFor(highest) : niceStep(highest);
  const ceiling = Math.ceil(highest / step) * step;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, i) => i * step);
  const plotWidth = Math.max(0, width - gutter - 4);
  const slot = plotWidth / days.length;
  const back = Math.max(3, Math.min(24, Math.floor(slot * 0.72)));
  const front = Math.max(2, Math.round(back * 0.55));
  const base = top + plotHeight;
  const y = (v: number) => base - (v / ceiling) * plotHeight;
  const cx = (i: number) => gutter + slot * i + slot / 2;
  const labelEvery = days.length <= 7 ? 1 : 7;
  const shown = active === null ? null : days[active];
  const unit = nights ? "natt" : "dag";
  const xLabel = (day: string) => nights
    ? (days.length <= 7 ? (slot >= 60 ? nightShort(day) : nightTiny(day)) : nightDates(day))
    : (days.length <= 7 ? recent?.[day] ?? shortDay(day) : dayMonth.format(date(day)));
  const name = (day: string) => (nights ? nightLong(day) : longDay(day));
  const half = nights ? 112 : 92;

  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const delta = e.key === "ArrowRight" ? 1 : -1;
      setActive((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length - 1) + (i === null ? 0 : delta))));
    } else if (e.key === "Escape") setActive(null);
  }

  return (
    <div className="cc" ref={wrap} tabIndex={0} role="group" aria-label={`${label}. Piltangenterna visar en ${unit} i taget.`}
      onKeyDown={key} onFocus={() => setActive((i) => i ?? days.length - 1)} onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={base + axisBand} aria-hidden="true">
          {band && (
            <rect className="cc-band" x={gutter} width={plotWidth} y={y(Math.min(band.high, ceiling))}
              height={y(band.low) - y(Math.min(band.high, ceiling))} />
          )}
          {ticks.map((t) => (
            <g key={t} className={t === 0 ? "cc-base" : "cc-grid"}>
              <line x1={gutter} x2={gutter + plotWidth} y1={y(t)} y2={y(t)} />
              <text x={gutter - 8} y={y(t) + 4} textAnchor="end">{tick(t)}</text>
            </g>
          ))}
          {active !== null && <rect className="cc-hover" x={gutter + slot * active} y={top} width={slot} height={plotHeight} rx={6} />}
          {days.map((d, i) => (
            <g key={d.day}>
              {d.prev !== null && <path className="cc-prev" d={column(cx(i) - back / 2, y(d.prev), back, base)} />}
              {d.value !== null && <path className="cc-cur" d={column(cx(i) - front / 2, y(d.value), front, base)} fill={color} />}
              {i % labelEvery === (days.length - 1) % labelEvery && (
                <text className={"cc-x" + (i === active ? " is-active" : "")} x={cx(i)} y={base + 17} textAnchor="middle">
                  {xLabel(d.day)}
                </text>
              )}
            </g>
          ))}
          {trend && (
            <g className="cc-trend">
              <line x1={cx(0)} x2={cx(days.length - 1)} y1={y(trend.start)} y2={y(trend.end)} />
              <circle cx={cx(days.length - 1)} cy={y(trend.end)} r={4} />
            </g>
          )}
          {days.map((d, i) => (
            <rect key={d.day} className="cc-hit" x={gutter + slot * i} y={top} width={slot} height={plotHeight + axisBand}
              onPointerEnter={() => setActive(i)} onPointerMove={() => setActive(i)} />
          ))}
        </svg>
      )}
      {shown && (
        <div className="cc-tip" role="status"
          style={{ left: Math.min(Math.max(cx(active!), half), width - half) }}>
          <strong>{nights ? `Natten ${name(shown.day)}` : name(shown.day)}</strong>
          <span><i style={{ background: color }} /><b>{shown.value === null ? "Ingen data" : format(shown.value)}</b>{currentLabel}</span>
          <span><i className="is-prev" /><b>{shown.prev === null ? "Ingen data" : format(shown.prev)}</b>{name(shown.prevDay)}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th>{nights ? "Natt" : "Dag"}</th><th>{currentLabel}</th><th>{previousLabel}</th></tr></thead>
        <tbody>{days.map((d) => (
          <tr key={d.day}><td>{name(d.day)}</td><td>{d.value === null ? "Ingen data" : format(d.value)}</td>
            <td>{d.prev === null ? "Ingen data" : `${format(d.prev)} (${name(d.prevDay)})`}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
