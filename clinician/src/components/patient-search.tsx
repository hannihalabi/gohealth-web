"use client";
import { Lock, Search } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { normalizeSearch, type Patient } from "@/lib/model";

type Result = { term: string; patients: Patient[]; error?: string };

export function PatientSearch({ inputRef, findPatients, isLocked, onOpen }: {
  inputRef: RefObject<HTMLInputElement | null>;
  findPatients: (term: string, signal: AbortSignal) => Promise<Patient[]>;
  isLocked: (patient: Patient) => boolean;
  onOpen: (patient: Patient) => void;
}) {
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState(false);
  const [active, setActive] = useState(-1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const term = normalizeSearch(query);
  const expanded = opened && term.length >= 2;

  useEffect(() => {
    if (!expanded) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const matches = await findPatients(term, request.signal);
        if (request.signal.aborted) return;
        const unique = [...new Map(matches.map((patient) => [patient.id, patient])).values()];
        setResult({ term, patients: unique });
      } catch {
        if (!request.signal.aborted) {
          setResult({ term, patients: [], error: "Sökningen kunde inte genomföras. Tryck Enter för att försöka igen." });
        }
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [attempt, expanded, findPatients, term]);

  const current = result?.term === term ? result : null;
  const matches = current?.patients ?? [];
  const activePatient = matches[active];

  function dismiss() {
    setOpened(false);
    setActive(-1);
    setResult(null);
  }

  function select(patient?: Patient) {
    if (!patient || isLocked(patient)) return;
    dismiss();
    setQuery("");
    inputRef.current?.blur();
    onOpen(patient);
  }

  return (
    <form className="admin-search clinical-search" role="search"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) dismiss(); }}
      onSubmit={(event) => {
        event.preventDefault();
        setOpened(true);
        if (current?.error) {
          setResult(null);
          // A new attempt uses the same search term, even if the input stays focused.
          setAttempt((value) => value + 1);
        } else if (expanded) {
          select(activePatient ?? matches.find((patient) => !isLocked(patient)));
        }
      }}>
      <Search size={16} aria-hidden="true" />
      <input ref={inputRef} role="combobox" aria-label="Sök patient" placeholder="Namn eller personnummer…"
        aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? "clinical-search-results" : undefined}
        aria-activedescendant={expanded && activePatient ? `clinical-search-option-${active}` : undefined}
        autoComplete="off" maxLength={120} value={query}
        onFocus={() => setOpened(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpened(true);
          setActive(-1);
          if (normalizeSearch(event.target.value) !== term) setResult(null);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && expanded) {
            event.preventDefault();
            dismiss();
          }
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && term.length >= 2) {
            event.preventDefault();
            setOpened(true);
            if (!expanded || !matches.length) return;
            const last = matches.length - 1;
            const next = event.key === "ArrowDown" ? (active >= last ? 0 : active + 1) : (active <= 0 ? last : active - 1);
            setActive(next);
            document.getElementById(`clinical-search-option-${next}`)?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <kbd>⌘K</kbd>
      {expanded && (
        <div className="clinical-search-popup">
          {!current ? <p role="status">Söker patienter…</p> : current.error ? (
            <p role="status">{current.error}</p>
          ) : !matches.length ? <p role="status">{/^\d{2,5}$/.test(term) ? "Ange minst sex siffror för att söka på personnummer." : "Inga patienter matchar sökningen."}</p> : null}
          <ul id="clinical-search-results" role="listbox" aria-label="Patientträffar" aria-busy={!current}>
            {matches.map((patient, index) => {
              const locked = isLocked(patient);
              return (
                <li key={patient.id} id={`clinical-search-option-${index}`} role="option" aria-selected={active === index}
                  aria-disabled={locked || undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => select(patient)}>
                  <span>
                    <strong>{patient.display_name}</strong>
                    {patient.identity_label && <small>{patient.identity_label}</small>}
                  </span>
                  {locked && <span className="clinical-search-locked"><Lock size={14} aria-hidden="true" /> Kräver tilldelning</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </form>
  );
}
