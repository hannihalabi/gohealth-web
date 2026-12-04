"use client";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, Dumbbell, FlaskConical, Footprints, Minus, Moon, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ComparisonChart } from "@/components/comparison-chart";
import { PatientBrief } from "@/components/patient-brief";
import type { ClinicalRecord, Patient } from "@/lib/model";
import type { BriefData, BriefTab } from "@/lib/patient-brief";
import {
  comparable, compare, labScreening, moreIsBetter, sleepBand, sleepTone, weeklyActivityGoal,
  type Comparison, type LabFlag, type Period, type Tone,
} from "@/lib/patient-overview";
import { seriesFor, type TrendResponse } from "@/lib/vitals-trend";
import "./patient-overview.css";

const colors = { sleep: "#6250d6", steps: "#0f8f78", activity: "#e0662c" };
const whole = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 });
const sampled = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });
const hoursMinutes = (minutes: number) => {
  const m = Math.round(minutes), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
};
const signed = (n: number, text: string) => (n > 0 ? "+" : n < 0 ? "−" : "±") + text;

function Delta({ change, tone, text, against }: { change: number; tone: Tone; text: string; against: string }) {
  const Icon = tone === "steady" ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  const meaning = tone === "good" ? "bättre" : tone === "watch" ? "sämre" : "oförändrat";
  return (
    <p className="po-delta">
      <span className={"po-change is-" + tone} aria-label={`${text}, ${meaning}`}><Icon size={14} aria-hidden="true" />{text}</span>
      <span className="po-against">mot {against}</span>
    </p>
  );
}

