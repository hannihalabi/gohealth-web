"use client";
import { ArrowLeft, Download, Eraser, FilePen, RefreshCw, Send, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from "react";
import {
  certificateFileName, checkCertificate, emailSchema, labelHeight, layout, page, placeArea, signatureArea,
  signaturePixels, templateById, templates, textStyle, todayInStockholm,
  type CertificateContext, type CertificateItem, type Template, type Values,
} from "@/lib/certificates";
import { roleName } from "@/lib/history";
import type { Patient } from "@/lib/model";
import "./certificates-view.css";

export type CertificateDrafts = Map<string, { values: Values; place: string }>;

async function post<T>(body: unknown): Promise<T> {
  const r = await fetch("/api/certificates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Intyget kunde inte hanteras.");
  return data;
}
function download(base64: string, fileName: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
const statusText = { sent: "Skickat", failed: "Inte skickat", sending: "Skickas" } as const;
const when = (iso: string) => new Date(iso).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Stockholm" });
/** Position on the A4 sheet, in the same points as the PDF. */
const at = (x: number, y: number, width?: number, height?: number): CSSProperties => ({
  left: `calc(var(--pt) * ${x})`,
  top: `calc(var(--pt) * ${y})`,
  ...(width ? { width: `calc(var(--pt) * ${width})` } : {}),
  ...(height ? { height: `calc(var(--pt) * ${height})` } : {}),
});

/** "Skriv intyg": choose a form, fill it in on the page, sign at the bottom and e-mail the PDF to the patient. */
export function CertificatesView({ patient, signer, clinic, demo, drafts }: {
  patient: Patient;
  signer: { name: string; role: string };
  clinic: string;
  demo: boolean;
  drafts: CertificateDrafts;
}) {
  const [context, setContext] = useState<CertificateContext | null>(demo ? {
    patient: { name: patient.display_name, identity: patient.identity_label, verified: patient.identity_verified },
    signer, clinic, email: null, items: [],
  } : null);
  const [template, setTemplate] = useState<Template | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resend, setResend] = useState<CertificateItem | null>(null);
  const [busy, setBusy] = useState(false);
  const demoFiles = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    const next = await post<CertificateContext>({ action: "context", patientId: patient.id });
    setContext(next);
    return next;
  }, [patient.id]);
  useEffect(() => {
    if (!demo) load().catch((e: Error) => setError(e.message));
  }, [demo, load]);

  async function open(item: CertificateItem) {
    setError("");
    try {
      const file = demo ? demoFiles.current.get(item.id)! : (await post<{ pdf: string }>({ action: "pdf", id: item.id })).pdf;
      download(file, certificateFileName(templateById(item.template)!, todayInStockholm(new Date(item.createdAt))));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function sendAgain(email: string) {
    if (!resend) return;
    setBusy(true);
    setError("");
    try {
      await post({ action: "retry", id: resend.id, email });
      setNotice(`Intyget har skickats till ${email}.`);
    } catch (e) {
      setError((e as Error).message);
    }
    setResend(null);
    setBusy(false);
    await load().catch(() => undefined);
  }

  if (!context) return (
    <section className="panel cert">
      {error ? <div className="alert error" role="alert">{error}</div> : <p className="cert-empty">Hämtar…</p>}
    </section>
  );
  if (template) return (
    <Sheet
      key={template.id}
      template={template}
      context={context}
      draftKey={`${patient.id}:${template.id}`}
      drafts={drafts}
      onClose={() => setTemplate(null)}
      onSend={async (input) => {
        if (demo) {
          const { renderCertificate } = await import("@/lib/certificate-pdf");
          const issued = todayInStockholm();
          demoFiles.current.set(input.id, toBase64(await renderCertificate({
            ...input, template, issued, patient: context.patient, signer: context.signer, clinic: context.clinic,
          })));
          const now = new Date().toISOString();
          setContext({ ...context, email: input.email, items: [{ id: input.id, template: template.id, title: template.name,
            recipient: input.email, status: "sent", signedBy: context.signer.name, createdAt: now, sentAt: now }, ...context.items] });
        } else {
          try {
            await post({ action: "send", patientId: patient.id, ...input, template: template.id });
          } catch (e) {
            // Saved but not delivered: leave the form and offer "Skicka igen" from the list.
            const next = await load().catch(() => null);
            if (!next?.items.some((item) => item.id === input.id)) throw e;
            drafts.delete(`${patient.id}:${template.id}`);
            setTemplate(null);
            setNotice("");
            setError((e as Error).message);
            return;
          }
          await load().catch(() => undefined);
        }
        drafts.delete(`${patient.id}:${template.id}`);
        setTemplate(null);
        setError("");
        setNotice(demo ? `Demoläge: inget mejl skickas. I skarpt läge hade intyget gått till ${input.email}.` : `Intyget har skickats till ${input.email}.`);
      }}
    />
  );
  return (
    <section className="panel cert">
      <div className="panel-heading">
        <div>
          <h2>Skriv intyg</h2>
          <p>Välj blankett, fyll i, signera längst ned och skicka till patientens e-post.</p>
        </div>
        <FilePen size={20} />
      </div>
      {error && <div className="alert error" role="alert">{error}</div>}
      {notice && <div className="alert success" role="status">{notice}</div>}
      {!context.patient.verified && (
        <div className="alert error">Kontokopplingen måste verifieras av administratören innan intyg kan skickas.</div>
      )}
      <div className="cert-forms">
        {templates.map((t) => {
          const allowed = (t.roles as readonly string[]).includes(context.signer.role);
          return (
            <button key={t.id} type="button" className="cert-form" disabled={!allowed || !context.patient.verified}
              onClick={() => { setNotice(""); setError(""); setTemplate(t); }}>
              <FilePen size={18} />
              <strong>{t.name}</strong>
              <small>{allowed ? t.description : `Signeras av ${t.roles.map((r) => roleName(r)?.toLowerCase()).join(" eller ")}.`}</small>
            </button>
          );
        })}
      </div>
      <h3 className="cert-h">Utfärdade intyg <span>({context.items.length})</span></h3>
      {context.items.length ? (
        <ul className="cert-list">
          {context.items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <small>{item.signedBy} · {when(item.createdAt)} · {item.recipient}</small>
              </div>
              <span className={`cert-status ${item.status}`}>{statusText[item.status]}</span>
              <button type="button" className="button secondary small" onClick={() => void open(item)}><Download size={14} /> PDF</button>
              {item.status !== "sent" && (
                <button type="button" className="button primary small" onClick={() => setResend(item)}><Send size={14} /> Skicka igen</button>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="cert-empty">Inga intyg har utfärdats ännu.</p>}
      {resend && (
        <EmailDialog title={resend.title} email={resend.recipient} patientName={context.patient.name} busy={busy}
          onClose={() => setResend(null)} onSubmit={(email) => void sendAgain(email)} />
      )}
    </section>
  );
}

type SendInput = { id: string; values: Values; place: string; signature: string; email: string };

function Sheet({ template, context, draftKey, drafts, onClose, onSend }: {
  template: Template;
  context: CertificateContext;
  draftKey: string;
  drafts: CertificateDrafts;
  onClose: () => void;
  onSend: (input: SendInput) => Promise<void>;
}) {
  const [values, setValues] = useState<Values>(() => drafts.get(draftKey)?.values ?? {});
  const [place, setPlace] = useState(() => drafts.get(draftKey)?.place ?? "");
  const [signature, setSignature] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // One id per filled-in form, so a double click or a retry can never issue it twice.
  const [id] = useState(() => crypto.randomUUID());
  const issued = todayInStockholm();
  useEffect(() => { drafts.set(draftKey, { values, place }); }, [drafts, draftKey, values, place]);
  const set = (key: string, value: string) => { setValues((v) => ({ ...v, [key]: value })); setError(""); };

  async function review(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      checkCertificate(template, values, place);
      if (!signature) throw new Error("Signera längst ned innan du skickar.");
      // Build the PDF once here, so text that does not fit is reported before anything is sent.
      const { renderCertificate } = await import("@/lib/certificate-pdf");
      await renderCertificate({ id, template, values, place, signature, issued, patient: context.patient, signer: context.signer, clinic: context.clinic });
      setConfirming(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function submit(email: string) {
    setBusy(true);
    try {
      await onSend({ id, values, place: place.trim(), signature, email });
    } catch (err) {
      setError((err as Error).message);
      setConfirming(false);
      setBusy(false);
    }
  }
  const right = page.width - page.margin;
  return (
    <form className="cert-editor" onSubmit={(e) => void review(e)} noValidate>
      <div className="cert-toolbar">
        <button type="button" className="button secondary" onClick={onClose}><ArrowLeft size={15} /> Alla blanketter</button>
        <span>{context.email ? <>Skickas till <strong>{context.email}</strong></> : "Ingen e-postadress registrerad. Du anger den när du skickar."}</span>
      </div>
      <div className="cert-scroll">
        <div className="cert-sheet">
          <div className="cert-page">
            <span className="cert-brand" style={at(page.margin, 38)}>GoHealth</span>
            <span className="cert-muted" style={at(page.margin, 58, 300)}>{context.clinic}</span>
            <span className="cert-muted cert-issued" style={at(right - 160, 42, 160)}>Utfärdat {issued}</span>
            <hr style={at(page.margin, 82, right - page.margin)} />
            <h2 style={at(page.margin, 96, right - page.margin)}>{template.title}</h2>
            <p className="cert-intro" style={at(page.margin, 121, right - page.margin)}>{template.intro}</p>
            <div className="cert-patient" style={at(page.margin, 150, right - page.margin, 44)} />
            <span className="cert-small" style={at(page.margin + 10, 156)}>Patient</span>
            <strong className="cert-name" style={at(page.margin + 10, 171, 300)}>{context.patient.name}</strong>
            <span className="cert-small" style={at(380, 156)}>Personnummer / identitet</span>
            <strong className="cert-name" style={at(380, 171)}>{context.patient.identity}</strong>

            {layout(template).map((box) => {
              const fieldId = `cert-${template.id}-${box.key}`;
              const position = at(box.x, box.y + labelHeight, box.width, box.height);
              return (
                <div key={box.key}>
                  <label className="cert-label" htmlFor={fieldId} style={at(box.x, box.y, box.width)}>
                    {box.label}{box.required && <em aria-hidden="true"> *</em>}
                  </label>
                  {box.type === "choice" ? (
                    <div className="cert-choice" role="radiogroup" aria-label={box.label} style={position}>
                      {box.options!.map((option, i) => (
                        <label key={option}>
                          <input id={i === 0 ? fieldId : undefined} type="radio" name={fieldId} checked={values[box.key] === option}
                            onChange={() => set(box.key, option)} />
                          {option}
                        </label>
                      ))}
                    </div>
                  ) : box.type === "textarea" ? (
                    <textarea id={fieldId} className="cert-input" style={position} maxLength={4000} required={box.required}
                      value={values[box.key] ?? ""} onChange={(e) => set(box.key, e.target.value)} />
                  ) : (
                    <input id={fieldId} className="cert-input" style={position} type={box.type} required={box.required}
                      maxLength={box.type === "text" ? 120 : undefined}
                      value={values[box.key] ?? ""} onChange={(e) => set(box.key, e.target.value)} />
                  )}
                </div>
              );
            })}

            <p className="cert-statement" style={at(page.margin, 623, right - page.margin)}>{template.statement}</p>
            <hr style={at(page.margin, 656, right - page.margin)} />
            <label className="cert-label" htmlFor="cert-place" style={at(placeArea.x, placeArea.y - labelHeight)}>Ort<em aria-hidden="true"> *</em></label>
            <input id="cert-place" className="cert-input" style={at(placeArea.x, placeArea.y, placeArea.width, placeArea.height)}
              maxLength={60} required value={place} onChange={(e) => { setPlace(e.target.value); setError(""); }} />
            <span className="cert-label" style={at(placeArea.x, 720)}>Datum för signering</span>
            <span className="cert-value" style={at(placeArea.x, 732)}>{issued}</span>
            <span className="cert-label" style={at(signatureArea.x, signatureArea.y - labelHeight)}>Underskrift<em aria-hidden="true"> *</em></span>
            <SignaturePad style={at(signatureArea.x, signatureArea.y, signatureArea.width, signatureArea.height)}
              onChange={(value) => { setSignature(value); setError(""); }} />
            <strong className="cert-signer" style={at(signatureArea.x, signatureArea.y + signatureArea.height + 5)}>{context.signer.name}</strong>
            <span className="cert-small" style={at(signatureArea.x, signatureArea.y + signatureArea.height + 19, signatureArea.width)}>
              {roleName(context.signer.role)}, {context.clinic}
            </span>
          </div>
        </div>
      </div>
      <div className="cert-send">
        {error && <div className="alert error" role="alert">{error}</div>}
        <button type="submit" className="button primary" disabled={busy}><Send size={16} /> Skicka</button>
      </div>
      {confirming && (
        <EmailDialog title={template.name} email={context.email ?? ""} patientName={context.patient.name} busy={busy}
          onClose={() => setConfirming(false)} onSubmit={(email) => void submit(email)} />
      )}
    </form>
  );
}

/** Draw with mouse, finger or pen. Reports a PNG once there is a real stroke, and "" when cleared. */
function SignaturePad({ style, onChange }: { style: CSSProperties; onChange: (png: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const drawn = useRef(0);
  const [signed, setSigned] = useState(false);
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - box.left) * (signaturePixels.width / box.width),
      y: (e.clientY - box.top) * (signaturePixels.height / box.height),
    };
  };
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const from = last.current, ctx = canvas.current?.getContext("2d");
    if (!from || !ctx) return;
    const to = point(e);
    ctx.strokeStyle = "#17142b";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    drawn.current += Math.hypot(to.x - from.x, to.y - from.y);
    last.current = to;
  }
  function stop() {
    if (!last.current) return;
    last.current = null;
    // A dot or an accidental tap is not a signature.
    if (drawn.current < 60) return;
    setSigned(true);
    onChange(canvas.current!.toDataURL("image/png"));
  }
  function clear() {
    canvas.current?.getContext("2d")?.clearRect(0, 0, signaturePixels.width, signaturePixels.height);
    drawn.current = 0;
    setSigned(false);
    onChange("");
  }
  return (
    <div className="cert-signature" style={style}>
      <canvas ref={canvas} width={signaturePixels.width} height={signaturePixels.height} aria-label="Signaturfält. Rita din underskrift."
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); last.current = point(e); }}
        onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} />
      {signed ? (
        <button type="button" onClick={clear}><Eraser size={12} /> Rensa</button>
      ) : <span>Signera här</span>}
    </div>
  );
}

/** Last step before sending: confirms the address, and asks for it when the patient has none. */
function EmailDialog({ title, email, patientName, busy, onClose, onSubmit }: {
  title: string;
  email: string;
  patientName: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (email: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(email);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // showModal focuses the close button; the address is what the clinician is here to check.
    dialog?.querySelector("input")?.focus();
    return () => dialog?.close();
  }, []);
  function submit() {
    const parsed = emailSchema.safeParse(value.trim());
    if (!parsed.success) return setError("Ange en giltig e-postadress.");
    onSubmit(parsed.data);
  }
  return (
    <dialog ref={ref} className="dialog" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <div className="dialog-heading">
        <h2>{email ? "Skicka intyget" : "E-postadress saknas"}</h2>
        <button type="button" className="icon-button" aria-label="Stäng" disabled={busy} onClick={onClose}><X size={20} /></button>
      </div>
      <p className="cert-dialog-text">
        {email
          ? <>{title} skickas som PDF till {patientName}. Kontrollera adressen.</>
          : <>{patientName} har ingen registrerad e-postadress. Ange den för att skicka {title.toLowerCase()}. Adressen sparas på patienten.</>}
      </p>
      <label className="cert-email">
        Patientens e-postadress
        <input type="email" autoComplete="off" value={value} disabled={busy}
          onChange={(e) => { setValue(e.target.value); setError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
      </label>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="cert-dialog-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Avbryt</button>
        <button type="button" className="button primary" disabled={busy} onClick={submit}>
          {busy ? <RefreshCw size={15} /> : <Send size={15} />} {busy ? "Skickar…" : "Skicka"}
        </button>
      </div>
    </dialog>
  );
}
