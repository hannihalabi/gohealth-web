"use client";
import { AlertCircle, ArrowRight, Minus, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { AssistantAvatar } from "@/components/assistant-avatar";
import type { ClinicalRecord } from "@/lib/model";
import { comparisonDays, minimumComparisonDays, patientTrends, recentLabSummary, type SummaryTone } from "@/lib/patient-summary";
import type { TrendResponse } from "@/lib/vitals-trend";
import "./patient-summary.css";

const formatDay = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });
const day = (value: string) => formatDay.format(new Date(value));
const number = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });

type Metric = ReturnType<typeof patientTrends>["metrics"][number];

/** A trend line drawn from the raw daily values; decorative, so it is hidden from assistive tech. */
function Sparkline({ values, tone }: { values: number[]; tone: SummaryTone }) {
  if (values.length < 2) return <div className="ps-spark ps-spark-empty" aria-hidden="true" />;
  const min = Math.min(...values), max = Math.max(...values);
  const span = Math.max(max - min, 1e-6);
  const points = values.map((v, i) => [
    (i / (values.length - 1)) * 100,
    18 - ((v - min) / span) * 16,
  ] as const);
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,18 ${line} 100,18`;
  return (
    <svg viewBox="0 0 100 18" preserveAspectRatio="none" className={"ps-spark ps-tone-" + (tone ?? "steady")} aria-hidden="true">
      <polygon points={area} className="ps-spark-fill" />
      <polyline points={line} className="ps-spark-line" />
    </svg>
  );
}

function ToneIcon({ tone }: { tone: SummaryTone }) {
  if (tone === "good") return <TrendingUp size={13} aria-hidden="true" />;
  if (tone === "watch") return <TrendingDown size={13} aria-hidden="true" />;
  if (tone === "steady") return <Minus size={13} aria-hidden="true" />;
  return null;
}

function MetricTile({ metric, onOpen }: { metric: Metric; onOpen: () => void }) {
  const tone = metric.tone;
  const empty = metric.difference === null;
  return (
    <button type="button" className={"ps-tile" + (tone ? ` ps-tone-${tone}` : " ps-tone-empty")} onClick={onOpen}>
      <span className="ps-tile-top">
        <span className="ps-tile-title">{metric.title}</span>
        {!empty && (
          <span className="ps-delta">
            <ToneIcon tone={tone} />
            {Math.abs(metric.difference!)} {metric.unit}
          </span>
        )}
      </span>
      {metric.recent ? (
        <strong className="ps-tile-value">
          {number.format(metric.recent.avg / metric.divisor)} <small>{metric.unit}</small>
        </strong>
      ) : (
        <strong className="ps-tile-value ps-muted">—</strong>
      )}
      {empty ? (
        <span className="ps-tile-hint">{metric.stale ? "Ingen mätning senaste veckan" : "För kort mätperiod ännu"}</span>
      ) : (
        <Sparkline values={metric.sparkline} tone={tone} />
      )}
    </button>
  );
}

export function PatientSummary({ records, load, onRefresh, onMetric, onLabs, onSharedCount }: {
  records: ClinicalRecord[];
  load: (signal: AbortSignal) => Promise<TrendResponse>;
  onRefresh: () => Promise<void>;
  onMetric: (kind: string) => void;
  onLabs: () => void;
  /** How many measurement kinds were actually reviewed, once known — the stat tile below reuses this count. */
  onSharedCount?: (count: number) => void;
}) {
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [poke, setPoke] = useState(0);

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
          setError("Sammanfattningen kunde inte uppdateras.");
        }
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    })();
    return () => request.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, onRefresh, version]);

  const { priorStart, priorEnd, recentStart, recentEnd, metrics, sharedCount } = patientTrends(trend?.series ?? []);
  const changes = metrics.filter((metric) => metric.difference !== null && metric.tone !== "steady");
  const { deviations: labs, comparableResults } = recentLabSummary(records);
  useEffect(() => {
    if (trend) onSharedCount?.(sharedCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trend, sharedCount]);
  const refresh = () => {
    setPoke((p) => p + 1);
    setVersion((v) => v + 1);
  };

  return (
    <section className="panel ps" aria-labelledby="ps-title" aria-busy={loading}>
      <header className="ps-head">
        <span className="ps-avatar">
          <AssistantAvatar mood={loading ? "busy" : labs.length ? "alert" : "calm"} talking={loading} onPoke={refresh} />
        </span>
        <div className="ps-head-text">
          <h2 id="ps-title">Patientassistenten</h2>
          <p title={`Jämförelsen kräver minst ${minimumComparisonDays} dagar med data i varje period.`}>
            {day(recentStart)}–{day(recentEnd)} jämfört med {day(priorStart)}–{day(priorEnd)}
            {trend && !loading && (
              <> · Granskar {sharedCount ? `alla ${sharedCount} delade mätkategorier` : "inga delade mätvärden ännu"}</>
            )}
          </p>
        </div>
        <button type="button" className="ps-refresh" onClick={refresh} disabled={loading}
          aria-label="Uppdatera sammanfattning" title="Uppdatera sammanfattning">
          <RefreshCw size={15} className={loading ? "ps-spin" : undefined} aria-hidden="true" />
        </button>
      </header>

      {error && (
        <p className="ps-error" role="alert">
          {error} <button type="button" onClick={refresh}>Försök igen</button>
        </p>
      )}

      {loading && !trend ? (
        <div className="ps-tiles">
          {[0, 1, 2].map((i) => <div key={i} className="ps-tile ps-tile-skeleton" aria-hidden="true" />)}
        </div>
      ) : metrics.length ? (
        <div className="ps-tiles">
          {metrics.map((metric) => (
            <MetricTile key={metric.kind} metric={metric} onOpen={() => onMetric(metric.kind)} />
          ))}
        </div>
      ) : (
        !error && <p className="ps-muted-line ps-no-metrics">Inga mätvärden delade med mottagningen ännu.</p>
      )}

      <div className="ps-split">
        <div className="ps-labs">
          <div className="ps-row-head">
            <h3>
              Blodprov utanför referens
              {labs.length > 0 && <span className="ps-count">{labs.length}</span>}
            </h3>
            <button type="button" className="ps-link" onClick={onLabs}>
              Alla provsvar <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          {labs.length > 0 ? (
            <ul className="ps-chips">
              {labs.slice(0, 4).map(({ observation, key }) => (
                <li key={key} className="ps-chip">
                  <AlertCircle size={11} aria-hidden="true" />
                  {observation.name} <b>{observation.value} {observation.unit}</b>
                </li>
              ))}
              {labs.length > 4 && <li className="ps-chip ps-chip-more">+{labs.length - 4}</li>}
            </ul>
          ) : (
            <p className="ps-muted-line">
              {comparableResults ? "Alla jämförbara provsvar ligger inom referens." : "Inga bedömbara provsvar senaste 30 dagarna."}
            </p>
          )}
        </div>

        <div className="ps-talk">
          <h3>Till samtalet</h3>
          {changes.length || labs.length ? (
            <ul>
              {changes.slice(0, 3).map((metric) => <li key={metric.kind}>{metric.question}</li>)}
              {!!labs.length && <li>Gå igenom avvikande provsvar och bedöm uppföljning.</li>}
            </ul>
          ) : (
            <p className="ps-muted-line">Stäm av hur patienten själv upplever måendet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
