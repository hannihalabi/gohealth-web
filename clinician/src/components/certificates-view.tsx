"use client";
import { ArrowLeft, Download, Eraser, FilePen, PenLine, RefreshCw, Send, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from "react";
import type { Box, CertificateForm, FormField } from "@/lib/certificate-form";
import type { Fit, Fitted } from "@/lib/certificate-pdf";
import {
  autoValue, certificateFileName, CertificateError, checkCertificate, emailSchema, signaturePixels, templateById,
  templates, todayInStockholm,
  type CertificateContext, type CertificateItem, type FieldSpec, type Template, type Values,
} from "@/lib/certificates";
import { roleName } from "@/lib/history";
import type { Patient } from "@/lib/model";
import "./certificates-view.css";

export type CertificateDrafts = Map<string, Values>;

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
/** Position on the page, in the same points as the PDF. */
const at = (box: Pick<Box, "x" | "y" | "width" | "height">): CSSProperties => ({
  left: `calc(var(--pt) * ${box.x})`, top: `calc(var(--pt) * ${box.y})`,
  width: `calc(var(--pt) * ${box.width})`, height: `calc(var(--pt) * ${box.height})`,
});
async function blankForm(template: Template) {
  const r = await fetch(`/certificates/${template.id}.pdf`);
  if (!r.ok) throw new Error("Blanketten kunde inte hämtas.");
  return new Uint8Array(await r.arrayBuffer());
}

/** The issuer's own details from the last certificate, kept in this browser. Never anything about a patient. */
const issuerKey = (signer: CertificateContext["signer"]) => `gohealth.certificate-issuer.${signer.name}`;
function remembered(signer: CertificateContext["signer"]): Values {
  try { return JSON.parse(localStorage.getItem(issuerKey(signer)) ?? "{}") as Values; } catch { return {}; }
}
function rememberIssuer(template: Template, values: Values, signer: CertificateContext["signer"]) {
  const next = remembered(signer);
  for (const field of template.fields) if (field.remember) next[field.remember] = values[field.key]?.trim() ?? "";
  try { localStorage.setItem(issuerKey(signer), JSON.stringify(next)); } catch { /* storage unavailable */ }
}
function startValues(template: Template, context: CertificateContext, patient: Patient): Values {
  const saved = remembered(context.signer);
  const suggestions = {
    role: roleName(context.signer.role) ?? "", clinic: context.clinic, phone: context.signer.phone ?? "", email: context.signer.email ?? "",
    patientContact: [patient.phone, patient.email].filter(Boolean).join(", "),
  };
  return Object.fromEntries(template.fields.flatMap((field) => {
    const value = (field.remember && saved[field.remember]) || (field.prefill && suggestions[field.prefill]);
    return value ? [[field.key, value]] : [];
  }));
}

/** "Skriv intyg": choose a form, fill it in on the page, sign at the bottom and e-mail the PDF to the patient. */
export function CertificatesView({ patient, signer, clinic, demo, drafts }: {
  patient: Patient;
  signer: CertificateContext["signer"];
  clinic: string;
  demo: boolean;
  drafts: CertificateDrafts;
}) {
  const [context, setContext] = useState<CertificateContext | null>(demo ? {
    patient: { name: patient.display_name, identity: patient.identity_label, verified: patient.identity_verified },
    signer, clinic, email: patient.email ?? null, items: [],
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
      patient={patient}
      draftKey={`${patient.id}:${template.id}`}
      drafts={drafts}
      onClose={() => setTemplate(null)}
      onSend={async (input) => {
        if (demo) {
          const { renderCertificate } = await import("@/lib/certificate-pdf");
          const issued = todayInStockholm();
          demoFiles.current.set(input.id, toBase64(await renderCertificate({
            ...input, template, issued, form: await blankForm(template), patient: context.patient, signer: context.signer,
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
          <p>Välj blankett, fyll i den, signera och skicka till patientens e-post.</p>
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

type SendInput = { id: string; values: Values; signature: string; email: string };

/** The form's own pages, with an input on every box. */
function Sheet({ template, context, patient, draftKey, drafts, onClose, onSend }: {
  template: Template;
  context: CertificateContext;
  patient: Patient;
  draftKey: string;
  drafts: CertificateDrafts;
  onClose: () => void;
  onSend: (input: SendInput) => Promise<void>;
}) {
  const [blank, setBlank] = useState<{ bytes: Uint8Array; form: CertificateForm; fit: Fit } | null>(null);
  const [values, setValues] = useState<Values>(() => drafts.get(draftKey) ?? startValues(template, context, patient));
  const [signature, setSignature] = useState("");
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // One id per filled-in form, so a double click or a retry can never issue it twice.
  const [id] = useState(() => crypto.randomUUID());
  const facts = { patient: context.patient, signer: context.signer, issued: todayInStockholm() };
  useEffect(() => { drafts.set(draftKey, values); }, [drafts, draftKey, values]);
  useEffect(() => {
    let active = true;
    Promise.all([blankForm(template), import("@/lib/certificate-pdf")])
      .then(async ([bytes, { openForm }]) => { const opened = await openForm(bytes); if (active) setBlank({ bytes, ...opened }); })
      .catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [template]);
  const set = (key: string, value: string) => { setValues((v) => ({ ...v, [key]: value })); setError(""); };

  async function review(e: FormEvent) {
    e.preventDefault();
    if (!blank) return;
    setError("");
    try {
      checkCertificate(template, values);
      if (!signature) {
        setSigning(true);
        throw new Error("Signera innan du skickar.");
      }
      // Build the PDF once here, so text that does not fit is reported before anything is sent.
      const { renderCertificate } = await import("@/lib/certificate-pdf");
      await renderCertificate({ id, template, form: blank.bytes, values, signature, ...facts });
      setConfirming(true);
    } catch (err) {
      setError((err as Error).message);
      const field = err instanceof CertificateError && err.field ? document.getElementById(`cert-${err.field}`) : null;
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
    }
  }
  async function submit(email: string) {
    setBusy(true);
    try {
      await onSend({ id, values, signature, email });
      rememberIssuer(template, values, context.signer);
    } catch (err) {
      setError((err as Error).message);
      setConfirming(false);
      setBusy(false);
    }
  }
  return (
    <form className="cert-editor" onSubmit={(e) => void review(e)} noValidate>
      <div className="cert-toolbar">
        <button type="button" className="button secondary" onClick={onClose}><ArrowLeft size={15} /> Alla blanketter</button>
        <span>{context.email ? <>Skickas till <strong>{context.email}</strong></> : "Ingen e-postadress registrerad. Du anger den när du skickar."}</span>
      </div>
      {!blank ? !error && <p className="cert-empty">Öppnar blanketten…</p> : (
        <div className="cert-scroll">
          <div className="cert-sheet">
            {blank.form.pages.map((page, index) => (
              <section key={index} className="cert-page" aria-label={`Sida ${index + 1} av ${blank.form.pages.length}`}
                style={{ aspectRatio: `${page.width} / ${page.height}`, "--pt": `calc(100cqw / ${page.width})` } as CSSProperties}>
                <svg viewBox={`0 0 ${page.width} ${page.height}`} aria-hidden="true">
                  {page.shapes.map((shape, i) => shape.kind === "path"
                    ? <path key={i} d={shape.d} fill={shape.fill ?? "none"} fillRule="evenodd" stroke={shape.stroke} strokeWidth={shape.width} />
                    : <text key={i} x={shape.x} y={shape.y} fontSize={shape.size} fontWeight={shape.bold ? 700 : 400} fill={shape.fill} xmlSpace="preserve">{shape.text}</text>)}
                </svg>
                {template.fields.map((spec) => {
                  const field = blank.form.fields.find((f) => f.name === spec.key && f.page === index);
                  return field && (
                    <CertificateInput key={spec.key} spec={spec} field={field} fit={blank.fit}
                      value={spec.auto ? autoValue(spec.auto, facts) : values[spec.key] ?? ""} onChange={(value) => set(spec.key, value)} />
                  );
                })}
                {blank.form.signature.page === index && (
                  <button type="button" className={"cert-sign" + (signature ? " is-signed" : "")} style={at(blank.form.signature)}
                    aria-label={signature ? "Underskriften är klar. Signera om." : "Signera"} onClick={() => setSigning(true)}>
                    {signature ? <><img src={signature} alt="" /><span>Signera om</span></> : <><PenLine size={15} /> Signera här</>}
                  </button>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
      <div className="cert-send">
        {error && <div className="alert error" role="alert">{error}</div>}
        <button type="submit" className="button primary" disabled={busy || !blank}><Send size={16} /> Skicka</button>
      </div>
      {signing && (
        <SignatureDialog name={context.signer.name} onClose={() => setSigning(false)}
          onSign={(png) => { setSignature(png); setSigning(false); setError(""); }} />
      )}
      {confirming && (
        <EmailDialog title={template.name} email={context.email ?? ""} patientName={context.patient.name} busy={busy}
          onClose={() => setConfirming(false)} onSubmit={(email) => void submit(email)} />
      )}
    </form>
  );
}

/** One box on the page. The text shrinks exactly as it will in the PDF, and says so when it is too long. */
function CertificateInput({ spec, field, fit, value, onChange }: {
  spec: FieldSpec;
  field: FormField;
  fit: Fit;
  value: string;
  onChange: (value: string) => void;
}) {
  let fitted: Fitted | null = null, problem = "";
  try {
    fitted = fit(value, field);
    if (!fitted) problem = "För lång text";
  } catch {
    problem = "Tecken som inte kan skrivas ut";
  }
  const shared = {
    id: `cert-${spec.key}`,
    "aria-label": spec.label,
    "aria-required": spec.required,
    "aria-invalid": !!problem,
    className: "cert-input" + (spec.auto ? " is-auto" : "") + (spec.required && !value ? " is-required" : "") + (problem ? " is-long" : ""),
    style: { ...at(field), fontSize: `calc(var(--pt) * ${fitted?.size ?? 7})` },
    value,
  };
  const edit = { ...shared, maxLength: field.maxLength ?? 4000, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <>
      {spec.auto ? <input {...shared} readOnly tabIndex={-1} title="Fylls i automatiskt" />
        : spec.type === "choice" ? (
          <select {...shared} onChange={edit.onChange}>
            <option value="" />
            {spec.options!.map((option) => <option key={option}>{option}</option>)}
          </select>
        ) : field.multiline ? <textarea {...edit} spellCheck />
          : <input {...edit} type={spec.type ?? "text"} autoComplete="off" />}
      {problem && (
        <span className="cert-problem" style={{ left: `calc(var(--pt) * ${field.x + field.width})`, top: `calc(var(--pt) * ${field.y})` }}>{problem}</span>
      )}
    </>
  );
}

/** Draw with mouse, finger or pen. Hands over a PNG cut to the strokes, so it fills the box on the form. */
function SignatureDialog({ name, onClose, onSign }: { name: string; onClose: () => void; onSign: (png: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const drawn = useRef(0);
  const [signed, setSigned] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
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
    ctx.lineWidth = 5;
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
    last.current = null;
    // A dot or an accidental tap is not a signature.
    if (drawn.current >= 60) setSigned(true);
  }
  function clear() {
    canvas.current?.getContext("2d")?.clearRect(0, 0, signaturePixels.width, signaturePixels.height);
    drawn.current = 0;
    setSigned(false);
  }
  function done() {
    const source = canvas.current!, { width, height } = signaturePixels;
    const alpha = source.getContext("2d")!.getImageData(0, 0, width, height).data;
    let x0: number = width, y0: number = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (alpha[(y * width + x) * 4 + 3]) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const cut = document.createElement("canvas");
    cut.width = x1 - x0 + 1;
    cut.height = y1 - y0 + 1;
    cut.getContext("2d")!.drawImage(source, -x0, -y0);
    onSign(cut.toDataURL("image/png"));
  }
  return (
    <dialog ref={dialog} className="dialog" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog-heading">
        <h2>Signera intyget</h2>
        <button type="button" className="icon-button" aria-label="Stäng" onClick={onClose}><X size={20} /></button>
      </div>
      <p className="cert-dialog-text">Rita din underskrift med mus, finger eller penna.</p>
      <div className="cert-signature">
        <canvas ref={canvas} width={signaturePixels.width} height={signaturePixels.height} aria-label="Signaturfält. Rita din underskrift."
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); last.current = point(e); }}
          onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} />
        <span>{name}</span>
      </div>
      <div className="cert-dialog-actions">
        <button type="button" className="button secondary" onClick={clear}><Eraser size={15} /> Rensa</button>
        <button type="button" className="button primary" disabled={!signed} onClick={done}>Använd underskriften</button>
      </div>
    </dialog>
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
