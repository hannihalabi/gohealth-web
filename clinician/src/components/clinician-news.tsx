"use client";
import { ExternalLink, Newspaper } from "lucide-react";
import { useEffect, useState } from "react";
import type { NewsSource } from "@/lib/news";
import "./clinician-home.css";

const dateFormatter = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });
const filters = [["all", "Alla"], ["fhm", "FHM"], ["lv", "Läkemedelsverket"], ["sos", "Socialstyrelsen"]] as const;

export function ClinicianNews() {
  const [news, setNews] = useState<NewsSource[] | null>(null);
  const [source, setSource] = useState<(typeof filters)[number][0]>("all");

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/news", { signal: request.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data: { sources: NewsSource[] }) => setNews(data.sources))
      .catch(() => { if (!request.signal.aborted) setNews([]); });
    return () => request.abort();
  }, []);

  const items = news
    ?.filter((feed) => source === "all" || feed.source === source)
    .flatMap((feed) => feed.items.map((item) => ({ ...item, source: feed.source, name: feed.name })))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, source === "all" ? 8 : 6);

  return (
    <section className="home-card clinician-news" aria-labelledby="clinician-news-title">
      <header>
        <span className="home-card-icon"><Newspaper size={18} aria-hidden="true" /></span>
        <div>
          <h1 id="clinician-news-title">Nyheter från myndigheter</h1>
          <p>Folkhälsomyndigheten, Läkemedelsverket och Socialstyrelsen</p>
        </div>
      </header>
      <div className="home-tabs" role="group" aria-label="Nyhetskälla">
        {filters.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={source === id} className={source === id ? "active" : ""} onClick={() => setSource(id)}>{label}</button>
        ))}
      </div>
      {!news ? <p className="home-empty" role="status">Hämtar nyheter…</p> : !items?.length ? (
        <p className="home-empty" role="status">{news.some((s) => s.ok) ? "Inga nyheter från den här källan just nu." : "Nyheterna kunde inte hämtas just nu."}</p>
      ) : (
        <ul className="home-news">
          {items.map((n) => (
            <li key={n.source + n.link + n.title}>
              <a href={n.link} target="_blank" rel="noopener noreferrer">
                <span className={"home-source " + n.source}>{n.name}</span>
                <strong>{n.title}</strong>
                <small>{n.date && dateFormatter.format(new Date(n.date))} <ExternalLink size={12} /></small>
              </a>
            </li>
          ))}
        </ul>
      )}
      {news?.some((s) => !s.ok) && <p className="home-foot">Kunde inte nå {news.filter((s) => !s.ok).map((s) => s.name).join(", ")}.</p>}
    </section>
  );
}
