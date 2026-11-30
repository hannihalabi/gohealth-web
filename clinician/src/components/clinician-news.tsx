"use client";
import { ExternalLink, Newspaper } from "lucide-react";
import { useEffect, useState } from "react";
import type { NewsAgency, NewsSource } from "@/lib/news";
import "./clinician-home.css";

const dateFormatter = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", timeZone: "Europe/Stockholm" });

export function ClinicianNews({ agency }: { agency: NewsAgency }) {
  const [news, setNews] = useState<NewsSource[] | null>(null);

  useEffect(() => {
    const request = new AbortController();
    fetch("/api/news", { signal: request.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data: { sources: NewsSource[] }) => setNews(data.sources))
      .catch(() => { if (!request.signal.aborted) setNews([]); });
    return () => request.abort();
  }, []);

  const feed = news?.find((source) => source.source === agency.id);

  return (
    <section className="home-card clinician-news" id="clinician-news-panel" role="tabpanel"
      aria-labelledby={`clinician-news-tab-${agency.id}`} tabIndex={0}>
      <header>
        <span className="home-card-icon"><Newspaper size={18} aria-hidden="true" /></span>
        <div>
          <h1>Nyheter från {agency.name}</h1>
        </div>
      </header>
      {!news ? (
        <p className="home-empty" role="status">Hämtar nyheter…</p>
      ) : !feed?.ok ? (
        <p className="home-empty" role="status">Nyheterna från {agency.name} kunde inte hämtas just nu.</p>
      ) : !feed.items.length ? (
        <p className="home-empty" role="status">Inga nyheter från {agency.name} just nu.</p>
      ) : (
        <ul className="home-news">
          {feed.items.map((item) => (
            <li key={item.link + item.title}>
              <a href={item.link} target="_blank" rel="noopener noreferrer">
                <strong>{item.title}</strong>
                <small>{item.date && <time dateTime={item.date}>{dateFormatter.format(new Date(item.date))}</time>} <ExternalLink size={12} aria-hidden="true" /></small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