function Card({ className, icon, title, color, onOpen, children }: {
  className?: string; icon: ReactNode; title: string; color?: string; onOpen?: () => void; children: ReactNode;
}) {
  return (
    <section className={"po-card" + (className ? " " + className : "")} style={color ? ({ "--c": color } as React.CSSProperties) : undefined}>
      <header className="po-head">
        <span className="po-icon" aria-hidden="true">{icon}</span>
        <h2>{title}</h2>
        {onOpen && (
          <button type="button" className="po-open" onClick={onOpen} aria-label={`Öppna ${title.toLowerCase()} i detalj`} title="Öppna i detalj">
            <ArrowRight size={16} />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

function Legend({ color, period, band, nights }: { color: string; period: Period; band?: string; nights?: boolean }) {
  return (
    <div className="po-legend" aria-hidden="true">
      <span><i style={{ background: color }} />Senaste {period} {nights ? "nätterna" : "dagarna"}</span>
      <span><i className="is-prev" />Föregående {period} {nights ? "nätter" : "dagar"}</span>
      <span><i className="is-trend" />Trend</span>
      {band && <span><i className="is-band" />{band}</span>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="po-empty">{text}</p>;
}

type Metric = {
  comparison: Comparison;
  period: Period;
  hero: string;
  unit: string;
  delta: ReactNode;
};

function MetricBody({ metric, color, label, format, tick, stepFor, band, extra, newest, nights }: {
  metric: Metric; color: string; label: string; format: (v: number) => string; tick: (v: number) => string;
  stepFor?: (max: number) => number; band?: { low: number; high: number; label: string }; extra?: ReactNode;
  /** What to call the newest column: "igår" for a full day of steps or training. */
  newest?: string;
  /** Sleep: columns are nights, named by both days ("tors–fre"). */
  nights?: boolean;
}) {
  const { comparison: c, period } = metric;
  if (!c.coverage && !c.previousCoverage) return <Empty text={`Ingen data delad de senaste ${period * 2} dagarna.`} />;
  return (
    <>
      <div className="po-hero">
        <p className="po-value">{metric.hero}{metric.unit && <small>{metric.unit}</small>}</p>
        {metric.delta}
      </div>
      {extra}
      <ComparisonChart label={label} days={c.days} color={color} trend={c.trend} band={band} format={format} tick={tick}
        stepFor={stepFor} currentLabel={`senaste ${period} ${nights ? "nätterna" : "dagarna"}`}
        previousLabel={`föregående ${period} ${nights ? "nätter" : "dagar"}`} nights={nights}
        recent={newest ? { [c.days[c.days.length - 1].day]: newest } : undefined} />
      <Legend color={color} period={period} band={band?.label} nights={nights} />
    </>
  );
}

function sparse(c: Comparison, period: Period, unit = "dagar") {
  return <p className="po-delta"><span className="po-against">Glesa data · {c.coverage} av {period} {unit}</span></p>;
}

function Gauge({ flag }: { flag: LabFlag }) {
  const lo = Math.min(flag.low ?? flag.value, flag.value), hi = Math.max(flag.high ?? flag.value, flag.value);
  const pad = (hi - lo) * 0.3 || Math.abs(flag.value) * 0.3 || 1;
  const from = lo - pad < 0 && lo >= 0 ? 0 : lo - pad, to = hi + pad;
  const at = (v: number) => `${((v - from) / (to - from)) * 100}%`;
  const bandFrom = flag.low ?? from, bandTo = flag.high ?? to;
  return (
    <span className="po-gauge" aria-hidden="true">
      <span className="po-track" />
      <span className="po-ref" style={{ left: at(bandFrom), width: `calc(${at(bandTo)} - ${at(bandFrom)})` }} />
      {flag.low !== null && <span className="po-ref-label" style={{ left: at(flag.low) }}>{decimal.format(flag.low)}</span>}
      {flag.high !== null && <span className="po-ref-label" style={{ left: at(flag.high) }}>{decimal.format(flag.high)}</span>}
      <span className="po-marker" style={{ left: at(flag.value) }} />
    </span>
  );
}

function Labs({ records, onLabs }: { records: ClinicalRecord[]; onLabs: () => void }) {
  const { flags, checked, latestAt } = useMemo(() => labScreening(records), [records]);
  const shown = flags.slice(0, 6);
  return (
    <Card className="po-labs" icon={<FlaskConical size={17} />} title="Blodprover utanför referens" color="#d03b3b" onOpen={onLabs}>
      {flags.length ? (
        <>
          <ul className="po-lab-list">
            {shown.map((flag) => {
              const range = flag.low !== null && flag.high !== null ? `${decimal.format(flag.low)}–${decimal.format(flag.high)}`
                : flag.high !== null ? `under ${decimal.format(flag.high)}` : `över ${decimal.format(flag.low!)}`;
              return (
                <li key={flag.key} aria-label={`${flag.name} ${decimal.format(flag.value)} ${flag.unit}, ${flag.direction === "high" ? "för högt" : "för lågt"}, referens ${range}, provtaget ${sampled.format(new Date(flag.sampledAt))}`}>
                  <span className="po-lab-name"><strong>{flag.name}</strong><small>{sampled.format(new Date(flag.sampledAt))}</small></span>
                  <Gauge flag={flag} />
                  <span className="po-lab-value">
                    {flag.direction === "high" ? <ArrowUpRight size={15} aria-hidden="true" /> : <ArrowDownRight size={15} aria-hidden="true" />}
                    <strong>{decimal.format(flag.value)}</strong><small>{flag.unit}</small>
                  </span>
                </li>
              );
            })}
          </ul>
          {flags.length > shown.length && (
            <button type="button" className="po-more" onClick={onLabs}>+{flags.length - shown.length} till</button>
          )}
        </>
      ) : checked ? (
        <p className="po-all-clear"><CheckCircle2 size={18} aria-hidden="true" />Alla senaste provsvar inom referens
          {latestAt && <small>Senast provtaget {sampled.format(new Date(latestAt))}</small>}</p>
      ) : (
        <Empty text="Inga provsvar med referensintervall registrerade." />
      )}
    </Card>
  );
}

function Skeleton({ title, icon, color }: { title: string; icon: ReactNode; color: string }) {
  return (
    <Card icon={icon} title={title} color={color}>
      <div className="po-skeleton" aria-hidden="true"><span /><span /><span /></div>
    </Card>
  );
}

/**
 * The patient's overview: on request a summary before a call, then sleep, steps and physical activity this period
 * against the one before, and every newest blood test outside its reference interval. Everything else lives in its own tab.
 */
export function PatientOverview({ patient, records, load, brief, toolbar, onMetric, onLabs, onTab }: {
  patient: Patient;
  records: ClinicalRecord[];
  load: (signal: AbortSignal) => Promise<TrendResponse>;
  /** The summary's other sources (messages and bookings), and where the portal keeps the latest summary. */
  brief: {
    cached: BriefData | null;
    load: (signal: AbortSignal) => Promise<Pick<BriefData, "messages" | "meetings">>;
    remember: (data: BriefData) => void;
  };
  toolbar?: ReactNode;
  onMetric: (kind: string) => void;
  onLabs: () => void;
  onTab: (tab: BriefTab) => void;
}) {
  const [period, setPeriod] = useState<Period>(7);
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    load(controller.signal).then(setTrend).catch((e) => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Mätvärdena kunde inte hämtas.");
    });
    return () => controller.abort();
  }, [load, version]);

  const metrics = useMemo(() => {
    if (!trend) return null;
    const rows = trend.series;
    const stepKind = seriesFor(rows, "steps").length ? "steps" : "step-count";
    const synced = new Set(seriesFor(rows, stepKind).map((p) => p.day));
    const activityKind = seriesFor(rows, "workout").length ? "workout" : seriesFor(rows, "active-energy").length ? "active-energy" : null;

    const rawSleep = compare(rows, "sleep", period, { includesToday: true });
    const minutes = (v: number | null) => (v === null ? null : v / 60);
    const sleep: Comparison = {
      ...rawSleep,
      days: rawSleep.days.map((d) => ({ ...d, value: minutes(d.value), prev: minutes(d.prev) })),
      current: minutes(rawSleep.current), previous: minutes(rawSleep.previous),
      trend: rawSleep.trend && { start: rawSleep.trend.start / 60, end: rawSleep.trend.end / 60 },
    };
    const steps = compare(rows, stepKind, period, { includesToday: false });
    const activity = activityKind
      ? compare(rows, activityKind, period, { includesToday: false, zeroOn: activityKind === "workout" ? synced : undefined })
      : null;
    return { sleep, steps, activity, activityKind, stepKind };
  }, [trend, period]);

  // The summary reads the same health data as the cards, fresh, and refreshes the cards with it.
  const { load: loadBriefExtras, remember } = brief;
  const summarize = useCallback(async (signal: AbortSignal): Promise<BriefData> => {
    const [fresh, extras] = await Promise.all([load(signal).catch(() => null), loadBriefExtras(signal)]);
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (fresh) setTrend(fresh);
    const data = { series: fresh?.series ?? null, ...extras, at: new Date().toISOString() };
    remember(data);
    return data;
  }, [load, loadBriefExtras, remember]);

  const periodText = period === 7 ? "förra veckan" : "föregående 30 dagar";

  function sleepMetric(c: Comparison): Metric {
    const diff = (c.current ?? 0) - (c.previous ?? 0);
    return {
      comparison: c, period, hero: c.current === null ? "–" : hoursMinutes(c.current), unit: "per natt",
      delta: comparable(c, period)
        ? <Delta change={diff} tone={sleepTone(c.current!, c.previous!)} text={signed(diff, hoursMinutes(Math.abs(diff)))} against={hoursMinutes(c.previous!)} />
        : sparse(c, period, "nätter"),
    };
  }
  function stepsMetric(c: Comparison): Metric {
    const pct = c.previous ? ((c.current ?? 0) - c.previous) / c.previous * 100 : 0;
    return {
      comparison: c, period, hero: c.current === null ? "–" : whole.format(c.current), unit: "steg/dag",
      delta: comparable(c, period)
        ? <Delta change={pct} tone={moreIsBetter(c.current!, c.previous!)} text={signed(pct, `${whole.format(Math.abs(pct))} %`)} against={`${whole.format(c.previous!)} ${periodText}`} />
        : sparse(c, period),
    };
  }
  function activityMetric(c: Comparison, kind: string): Metric {
    if (kind === "workout") {
      const weekly = (total: number) => (total * 7) / period;
      const now = weekly(c.currentTotal), before = weekly(c.previousTotal), diff = now - before;
      return {
        comparison: c, period, hero: whole.format(now), unit: "min/vecka",
        delta: comparable(c, period)
          ? <Delta change={diff} tone={moreIsBetter(now, before)} text={signed(diff, `${whole.format(Math.abs(diff))} min`)} against={`${whole.format(before)} min/vecka`} />
          : sparse(c, period),
      };
    }
    const pct = c.previous ? ((c.current ?? 0) - c.previous) / c.previous * 100 : 0;
    return {
      comparison: c, period, hero: c.current === null ? "–" : whole.format(c.current), unit: "kcal/dag",
      delta: comparable(c, period)
        ? <Delta change={pct} tone={moreIsBetter(c.current!, c.previous!)} text={signed(pct, `${whole.format(Math.abs(pct))} %`)} against={`${whole.format(c.previous!)} kcal`} />
        : sparse(c, period),
    };
  }

  const hourStep = (max: number) => Math.max(1, Math.ceil(max / 60 / 3)) * 60;
  return (
    <div className="po">
      <PatientBrief patient={patient} records={records} cached={brief.cached} summarize={summarize}
        onFocus={(f) => (f.metric ? onMetric(f.metric) : f.tab === "lab" ? onLabs() : f.tab && onTab(f.tab))} />
      <div className="po-toolbar">
        <div className="po-period" role="radiogroup" aria-label="Jämförelseperiod">
          {([7, 30] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={period === p} className={period === p ? "is-on" : ""} onClick={() => setPeriod(p)}>
              {p} dagar
            </button>
          ))}
        </div>
        {toolbar && <div className="po-tools">{toolbar}</div>}
      </div>
      {error && (
        <div className="alert error po-error" role="alert">
          {error}
          <button type="button" className="text-button" onClick={() => setVersion((v) => v + 1)}><RefreshCw size={14} /> Försök igen</button>
        </div>
      )}
      <div className="po-grid">
        {!metrics ? (
          <>
            <Skeleton title="Sömn" icon={<Moon size={17} />} color={colors.sleep} />
            <Skeleton title="Steg" icon={<Footprints size={17} />} color={colors.steps} />
            <Skeleton title="Fysisk aktivitet" icon={<Dumbbell size={17} />} color={colors.activity} />
          </>
        ) : (
          <>
            <Card icon={<Moon size={17} />} title="Sömn" color={colors.sleep} onOpen={() => onMetric("sleep")}>
              <MetricBody metric={sleepMetric(metrics.sleep)} color={colors.sleep} label="Sömn per natt"
                format={hoursMinutes} tick={(v) => `${Math.round(v / 60)} h`} stepFor={hourStep} nights
                band={{ ...sleepBand, label: "Rekommenderat 7–9 h" }} />
            </Card>
            <Card icon={<Footprints size={17} />} title="Steg" color={colors.steps} onOpen={() => onMetric(metrics.stepKind)}>
              <MetricBody metric={stepsMetric(metrics.steps)} color={colors.steps} label="Steg per dag"
                format={(v) => `${whole.format(v)} steg`} tick={(v) => whole.format(v)} newest="igår" />
            </Card>
            <Card icon={<Dumbbell size={17} />} title="Fysisk aktivitet" color={colors.activity}
              onOpen={metrics.activityKind ? () => onMetric(metrics.activityKind!) : undefined}>
              {metrics.activity && metrics.activityKind ? (() => {
                const metric = activityMetric(metrics.activity, metrics.activityKind);
                const workout = metrics.activityKind === "workout";
                const weekly = (metrics.activity.currentTotal * 7) / period;
                const goal = workout && (metrics.activity.coverage > 0) ? (
                  <div className="po-goal" role="img" aria-label={`${whole.format(weekly)} av rekommenderade ${weeklyActivityGoal} minuter per vecka`}>
                    <span className="po-goal-track"><span className={"po-goal-fill" + (weekly >= weeklyActivityGoal ? " is-met" : "")}
                      style={{ width: `${Math.min(100, (weekly / weeklyActivityGoal) * 100)}%` }} /></span>
                    <small>{Math.min(999, Math.floor((weekly / weeklyActivityGoal) * 100))} % av WHO:s {weeklyActivityGoal} min/vecka</small>
                  </div>
                ) : null;
                return (
                  <MetricBody metric={metric} color={colors.activity} extra={goal} newest="igår"
                    label={workout ? "Träningsminuter per dag" : "Aktiv energi per dag"}
                    format={(v) => workout ? `${whole.format(v)} min` : `${whole.format(v)} kcal`}
                    tick={(v) => workout ? `${whole.format(v)} min` : whole.format(v)} />
                );
              })() : <Empty text="Ingen träning eller aktiv energi delad ännu." />}
            </Card>
          </>
        )}
        <Labs records={records} onLabs={onLabs} />
      </div>
    </div>
  );
}
