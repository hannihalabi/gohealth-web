"use client";
import { Activity, ArrowRight, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { ClinicalRecord } from "@/lib/model";
import { comparisonDays, minimumComparisonDays, patientTrends, recentLabSummary } from "@/lib/patient-summary";
import type { TrendResponse } from "@/lib/vitals-trend";
import "./patient-summary.css";

const formatDay = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Stockholm" });
const day = (value: string) => formatDay.format(new Date(value));
const number = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });
const description = {
  sleep: (amount: string, direction: string) => `Den registrerade sömnen var i snitt ${amount} minuter ${direction} per natt.`,
  steps: (amount: string, direction: string) => `Patienten tog i snitt ${amount} ${direction} steg per dag.`,
  "resting-heart-rate": (amount: string, direction: string) => `Vilopulsen var i snitt ${amount} slag per minut ${direction}.`,
};

export function PatientSummary({ records, load, onRefresh, onMetric, onLabs }: {
  records: ClinicalRecord[];
  load: (signal: AbortSignal) => Promise<TrendResponse>;
  onRefresh: () => Promise<void>;
  onMetric: (kind: string) => void;
  onLabs: () => void;
}) {
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError("");
    void (async () => {
      try {
        if (version) await onRefresh();
        if (request.signal.aborted) return;
        const result = await load(request.signal);
        if (!request.signal.aborted) setTrend(result);
      } catch {
        if (!request.signal.aborted) {
          setTrend(null);
          setError("Sammanfattningen kunde inte uppdateras. Försök igen.");
        }
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    })();
    return () => request.abort();
  }, [load, onRefresh, version]);

  const { priorStart, priorEnd, recentStart, recentEnd, metrics } = patientTrends(trend?.series ?? []);
  const comparable = metrics.filter((metric) => metric.difference !== null);
  const changes = comparable.filter((metric) => metric.difference !== 0);
  const { deviations: labs, comparableResults } = recentLabSummary(records);

  return (
    <section className="panel patient-summary" aria-labelledby="patient-summary-title" aria-busy={loading}>
      <header className="patient-summary-head">
        <span className="patient-summary-icon"><Sparkles size={19} aria-hidden="true" /></span>
        <div>
          <h2 id="patient-summary-title">Patientassistenten</h2>
          <p>Automatisk sammanfattning av delade mätvärden och publicerade provsvar.</p>
        </div>
        <button type="button" className="button secondary" onClick={() => setVersion((value) => value + 1)} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> Uppdatera sammanfattning
        </button>
      </header>
      {loading && <p role="status">Hämtar patientens trender…</p>}
      {error && <p className="alert error" role="alert">{error}</p>}
      {trend && (
        <>
          <div className="patient-summary-period">
            <h3>Förändring mellan två perioder</h3>
            <p>{day(recentStart)} – {day(recentEnd)} jämfört med {day(priorStart)} – {day(priorEnd)}</p>
          </div>
          <p className="patient-summary-lead">
            {changes.length ? changes.map((metric) => {
              const amount = metric.difference ?? 0;
              return description[metric.kind](number.format(Math.abs(amount)), amount > 0 ? metric.increase : metric.decrease);
            }).join(" ") : comparable.length ? "De jämförbara värdena ligger på samma avrundade nivå i båda perioderna." : "Underlaget räcker ännu inte för att jämföra perioderna."}
          </p>
          <ul className="patient-summary-metrics">
            {metrics.map((metric) => (
              <li key={metric.kind}>
                <span className="patient-summary-metric-title">{metric.title}</span>
                {metric.recent && <strong>{number.format(metric.recent.avg / metric.divisor)} {metric.unit}</strong>}
                {metric.difference !== null && metric.previous && <p>Tidigare {number.format(metric.previous.avg / metric.divisor)} {metric.unit}</p>}
                <small>{metric.recent?.days ?? 0} av {comparisonDays} dagar nu · {metric.previous?.days ?? 0} av {comparisonDays} tidigare</small>
                {metric.recent && <small>Senaste dag i perioden {day(metric.recent.latest.day)}</small>}
                {metric.difference === null && <small className="patient-summary-gap">{metric.stale ? "Mätning saknas de senaste sju avslutade dygnen" : "För få dagar för jämförelse"}</small>}
                <button type="button" className="text-button" onClick={() => onMetric(metric.kind)}>
                  <Activity size={14} aria-hidden="true" /> Visa {metric.title.toLocaleLowerCase("sv-SE")}
                </button>
              </li>
            ))}
          </ul>
          <p className="patient-summary-note">Jämförelsen använder avslutade dygn i svensk tid och kräver minst {minimumComparisonDays} dagar med data i varje period.</p>
        </>
      )}
      <div className="patient-summary-followup">
        <div>
          <h3>Provsvar utanför registrerad referens</h3>
          {labs.length > 0 ? (
            <ul>{labs.slice(0, 3).map(({ observation, record, key }) => (
              <li key={key}><strong>{observation.name}</strong> · {observation.value} {observation.unit} · {day(record.payload.sampledAt)} · {record.payload.source}</li>
            ))}</ul>
          ) : <p>{comparableResults
            ? "Inga värden utanför referens bland de senaste jämförbara provsvaren per analys under de senaste 30 dagarna."
            : "Inga aktuella publicerade provsvar med bedömbart referensintervall."}</p>}
          <button type="button" className="text-button" onClick={onLabs}>Visa blodprover <ArrowRight size={14} aria-hidden="true" />{labs.length > 3 && ` · ${labs.length} avvikelser`}</button>
        </div>
        <div>
          <h3>Att följa upp i samtalet</h3>
          {changes.length || labs.length ? (
            <ul>
              {changes.map((metric) => <li key={metric.kind}>{metric.question}</li>)}
              {!!labs.length && <li>Gå igenom avvikande provsvar med patienten och bedöm behovet av uppföljning utifrån provkällan och övriga fynd.</li>}
            </ul>
          ) : <p>Stäm av patientens egen upplevelse och om mätningarna speglar en vanlig vardag.</p>}
        </div>
      </div>
    </section>
  );
}
