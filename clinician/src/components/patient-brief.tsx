"use client";
import { ArrowRight, RefreshCw, Sparkles, Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AssistantAvatar } from "@/components/assistant-avatar";
import { useTypewriter } from "@/components/typewriter";
import type { ClinicalRecord, Patient } from "@/lib/model";
import { ageFromIdentity, buildPatientBrief, firstName, type BriefData, type BriefFocus } from "@/lib/patient-brief";
import "./assistant-hero.css";

const noLines: string[] = [];
const clock = (iso: string) => new Date(iso).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });

/**
 * The assistant in the patient's overview: on request it summarizes this one patient before a call, in the same
 * banner, voice and chips as the start page. The summary is built in the portal; nothing is sent to an AI service.
 */
export function PatientBrief({ patient, records, cached, summarize, onFocus }: {
  patient: Patient;
  records: ClinicalRecord[];
  /** The latest summary of this patient, kept while the journal is open, so another tab and back does not lose it. */
  cached: BriefData | null;
  summarize: (signal: AbortSignal) => Promise<BriefData>;
  onFocus: (focus: BriefFocus) => void;
}) {
  const id = useId();
  const [data, setData] = useState<BriefData | null>(cached);
  const [typed] = useState(cached !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [replay, setReplay] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const request = useRef<AbortController | null>(null);

  const brief = useMemo(() => (data ? buildPatientBrief({ patient, records, ...data }, new Date(data.at)) : null), [data, patient, records]);
  const { shown, typing, skip } = useTypewriter(brief?.lines ?? noLines, data !== null, replay, typed);
  useEffect(() => () => {
    request.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  async function assist() {
    if (busy) return;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const next = await summarize(controller.signal);
      if (controller.signal.aborted) return;
      setData(next);
      setReplay((value) => value + 1);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Sammanfattningen kunde inte göras.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function speak() {
    const synth = window.speechSynthesis;
    if (!synth || !brief) return;
    if (speaking) { synth.cancel(); setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance(`${brief.title}. ${brief.lines.join(" ")}`);
    u.lang = "sv-SE";
    u.rate = 1.02;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }

  const name = firstName(patient.display_name);
  const age = ageFromIdentity(patient.identity_label);
  const mood = busy ? "calm" : brief?.mood ?? "calm";
  return (
    <section className={`ai-hero is-compact mood-${mood}`} aria-label="Sammanfattning inför samtal">
      <div className="ai-aurora" aria-hidden="true"><i /><i /><i /></div>
      <div className="ai-stage">
        <AssistantAvatar mood={mood} talking={busy || typing || speaking} onPoke={assist} busy={busy} controls={id}
          label={`Sammanfatta ${name} inför samtalet`} />
      </div>
      <div className="ai-talk">
        <p className="ai-kicker">{brief?.subtitle ?? [patient.display_name, age === null ? null : `${age} år`].filter(Boolean).join(" · ")}</p>
        <h2>{brief?.title ?? `Inför samtalet med ${name}`}</h2>
        <div id={id} aria-busy={busy}>
          {busy ? (
            <p className="ai-intro" role="status"><RefreshCw size={14} className="ai-spin" aria-hidden="true" /> Går igenom journalen, mätvärdena och meddelandena…</p>
          ) : brief ? (
            <>
              <div className="ai-bubble" onClick={skip}>
                <div className="ai-sr-only" role="status">{brief.lines.join(" ")}</div>
                <div aria-hidden="true">
                  {shown.map((line, i) => (line ? <p key={i}>{line}{typing && i === shown.findLastIndex(Boolean) && <span className="ai-caret" />}</p> : null))}
                </div>
              </div>
              {brief.focus.length > 0 && (
                <div className="ai-focus" role="group" aria-label="Att gå igenom i samtalet">
                  <span className="ai-focus-label">Att gå igenom</span>
                  {brief.focus.map((f) => (
                    <button key={f.id} type="button" className={"ai-chip " + f.tone} onClick={() => onFocus(f)}>
                      {f.count !== undefined && <b>{f.count}</b>} {f.label} <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
              <div className="ai-tools">
                <button type="button" onClick={speak} aria-pressed={speaking}>
                  {speaking ? <VolumeX size={14} /> : <Volume2 size={14} />} {speaking ? "Tysta" : "Läs upp"}
                </button>
                <button type="button" onClick={assist}><RefreshCw size={14} /> Uppdatera</button>
                <span className="ai-note">Sammanfattat kl. {clock(data!.at)} från journalen, delade mätvärden, meddelanden och dina bokningar.</span>
              </div>
            </>
          ) : (
            <>
              <p className="ai-intro">Få en kort sammanfattning av provsvar, mätvärden, meddelanden och bokade möten inför samtalet.</p>
              <button type="button" className="ai-assist" aria-controls={id} onClick={assist}>
                <Sparkles size={16} /> Sammanfatta inför samtal
              </button>
            </>
          )}
        </div>
        {error && <p className="ai-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
