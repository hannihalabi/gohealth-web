"use client";
import { VitalsWorkspace, type VitalRange } from "@/components/vitals-workspace";
import { PatientOverview } from "@/components/patient-overview";
import { overviewTrendDays } from "@/lib/patient-overview";
import type { BriefData, BriefMeeting } from "@/lib/patient-brief";
import { stockholmDate } from "@/lib/booking";
import { rowsFromVitals } from "@/lib/vitals-trend";
import { ClinicianHome } from "@/components/clinician-home";
import { ClinicianNews } from "@/components/clinician-news";
import { newsSources, type NewsAgency } from "@/lib/news";
import { ConsultDialog } from "@/components/consult-dialog";
import { PatientMessages } from "@/components/patient-messages";
import { InboxView, type InboxFilter } from "@/components/inbox-view";
import { CalendarView } from "@/components/calendar-view";
import { ColleaguesView } from "@/components/colleagues-view";
import { PatientHistory } from "@/components/patient-history";
import { CertificatesView, type CertificateDrafts } from "@/components/certificates-view";
import { PatientSearch } from "@/components/patient-search";
import { RailControls, useRail } from "@/components/rail";
import { RoleBadge } from "@/components/role-badge";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Check,
  CalendarDays,
  ClipboardCheck,
  CheckCircle2,
  RefreshCw,
  ClipboardList,
  Contact,
  Download,
  FileCheck2,
  FilePen,
  FlaskConical,
  Heart,
  History,
  ImageIcon,
  Inbox,
  LayoutDashboard,
  Lock,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  MessageSquareText,
  Newspaper,
  MessagesSquare,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  Syringe,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import {
  catalog,
  ClinicalDateError,
  directoryCount,
  directoryLimit,
  displayStatus,
  normalizeSearch,
  parseLocalDateTime,
  validatePayload,
  validEmail,
  validPhone,
  type ClinicalRecord,
  type Kind,
  type Observation,
  type Patient,
  type PatientDetail,
  type Payload,
  type Vital,
  vitalKinds,
  vitalPageSize,
} from "@/lib/model";
import { demoDetail, demoHome, demoOtherPatients, demoPatients, demoPublish } from "@/lib/demo";
import { AdministrationWorkspace } from "@/components/administration";
import { PresetField } from "@/components/preset-field";
import { ImagingWorkspace } from "@/components/imaging-workspace";
import { LabRange } from "@/components/lab-range";
import { LabBody } from "@/components/lab-body";
import { AttestationGrid, type PendingItem } from "@/components/attestation-grid";
import "./shell.css";
import "./portal-grid.css";
import "./lab-records.css";
import {
  imagingBodyParts,
  qualitativeLabResults,
  registrationSources,
  registrationTitles,
  vaccinationLocations,
  vaccineChoices,
  vaccineDoseChoices,
} from "@/lib/registration-options";
import { portalSessionReady, type PortalSession as Session } from "@/lib/administration";
import { localPortalLinks, type PortalLinks } from "@/lib/portal-origins";
import { CT_ARCHIVE_MAX_BYTES } from "@/lib/ct-archive";
import { CtArchiveRequestError, ctArchiveRequest, uploadCtArchive, type CtArchiveUpload } from "@/lib/ct-archive-upload";
const tabs = [
  ["overview", "Översikt", LayoutDashboard],
  ["lab", "Blodprover", FlaskConical],
  ["imaging", "Bilddiagnostik", ImageIcon],
  ["vaccination", "Vaccinationer", Syringe],
  ["vitals", "Vitalparametrar", Activity],
  ["messages", "Meddelanden", MessageSquareText],
  ["certificates", "Skriv intyg", FilePen],
  ["history", "Historik", History],
] as const;
type Tab = (typeof tabs)[number][0];
const portalViews = ["home", "inbox", "calendar", "patients", "all", "attest", "colleagues", "news"] as const;
type View = (typeof portalViews)[number];
type PortalRoute = {
  view: View;
  patientId: string | null;
  tab: Tab;
  metric: string | null;
  range: VitalRange;
  agency: NewsAgency;
  calendarWeek: string | null;
  inboxFilter: InboxFilter;
  conversationId: string | null;
};
type PortalHistoryEntry = { route: PortalRoute; scroll: number };
type PortalHistory = { key: string; current: number; next: number; entries: Map<number, PortalHistoryEntry> };
const portalHome: PortalRoute = {
  view: "home", patientId: null, tab: "overview", metric: null, range: 30, agency: newsSources[0],
  calendarWeek: null, inboxFilter: "waiting", conversationId: null,
};

function readPortalHistory(storageKey: string, accountId: string): PortalHistory | null {
  try {
    const state = window.history.state;
    const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null");
    if (!saved || saved.accountId !== accountId || typeof state?.clinicianHistory !== "string"
      || state.clinicianHistory !== saved.key || !Number.isSafeInteger(state.entry)
      || !Number.isSafeInteger(saved.next) || !Array.isArray(saved.entries)) return null;
    const entries = new Map<number, PortalHistoryEntry>();
    for (const [index, entry] of saved.entries) {
      const route = entry?.route;
      if (!Number.isSafeInteger(index) || index < 0 || index >= saved.next || !Number.isFinite(entry?.scroll)
        || !route || !portalViews.includes(route.view) || !tabs.some(([tab]) => tab === route.tab)
        || ![7, 30, 90, 365, "all"].includes(route.range)
        || !["waiting", "mine", "all", "archived"].includes(route.inboxFilter)
        || ![route.patientId, route.conversationId, route.metric].every((value) => value === null || typeof value === "string")
        || !(route.calendarWeek === null || (typeof route.calendarWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(route.calendarWeek)
          && Number.isFinite(Date.parse(route.calendarWeek))))) return null;
      const agency = newsSources.find((source) => source.id === route.agency);
      if (!agency) return null;
      entries.set(index, { route: { ...route, agency }, scroll: Math.max(0, entry.scroll) });
    }
    return entries.has(state.entry) ? { key: saved.key, current: state.entry, next: saved.next, entries } : null;
  } catch {
    return null;
  }
}

function savePortalHistory(storageKey: string, accountId: string | undefined, history: PortalHistory) {
  if (!accountId) return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({
      key: history.key, accountId, next: history.next,
      entries: [...history.entries].map(([index, { route, scroll }]) => [index, { route: { ...route, agency: route.agency.id }, scroll }]),
    }));
  } catch {
    // In-memory navigation still works if browser storage is unavailable.
  }
}

function clearPortalHistory(storageKey: string) {
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Browser storage may be disabled.
  }
}
const date = (value: string) =>
  new Date(value).toLocaleDateString("sv-SE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const timestamp = (value: string) =>
  new Date(value).toLocaleString("sv-SE", {
    dateStyle: "short",
    timeStyle: "short",
  });
/** A kept summary is shown again for a quarter of an hour; after that the clinician asks for a new one. */
function freshBrief(data: BriefData | undefined) {
  return data && Date.now() - Date.parse(data.at) < 15 * 60000 ? data : null;
}
async function api(path: string, body?: unknown, signal?: AbortSignal) {
  const r = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Tjänsten kunde inte nås.");
  return data;
}

const patientLocked = (patient: Patient) => patient.can_open === undefined ? patient.assigned_to_me === false : !patient.can_open;

async function findPatients(query: string, everyone: boolean, demo: boolean, signal?: AbortSignal): Promise<Patient[]> {
  const normalized = normalizeSearch(query);
  if (!demo) return api("clinical", { action: everyone ? "directory" : "list", query: normalized }, signal);
  const patients = everyone ? [...demoPatients, ...demoOtherPatients] : demoPatients;
  return patients.filter((patient) =>
    `${patient.display_name} ${patient.identity_label}`.toLowerCase().includes(normalized.toLowerCase()),
  );
}

export function Portal({
  demo,
  administration = false,
  links = localPortalLinks,
}: {
  demo: boolean;
  administration?: boolean;
  links?: PortalLinks;
}) {
  const [session, setSession] = useState<Session | null>(
    demo
      ? {
          staff: true,
          clinical: true,
          admin: true,
          userId: "10000000-0000-4000-8000-000000000010",
          organizations: [
            {
              id: "30000000-0000-4000-8000-000000000010",
              name: "GoHealth · testmottagning",
            },
          ],
          aal: "aal2",
          name: "Sofia · testadministratör",
          role: "doctor",
          email: "sofia@example.invalid",
        }
      : null,
  );
  const [checking, setChecking] = useState(!demo),
    // Both lists are always unfiltered, so their counts never change with the filter. Null until fetched.
    [patients, setPatients] = useState<Patient[] | null>(demo ? demoPatients : null),
    [allPatients, setAllPatients] = useState<Patient[] | null>(null),
    [filtered, setFiltered] = useState<{ view: View; patients: Patient[] } | null>(null),
    [listsLoading, setListsLoading] = useState(0),
    [query, setQuery] = useState(""),
    [detail, setDetail] = useState<PatientDetail | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [editor, setEditor] = useState<{
      kind: Kind;
      record?: ClinicalRecord;
      correction?: boolean;
    } | null>(null),
    [publishing, setPublishing] = useState<ClinicalRecord | null>(null);
  const rail = useRail("gohealth.rail.clinical");
  const [inboxWaiting, setInboxWaiting] = useState(demo ? 1 : 0),
    [messageCount, setMessageCount] = useState<number | null>(null),
    [consulting, setConsulting] = useState(false),
    [attest, setAttest] = useState<PendingItem[] | null>(null),
    [attestError, setAttestError] = useState(""),
    [attestLoading, setAttestLoading] = useState(false),
    [demoTick, setDemoTick] = useState(0),
    [review, setReview] = useState<{ patientId: string; recordId: string; kind: Kind } | null>(null);
  const [route, setRoute] = useState(portalHome);
  const { view, tab, agency: newsAgency } = route;
  const routeRef = useRef(portalHome);
  const historyRef = useRef<PortalHistory | null>(null);
  const restoreScroll = useRef<number | null>(null);
  const storageKey = demo ? "gohealth.demo.navigation.v1" : "gohealth.clinical.navigation.v1";
  const searchRef = useRef<HTMLInputElement>(null);
  const findDirectoryPatients = useCallback((term: string, signal: AbortSignal) =>
    findPatients(term, true, demo, signal), [demo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    const close = (e: Event) => {
      const menu = document.querySelector<HTMLDetailsElement>(".admin-user");
      if (!menu?.open) return;
      if (e.type === "click" ? !menu.contains(e.target as Node) : (e as KeyboardEvent).key === "Escape")
        menu.open = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", close);
    window.addEventListener("click", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", close);
      window.removeEventListener("click", close);
    };
  }, []);
  // Unsent certificate texts survive a tab switch. Memory only, and cleared at logout.
  const certificateDrafts = useRef<CertificateDrafts>(new Map());
  /** The latest summary before a call, per patient, while the session lasts. */
  const briefCache = useRef(new Map<string, BriefData>());
  const demoCache = useRef(new Map<string, PatientDetail>()),
    requestId = useRef(0),
    attestRequest = useRef(0),
    // One order per list: a newer request for one list must never discard the answer for another.
    listRequests = useRef({ mine: 0, all: 0, filter: 0 });
  const clinicalReady = !checking && !!session && portalSessionReady(session) && session.clinical !== false && !administration;
  useEffect(() => {
    if (demo) return;
    let active = true;
    api("auth")
      .then((value) => {
        if (active) setSession(value);
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [demo]);
  const loadList = useCallback(async (scope: "mine" | "all", silent = false) => {
    const token = ++listRequests.current[scope];
    if (!silent) setListsLoading((n) => n + 1);
    try {
      const value = await findPatients("", scope === "all", demo);
      if (token === listRequests.current[scope]) (scope === "all" ? setAllPatients : setPatients)(value);
    } catch (e) {
      if (!silent && token === listRequests.current[scope]) setError((e as Error).message);
    } finally {
      if (!silent) setListsLoading((n) => n - 1);
    }
  }, [demo]);
  useEffect(() => {
    if (demo || !clinicalReady) return;
    const requests = listRequests.current;
    void loadList("mine");
    // An assignment changed in the administration portal shows up without a new login.
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void loadList("mine", true);
      if (routeRef.current.view === "all") void loadList("all", true);
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      requests.mine++;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [demo, clinicalReady, session, loadList]);
  // Everything that belongs to the signed-in person leaves the screen and memory with the session.
  const clearSession = useCallback(() => {
    certificateDrafts.current.clear();
    briefCache.current.clear();
    clearPortalHistory(storageKey);
    requestId.current++;
    attestRequest.current++;
    listRequests.current.mine++;
    listRequests.current.all++;
    listRequests.current.filter++;
    setSession(null);
    setPatients(null);
    setAllPatients(null);
    setFiltered(null);
    setQuery("");
    setAttest(null);
    setAttestError("");
    setAttestLoading(false);
    setInboxWaiting(0);
    setMessageCount(null);
    setDetail(null);
    setEditor(null);
    setPublishing(null);
    setReview(null);
    setConsulting(false);
    setEditingContact(false);
    setChangingPassword(false);
    setBusy(false);
  }, [storageKey]);
  useEffect(() => {
    if (!session || !portalSessionReady(session)) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => {
          if (!demo) {
            void api("auth", { action: "logout" });
            clearSession();
            setNotice("Sessionen avslutades efter 15 minuters inaktivitet.");
          }
        },
        15 * 60 * 1000,
      );
    };
    reset();
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [demo, session, clearSession]);
  const clearFilter = useCallback(() => {
    listRequests.current.filter++;
    setQuery("");
    setFiltered(null);
  }, []);
  async function filterPatients(e: FormEvent) {
    e.preventDefault();
    const everyone = view === "all";
    if (!normalizeSearch(query)) {
      clearFilter();
      void loadList(everyone ? "all" : "mine");
      return;
    }
    const token = ++listRequests.current.filter;
    setError("");
    setListsLoading((n) => n + 1);
    try {
      const matches = await findPatients(query, everyone, demo);
      if (token === listRequests.current.filter) setFiltered({ view, patients: matches });
    } catch (e) {
      if (token === listRequests.current.filter) setError((e as Error).message);
    } finally {
      setListsLoading((n) => n - 1);
    }
  }
  useEffect(() => {
    clearFilter();
    if (view === "all" && clinicalReady) void loadList("all");
  }, [view, clinicalReady, clearFilter, loadList]);
  const loadAttest = useCallback(async () => {
    if (!clinicalReady || !session) return;
    const token = ++attestRequest.current;
    setAttestLoading(true);
    try {
      if (demo) {
        const drafts = demoPatients.flatMap((p) =>
          (demoCache.current.get(p.id) || demoDetail(p)).records
            .filter((r) => r.status === "draft" && !r.superseded_at)
            .map((r): PendingItem => ({
              id: r.id,
              patient_id: p.id,
              display_name: p.display_name,
              identity_label: p.identity_label,
              identity_verified: p.identity_verified,
              kind: r.kind,
              version: r.version,
              revision: r.revision,
              is_correction: !!r.replaces_id,
              created_at: r.created_at,
              created_by_name: session.name,
              payload: r.payload,
            })),
        );
        setAttest(drafts);
      } else {
        const items = await api("clinical", { action: "attestations" });
        if (token !== attestRequest.current) return;
        setAttest(items);
      }
      setAttestError("");
    } catch (e) {
      if (token === attestRequest.current) setAttestError((e as Error).message);
    } finally {
      if (token === attestRequest.current) setAttestLoading(false);
    }
  }, [demo, session, clinicalReady]);
  useEffect(() => {
    // Inbox badge: the cheap unaudited check, every 15 s while the page is visible.
    if (demo || !clinicalReady) return;
    let active = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await api("clinical", { action: "inbox", op: "poll" });
        if (active) setInboxWaiting(r.waiting ?? 0);
      } catch {
        // Retried on the next tick.
      }
    };
    void check();
    const timer = setInterval(() => void check(), 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [demo, session, clinicalReady]);
  useEffect(() => {
    void loadAttest();
    const refresh = () => void loadAttest();
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 60000);
    return () => {
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, [loadAttest, demoTick]);
  useEffect(() => {
    // Opening an item from the queue: jump to its tab and, for doctors, straight into review.
    if (!review || !detail || detail.patient.id !== review.patientId) return;
    const record = detail.records.find((r) => r.id === review.recordId);
    if (record && record.status === "draft" && session?.role === "doctor") setPublishing(record);
    setReview(null);
  }, [review, detail, session]);
  const loadPatient = useCallback(async (patientId: string) => {
    const token = ++requestId.current;
    setDetail(null);
    setMessageCount(demo ? 2 : null);
    // This count does not mark the conversation as read.
    if (!demo)
      void api("clinical", { action: "messages", op: "poll", patientId })
        .then((r) => { if (token === requestId.current) setMessageCount(typeof r?.count === "number" ? r.count : null); })
        .catch(() => undefined);
    setError("");
    setBusy(true);
    try {
      const fixture = demo ? [...demoPatients, ...demoOtherPatients].find((patient) => patient.id === patientId) : undefined;
      const data = demo
        ? demoCache.current.get(patientId) ?? (fixture ? demoDetail(fixture) : null)
        : await api("clinical", { action: "patient", patientId });
      if (token === requestId.current) setDetail(data);
    } catch (e) {
      if (token === requestId.current) setError((e as Error).message);
    } finally {
      if (token === requestId.current) setBusy(false);
    }
  }, [demo]);

  const applyRoute = useCallback((next: PortalRoute) => {
    const before = routeRef.current;
    routeRef.current = next;
    setRoute(next);
    if (before.patientId === next.patientId) return;
    setEditor(null);
    setPublishing(null);
    setConsulting(false);
    if (next.patientId) {
      void loadPatient(next.patientId);
    } else {
      requestId.current++;
      setDetail(null);
      setBusy(false);
      setError("");
    }
  }, [loadPatient]);

  const historyEnabled = clinicalReady;
  const accountId = session?.userId;
  useEffect(() => { certificateDrafts.current.clear(); }, [accountId]);

  useEffect(() => {
    if (!historyEnabled) {
      if (!checking && !administration) clearPortalHistory(storageKey);
      return;
    }
    const restored = accountId ? readPortalHistory(storageKey, accountId) : null;
    const history: PortalHistory = restored ?? {
      key: window.crypto.randomUUID(), current: 0, next: 1,
      entries: new Map([[0, { route: routeRef.current, scroll: window.scrollY }]]),
    };
    historyRef.current = history;
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    if (restored) {
      const entry = history.entries.get(history.current)!;
      restoreScroll.current = entry.scroll;
      applyRoute(entry.route);
    } else {
      window.history.replaceState({ clinicianHistory: history.key, entry: 0 }, "");
      savePortalHistory(storageKey, accountId, history);
    }
    const rememberScroll = () => {
      const previous = history.entries.get(history.current);
      if (previous && restoreScroll.current === null) previous.scroll = window.scrollY;
    };
    const persist = () => {
      rememberScroll();
      savePortalHistory(storageKey, accountId, history);
    };
    const pop = (event: PopStateEvent) => {
      if (event.state?.clinicianHistory !== history.key) return;
      const entry = history.entries.get(event.state.entry);
      if (!entry) return;
      rememberScroll();
      history.current = event.state.entry;
      restoreScroll.current = entry.scroll;
      setEditor(null);
      setPublishing(null);
      setConsulting(false);
      setReview(null);
      setNotice("");
      applyRoute(entry.route);
      savePortalHistory(storageKey, accountId, history);
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("pagehide", persist);
      window.history.scrollRestoration = restoration;
      historyRef.current = null;
      restoreScroll.current = null;
      routeRef.current = portalHome;
      requestId.current++;
      setDetail(null);
      setBusy(false);
      setRoute(portalHome);
    };
  }, [accountId, administration, applyRoute, checking, historyEnabled, storageKey]);

  useLayoutEffect(() => {
    const scroll = restoreScroll.current;
    if (scroll === null || (route.patientId && detail?.patient.id !== route.patientId && busy)) return;
    restoreScroll.current = null;
    window.scrollTo({ top: scroll, behavior: "instant" });
    if (window.scrollY >= scroll - 1) return;
    const main = document.querySelector("main.content");
    if (!main) return;
    const observer = new ResizeObserver(() => {
      window.scrollTo({ top: scroll, behavior: "instant" });
      if (window.scrollY >= scroll - 1) stop();
    });
    const timer = window.setTimeout(stop, 2500);
    function stop() {
      observer.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    }
    observer.observe(main);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    return stop;
  }, [route, detail?.patient.id, busy]);

  function navigate(changes: Partial<PortalRoute>, replace = false) {
    const before = routeRef.current;
    const next = { ...before, ...changes };
    if (next.view === before.view && next.patientId === before.patientId && next.tab === before.tab
      && next.metric === before.metric && next.range === before.range && next.agency === before.agency
      && next.calendarWeek === before.calendarWeek && next.inboxFilter === before.inboxFilter
      && next.conversationId === before.conversationId) return;
    const history = historyRef.current;
    if (history) {
      const previous = history.entries.get(history.current);
      if (previous) previous.scroll = window.scrollY;
      const entry = replace ? history.current : history.next++;
      if (!replace) {
        for (const index of history.entries.keys()) {
          if (index > history.current) history.entries.delete(index);
        }
      }
      history.entries.set(entry, { route: next, scroll: window.scrollY });
      history.current = entry;
      const state = { clinicianHistory: history.key, entry };
      if (replace) window.history.replaceState(state, "");
      else window.history.pushState(state, "");
      savePortalHistory(storageKey, accountId, history);
    }
    restoreScroll.current = replace ? null : 0;
    applyRoute(next);
  }

  function setTab(target: Tab) {
    if (routeRef.current.tab !== target) navigate({ tab: target, metric: null, range: 30 });
  }

  function open(patientId: string, target: Tab = "overview") {
    const retry = routeRef.current.patientId === patientId && !detail && !busy;
    setEditor(null);
    navigate({ patientId, tab: target, metric: null, range: 30 });
    if (retry) void loadPatient(patientId);
  }
  const reload = useCallback(async (patientId: string, token: number) => {
    if (token !== requestId.current) return;
    const data = demo
      ? demoCache.current.get(patientId)
      : await api("clinical", {
          action: "patient",
          patientId,
        });
    if (data && token === requestId.current) setDetail(data);
    void loadAttest();
  }, [demo, loadAttest]);
  const summaryPatientId = detail?.patient.id;
  const demoSummaryVitals = demo ? detail?.vitals : undefined;
  const loadSummaryTrend = useCallback((signal: AbortSignal) => {
    const days = overviewTrendDays;
    return demo
      ? Promise.resolve({ days, series: rowsFromVitals(demoSummaryVitals ?? []) })
      : api("clinical", { action: "vitals_trend", patientId: summaryPatientId, days }, signal);
  }, [demo, demoSummaryVitals, summaryPatientId]);
  // The summary before a call also reads the conversation's counts (not its content, so not a journal read)
  // and the clinician's own booked meetings with the patient over the coming six weeks.
  const loadBriefExtras = useCallback(async (signal: AbortSignal): Promise<Pick<BriefData, "messages" | "meetings">> => {
    const id = summaryPatientId;
    if (!id) return { messages: null, meetings: null };
    if (demo) {
      const meetings = (demoHome().agenda ?? []).filter((m) => m.patient_id === id);
      return { messages: { count: 2, waiting: 1 }, meetings };
    }
    const [poll, calendar] = await Promise.allSettled([
      api("clinical", { action: "messages", op: "poll", patientId: id }, signal),
      api("clinical", { action: "calendar", op: "list", from: stockholmDate(), days: 42 }, signal),
    ]);
    const messages = poll.status === "fulfilled" && typeof poll.value?.count === "number"
      ? { count: poll.value.count as number, waiting: Number(poll.value.waiting) || 0 } : null;
    if (messages && !signal.aborted) setMessageCount(messages.count);
    type Time = { starts_at: string; ends_at: string; booking: { patient_id: string; visit_type: string } | null };
    const meetings = calendar.status === "fulfilled" && Array.isArray(calendar.value?.times)
      ? (calendar.value.times as Time[]).flatMap((t): BriefMeeting[] =>
          t.booking?.patient_id === id ? [{ starts_at: t.starts_at, ends_at: t.ends_at, visit_type: t.booking.visit_type }] : [])
      : null;
    return { messages, meetings };
  }, [demo, summaryPatientId]);
  const rememberBrief = useCallback((data: BriefData) => {
    if (summaryPatientId) briefCache.current.set(summaryPatientId, data);
  }, [summaryPatientId]);
  const [changingPassword, setChangingPassword] = useState(false);
  const [editingContact, setEditingContact] = useState(false);
  async function saveContact(phone: string, email: string) {
    if (!detail) return;
    const id = detail.patient.id;
    const contact: Pick<Patient, "phone" | "email"> = demo
      ? { phone: phone.trim() || null, email: email.trim().toLowerCase() || null }
      : await api("clinical", { action: "set_contact", patientId: id, phone, email });
    const patch = (p: Patient) => (p.id === id ? { ...p, ...contact } : p);
    if (demo) storeDemo({ ...detail, patient: patch(detail.patient) });
    else setDetail((d) => (d && d.patient.id === id ? { ...d, patient: patch(d.patient) } : d));
    setPatients((list) => list && list.map(patch));
    setAllPatients((list) => list && list.map(patch));
    setFiltered((result) => result && { ...result, patients: result.patients.map(patch) });
    setEditingContact(false);
  }
  const accountMenu = useRef<HTMLDetailsElement>(null);
  function storeDemo(data: PatientDetail) {
    demoCache.current.set(data.patient.id, data);
    setDemoTick((t) => t + 1);
    setDetail(data);
  }
  async function save(payload: unknown, reason: string) {
    if (!detail || !editor) return;
    const token = requestId.current;
    setError("");
    const parsed = validatePayload(editor.kind, payload);
    const original = editor.record;
    const correction = editor.correction === true;
    if (demo) {
      const previous = correction ? null : original;
      const record: ClinicalRecord = {
        id: previous?.id || crypto.randomUUID(),
        patient_id: detail.patient.id,
        kind: editor.kind,
        status: "draft",
        version: correction ? original!.version + 1 : original?.version || 1,
        revision: (previous?.revision || 0) + 1,
        replaces_id: correction ? original!.id : original?.replaces_id || null,
        superseded_at: null,
        payload: parsed as Payload,
        published_at: null,
        created_at: previous?.created_at || new Date().toISOString(),
        correction_reason: reason || null,
      };
      storeDemo({
        ...detail,
        records: [record, ...detail.records.filter((x) => x.id !== record.id)],
        audit: [
          { action: "record.save_draft", created_at: new Date().toISOString() },
          ...detail.audit,
        ],
      });
    } else {
      const saved: ClinicalRecord = await api("clinical", {
        action: "save",
        patientId: detail.patient.id,
        kind: editor.kind,
        payload: parsed,
        recordId: correction ? null : original?.id || null,
        expectedRevision: correction ? 0 : original?.revision || 0,
        replacesId: correction ? original!.id : original?.replaces_id || null,
        correctionReason: reason,
      });
      if (token === requestId.current) {
        setDetail((current) => current && current.patient.id === saved.patient_id
          ? { ...current, records: [saved, ...current.records.filter((r) => r.id !== saved.id)] }
          : current,
        );
        void reload(detail.patient.id, token).catch(() => undefined);
      }
    }
    if (token !== requestId.current) return;
    setEditor(null);
    setNotice("Utkastet är sparat. Granska det före publicering.");
    setTab(editor.kind);
  }
  async function annul(reason: string) {
    if (!detail || !editor?.record) return;
    const token = requestId.current;
    const target = editor.record;
    if (demo) {
      storeDemo({
        ...detail,
        records: detail.records.filter((x) => x.id !== target.id),
        audit: [{ action: "record.annul", created_at: new Date().toISOString() }, ...detail.audit],
      });
    } else {
      await api("clinical", { action: "annul", recordId: target.id, reason, confirm: "Ta bort" });
      if (token === requestId.current) void reload(detail.patient.id, token).catch(() => undefined);
    }
    if (token !== requestId.current) return;
    setEditor(null);
    setNotice("Undersökningen är borttagen.");
  }
  async function publish() {
    if (!publishing || !detail) return;
    const token = requestId.current;
    setBusy(true);
    setError("");
    try {
      if (demo)
        storeDemo({
          ...detail,
          records: demoPublish(
            detail.records,
            publishing.id,
            new Date().toISOString(),
          ),
          audit: [
            { action: "record.publish", created_at: new Date().toISOString() },
            ...detail.audit,
          ],
        });
      else {
        await api("clinical", {
          action: "publish",
          recordId: publishing.id,
          expectedRevision: publishing.revision,
        });
        await reload(detail.patient.id, token);
      }
      if (token !== requestId.current) return;
      setPublishing(null);
      setNotice(
        demo
          ? "Publicerat i testprofilens patientvy. Inga uppgifter skickas till en verklig app."
          : "Publicerat. Patienten kan nu hämta svaret i GoHealth.",
      );
    } catch (e) {
      if (token === requestId.current) setError((e as Error).message);
    } finally {
      if (token === requestId.current) setBusy(false);
    }
  }
  async function logout() {
    clearSession();
    setError("");
    setNotice("");
    if (!demo) {
      try {
        await api("auth", { action: "logout" });
      } catch {
        setError(
          "Utloggningen kunde inte bekräftas av servern. Stäng webbläsaren och kontakta administratören om felet kvarstår.",
        );
      }
    }
  }
  if (checking)
    return (
      <main className="auth-shell">
        <div className="auth-card">
          <Brand />
          <p role="status">Kontrollerar din session…</p>
        </div>
      </main>
    );
  if (session && links.separateDomains && (
    (!administration && session.admin && session.clinical === false) ||
    (administration && !session.admin && session.clinical !== false)
  )) {
    const toAdministration = !administration;
    return (
      <main className="activation-shell">
        <section className="activation-card">
          <Brand />
          <h1>{toAdministration ? "Öppna administrationen" : "Öppna vårdportalen"}</h1>
          <p>Din behörighet hör till den andra arbetsytan. Logga in där med samma personliga konto.</p>
          <a className="button primary" href={toAdministration ? links.administration : links.clinical}>
            {toAdministration ? "Till administrationen" : "Till vårdportalen"} <ArrowRight size={17} />
          </a>
          <button className="text-button" onClick={() => void logout()}>Logga ut här</button>
        </section>
      </main>
    );
  }
  if (!session || !portalSessionReady(session))
    return (
      <Login
        demo={demo}
        administration={administration}
        activationUrl={links.activation}
        session={session?.mfa_required === false ? null : session}
        message={error || notice}
        onSession={(value) => {
          setError("");
          setNotice("");
          setSession(value);
        }}
      />
    );
  if (administration || (session.admin && session.clinical === false))
    return (
      <AdministrationWorkspace
        demo={demo}
        session={session}
        onLogout={logout}
        links={links}
      />
    );
  const list = view === "all" ? allPatients : patients;
  const matches = filtered?.view === view ? filtered.patients : null;
  const rows = matches ?? list ?? [];
  const showView = (target: View, agency = routeRef.current.agency) =>
    navigate({ view: target, patientId: null, tab: "overview", metric: null, range: 30, agency });
  const closeDetail = () => showView(routeRef.current.view);
  const records = detail?.records.filter((x) => !x.superseded_at) || [],
    tabCount: Partial<Record<Tab, number | null>> = {
      lab: records.filter((x) => x.kind === "lab").length,
      imaging: records.filter((x) => x.kind === "imaging").length,
      vaccination: records.filter((x) => x.kind === "vaccination").length,
      // The number of metrics the tab shows, counted by the database. The journal itself only carries a few of them.
      vitals: demo ? new Set(detail?.vitals.map((v) => v.kind) ?? []).size : detail?.metric_count,
      messages: messageCount,
    },
    drafts = records.filter((x) => x.status === "draft");
  return (
    <div className={"workspace clinical-workspace" + rail.className} style={rail.style}>
      <header className="admin-topbar">
        <a className="admin-brand" href={demo ? "/demo" : links.clinical}>
          <span className="brand-mark">
            <Heart size={18} />
          </span>
          <span>
            Go<span>Health</span>
            <i>.</i>
          </span>
        </a>
        <span className="admin-crumb-sep">/</span>
        <span className="admin-org">Vårdteam</span>
        <span className="admin-pill">
          <LockKeyhole size={11} /> Skyddad
        </span>
        <PatientSearch inputRef={searchRef} findPatients={findDirectoryPatients} isLocked={patientLocked}
          onOpen={(patient) => {
            setPublishing(null);
            setReview(null);
            open(patient.id);
          }} />
        <div className="topbar-user">
          <span className="topbar-user-label">Inloggad som:</span>
          <strong>{session.name}</strong>
          <RoleBadge role={session.role} short />
          {session.admin && (
            <a className="topbar-user-admin" href={demo ? "/demo/admin" : links.administration}>
              <ShieldCheck size={15} />
              Administration
            </a>
          )}
        </div>
        <details className="admin-user" ref={accountMenu}>
          <summary className="icon-button" aria-label="Kontoinställningar"><Menu size={18} /></summary>
          <div className="admin-user-menu">
            <p className="admin-user-email">{session.email || "Ingen e-postadress"}</p>
            <button type="button" className="text-button" onClick={() => {
              accountMenu.current?.removeAttribute("open");
              setChangingPassword(true);
            }}><Lock size={14} /> Byt lösenord</button>
            <button type="button" className="text-button" onClick={() => {
              accountMenu.current?.removeAttribute("open");
              void logout();
            }}><LogOut size={14} /> Logga ut</button>
          </div>
        </details>
      </header>
      <aside className="sidebar admin-rail">
        <nav id="clinical-navigation" aria-label="Vårdportalens meny">
          <button
            className={"nav-item" + (view === "home" ? " selected" : "")}
            aria-label="Översikt"
            onClick={() => {
              rail.navClick((view === "home") && !detail);
              showView("home");
            }}
          >
            <LayoutDashboard size={17} />
            <span className="nav-label">Översikt</span>
          </button>
          <button
            className={"nav-item" + (view === "inbox" ? " selected" : "")}
            aria-label={`Inkorg (${inboxWaiting} väntar på svar)`}
            onClick={() => {
              rail.navClick((view === "inbox") && !detail);
              showView("inbox");
            }}
          >
            <Inbox size={17} />
            <span className="nav-label">Inkorg</span>
            {inboxWaiting > 0 && <span className="nav-count alert">{inboxWaiting}</span>}
          </button>
          <button
            className={"nav-item" + (view === "calendar" ? " selected" : "")}
            aria-label="Kalender"
            onClick={() => {
              rail.navClick((view === "calendar") && !detail);
              showView("calendar");
            }}
          >
            <CalendarDays size={17} />
            <span className="nav-label">Kalender</span>
          </button>
          <button
            className={"nav-item" + (view === "patients" || view === "all" ? " selected" : "")}
            aria-label={patients ? `Patienter (${directoryCount(patients)} egna)` : "Patienter"}
            onClick={() => {
              rail.navClick((view === "patients" || view === "all") && !detail);
              clearFilter();
              showView(view === "all" ? "all" : "patients");
            }}
          >
            <Users size={17} />
            <span className="nav-label">Patienter</span>
            {patients && <span className="nav-count">{directoryCount(patients)}</span>}
          </button>
          <button
            className={"nav-item" + (view === "attest" ? " selected" : "")}
            aria-label={attest ? `Attestering (${attest.length})` : "Attestering"}
            onClick={() => {
              rail.navClick((view === "attest") && !detail);
              showView("attest");
              void loadAttest();
            }}
          >
            <ClipboardCheck size={17} />
            <span className="nav-label">Attestering</span>
            {!!attest?.length && <span className="nav-count alert">{attest.length}</span>}
          </button>
          <button
            className={"nav-item" + (view === "colleagues" ? " selected" : "")}
            aria-label="Kollegor"
            onClick={() => {
              rail.navClick((view === "colleagues") && !detail);
              showView("colleagues");
            }}
          >
            <Contact size={17} />
            <span className="nav-label">Kollegor</span>
          </button>
          <button
            className={"nav-item" + (view === "news" ? " selected" : "")}
            aria-label="Nyheter"
            onClick={() => {
              rail.navClick(view === "news" && !detail);
              showView("news");
              if (view !== "news" || detail) window.scrollTo(0, 0);
            }}
          >
            <Newspaper size={17} />
            <span className="nav-label">Nyheter</span>
          </button>
        </nav>
        <RailControls rail={rail} />
      </aside>
      <div className="main-shell">
        {demo && (
          <div className="demo-banner">
            <span>
              <strong>Demonstrationsmiljö</strong> · Alla patienter och resultat
              är syntetiska. Ändringar finns bara i denna flik.
            </span>
            <a href="/">
              Till inloggningen <ArrowRight size={14} />
            </a>
          </div>
        )}
        <main className="content">
          {error && (
            <div role="alert" className="alert error">
              {error}
              <button
                aria-label="Stäng felmeddelande"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div role="status" className="alert success">
              {notice}
              <button
                aria-label="Stäng meddelande"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
              <div className={view === "news" ? "wb-tabs wb-news-tabs" : "wb-tabs"} role="tablist" aria-label={view === "news" ? "Nyhetskällor" : "Öppna vyer"}>
                {view === "news" ? (
                  newsSources.map((agency, index) => {
                    const current = agency.id === newsAgency.id;
                    const selected = current && !detail;
                    return (
                      <button key={agency.id} id={`clinician-news-tab-${agency.id}`} type="button" role="tab"
                        aria-selected={selected} aria-controls={selected ? "clinician-news-panel" : undefined}
                        tabIndex={current ? 0 : -1} className={selected ? "active" : ""}
                        onClick={() => showView("news", agency)}
                        onKeyDown={(event) => {
                          const last = newsSources.length - 1;
                          const nextIndex = event.key === "ArrowLeft" ? (index + last) % newsSources.length
                            : event.key === "ArrowRight" ? (index + 1) % newsSources.length
                            : event.key === "Home" ? 0 : event.key === "End" ? last : null;
                          if (nextIndex === null) return;
                          event.preventDefault();
                          const nextTab = document.getElementById(`clinician-news-tab-${newsSources[nextIndex].id}`);
                          nextTab?.focus();
                          nextTab?.click();
                        }}>
                        {agency.name}
                      </button>
                    );
                  })
                ) : view === "patients" || view === "all" ? (
                  // Patienter: my own patients and the whole clinic as two tabs.
                  ([["patients", "Mina patienter", Users, patients], ["all", "Alla patienter", UsersRound, allPatients]] as const).map(([id, label, Icon, people]) => (
                    <button key={id} role="tab" aria-selected={!detail && view === id} className={!detail && view === id ? "active" : ""}
                      onClick={() => showView(id)}>
                      <Icon size={15} />
                      {label}
                      {people && <span className="wb-count">{directoryCount(people)}</span>}
                    </button>
                  ))
                ) : (
                  <button
                    role="tab"
                    aria-selected={!detail}
                    className={!detail ? "active" : ""}
                    onClick={closeDetail}
                  >
                    {view === "home" ? <LayoutDashboard size={15} /> : view === "inbox" ? <Inbox size={15} /> : view === "calendar" ? <CalendarDays size={15} /> : view === "colleagues" ? <Contact size={15} /> : <ClipboardCheck size={15} />}
                    {view === "home" ? "Översikt" : view === "inbox" ? "Inkorg" : view === "calendar" ? "Kalender" : view === "colleagues" ? "Kollegor" : "Attestering"}
                  </button>
                )}
                {detail && (
                  <span role="tab" aria-selected className="active wb-patient-tab">
                    <span className="wb-avatar">{initialsOf(detail.patient.display_name)}</span>
                    {detail.patient.display_name}
                    <button aria-label="Stäng patient" onClick={closeDetail}>
                      <X size={14} />
                    </button>
                  </span>
                )}
              </div>
          {!detail && view === "home" ? (
            <ClinicianHome
              demo={demo}
              name={session.name}
              demoData={demoHome()}
              onOpenPatient={(p, target) => open(p.id, target)}
              onAttest={() => {
                showView("attest");
                void loadAttest();
              }}
              onCalendar={() => showView("calendar")}
            />
          ) : !detail && view === "inbox" ? (
            <InboxView
              demo={demo}
              filter={route.inboxFilter}
              selected={route.conversationId}
              onFilter={(inboxFilter) => navigate({ inboxFilter }, true)}
              onSelect={(conversationId) => navigate({ conversationId }, true)}
              authorName={session.name}
              onWaiting={setInboxWaiting}
              onCalendar={() => showView("calendar")}
              onOpenPatient={(p) => open(p.id)}
            />
          ) : !detail && view === "calendar" ? (
            <CalendarView
              demo={demo}
              selectedWeek={route.calendarWeek}
              onWeek={(calendarWeek) => navigate({ calendarWeek }, true)}
              onOpenPatient={(p) => open(p.id, "messages")}
            />
          ) : !detail && view === "colleagues" ? (
            <ColleaguesView demo={demo} />
          ) : !detail && view === "news" ? (
            <ClinicianNews agency={newsAgency} />
          ) : !detail && view === "attest" ? (
            <AttestationGrid
              items={attest}
              loading={attestLoading}
              error={attestError}
              isDoctor={session.role === "doctor"}
              onRefresh={() => void loadAttest()}
              onReview={(item) => {
                setReview({ patientId: item.patient_id, recordId: item.id, kind: item.kind });
                open(item.patient_id, item.kind);
              }}
            />
          ) : !detail ? (
            <div className="grid-view">
              <div className="grid-toolbar">
                <form className="grid-filter" onSubmit={filterPatients}>
                  <Search size={16} />
                  <input
                    aria-label="Filtrera patienter"
                    placeholder="Filtrera på namn eller personnummer…"
                    value={query}
                    onChange={(e) => {
                      if (normalizeSearch(e.target.value)) setQuery(e.target.value);
                      else clearFilter();
                    }}
                    maxLength={120}
                  />
                </form>
                <button
                  className="grid-btn"
                  type="button"
                  disabled={listsLoading > 0}
                  aria-label="Uppdatera"
                  onClick={() => {
                    clearFilter();
                    void loadList(view === "all" ? "all" : "mine");
                  }}
                >
                  <RefreshCw size={15} />
                </button>
              </div>
              <div className="grid-scroll">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Patient <i>text</i></th>
                      <th>Personnummer <i>text</i></th>
                      <th>Telefon <i>text</i></th>
                      <th>E-post <i>text</i></th>
                      <th>Identitet <i>status</i></th>
                      <th>Tilldelad läkare <i>text</i></th>
                      <th>Senaste datasynk <i>tid</i></th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id} className={patientLocked(p) ? "is-locked" : ""} title={patientLocked(p) ? "Patienten behöver vara tilldelad dig för att journalen ska kunna öppnas" : undefined} onClick={() => !patientLocked(p) && open(p.id)}>
                        <td>
                          <button className="patient-link" disabled={patientLocked(p)} onClick={(e) => { e.stopPropagation(); open(p.id); }}>
                            <span className="patient-avatar">{initialsOf(p.display_name)}</span>
                            <strong>{p.display_name}</strong>
                          </button>
                        </td>
                        <td>{p.identity_label}</td>
                        <td className="grid-contact">{p.phone || <span className="muted">–</span>}</td>
                        <td className="grid-contact">{p.email || <span className="muted">–</span>}</td>
                        <td>
                          <span className={"grid-chip " + (p.identity_verified ? "ok" : "warn")}>
                            {p.identity_verified ? "Verifierad" : "Kontroll återstår"}
                          </span>
                        </td>
                        <td>{p.doctors?.length ? p.doctors.join(", ") : "-"}</td>
                        <td>
                          {p.last_sync_at ? (
                            timestamp(p.last_sync_at)
                          ) : (
                            <span className="muted">Ingen synk ännu</span>
                          )}
                        </td>
                        <td className="grid-open">
                          {patientLocked(p) ? (
                            <Lock size={15} aria-label="Kräver tilldelning" />
                          ) : (
                            <ArrowRight size={16} aria-label={`Öppna ${p.display_name}`} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && (
                  <Empty
                    title={matches ? "Ingen träff" : list ? "Inga patienter att visa" : listsLoading ? "Hämtar patienter…" : "Listan är inte hämtad"}
                    description={matches ? "Inga patienter matchar filtret." : !list ? (listsLoading ? "" : "Tryck på Uppdatera för att försöka igen.")
                      : view === "all" ? "Kliniken har inga patienter ännu." : "En administratör behöver koppla ditt personalkonto till verifierade patienter."}
                  />
                )}
              </div>
              <div className="grid-footer">
                <span>{rows.length >= directoryLimit ? `Visar de ${directoryLimit} första. Filtrera för att hitta fler.` : "Sida 1 av 1"}</span>
                <span>
                  {view === "all" && "Tilldelning ändras i administrationsportalen"}
                  {(matches || list) && `${view === "all" ? " · " : ""}${directoryCount(rows)} ${rows.length === 1 ? "patient" : "patienter"}`}
                </span>
              </div>
            </div>
          ) : (
            <>
              <div className="patient-heading">
                <div className="patient-avatar large">
                  {detail.patient.display_name
                    .split(" ")
                    .map((x) => x[0])
                    .slice(0, 2)
                    .join("")}
                </div>
                <div>
                  <h1>{detail.patient.display_name}</h1>
                  <div className="identity">
                    {detail.patient.identity_label}
                    <span className="pill">
                      {detail.patient.identity_verified
                        ? "Verifierad kontokoppling"
                        : "Ej verifierad"}
                    </span>
                  </div>
                  <div className="patient-contact">
                    <span className={detail.patient.phone ? "" : "is-missing"}>
                      <Phone size={14} aria-hidden="true" />
                      {detail.patient.phone ? <a href={`tel:${detail.patient.phone.replace(/[^+0-9]/g, "")}`}>{detail.patient.phone}</a> : "Telefon saknas"}
                    </span>
                    <span className={detail.patient.email ? "" : "is-missing"}>
                      <Mail size={14} aria-hidden="true" />
                      {detail.patient.email ? <a href={`mailto:${detail.patient.email}`}>{detail.patient.email}</a> : "E-post saknas"}
                    </span>
                    <button type="button" className="patient-contact-edit" onClick={() => setEditingContact(true)}>
                      <Pencil size={13} /> Ändra
                    </button>
                  </div>
                </div>
                <div className="patient-heading-meta">
                  <small>SENASTE DATASYNK</small>
                  <strong>
                    {detail.patient.last_sync_at
                      ? timestamp(detail.patient.last_sync_at)
                      : "Ingen synk registrerad"}
                  </strong>
                </div>
              </div>
              {!detail.patient.identity_verified && (
                <div className="alert error">
                  Kontokopplingen måste verifieras av administratören innan
                  uppgifter kan publiceras.
                </div>
              )}
              <div
                className="tabs"
                role="tablist"
                aria-label="Patientuppgifter"
              >
                {tabs.map(([id, label, Icon]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={tab === id}
                    className={tab === id ? "active" : ""}
                    onClick={() => setTab(id)}
                  >
                    <Icon size={16} />
                    {label}
                    {id in tabCount && (
                      <span className="tab-count">{` (${tabCount[id] ?? "–"})`}</span>
                    )}
                  </button>
                ))}
              </div>
              {tab === "overview" ? (
                <PatientOverview key={detail.patient.id} patient={detail.patient} records={detail.records} load={loadSummaryTrend}
                  brief={{ cached: freshBrief(briefCache.current.get(detail.patient.id)), load: loadBriefExtras, remember: rememberBrief }}
                  onLabs={() => setTab("lab")} onTab={setTab}
                  onMetric={(metric) => navigate({ tab: "vitals", metric, range: 90 })}
                  toolbar={<>
                    {!!drafts.length && (
                      <button className="po-attention" onClick={() => setTab(drafts[0].kind)}>
                        <ClipboardList size={15} />
                        {drafts.length} utkast att granska
                      </button>
                    )}
                    <button className="button secondary" onClick={() => setTab("messages")}>
                      <MessageSquareText size={16} />
                      Skicka meddelande
                    </button>
                    <button className="button secondary" onClick={() => setConsulting(true)}>
                      <MessagesSquare size={16} />
                      Konsultera med en kollega
                    </button>
                  </>} />
              ) : tab === "messages" ? (
                <PatientMessages
                  key={detail.patient.id}
                  patientId={detail.patient.id}
                  patientName={detail.patient.display_name}
                  demo={demo}
                  authorName={session.name}
                  onCount={setMessageCount}
                  onCalendar={() => {
                    showView("calendar");
                  }}
                />
              ) : tab === "certificates" ? (
                <CertificatesView
                  key={detail.patient.id}
                  patient={detail.patient}
                  signer={{ name: session.name, role: session.role, email: session.email }}
                  clinic={session.organizations?.[0]?.name ?? "GoHealth"}
                  demo={demo}
                  drafts={certificateDrafts.current}
                />
              ) : tab === "history" ? (
                <PatientHistory
                  key={detail.patient.id}
                  patientId={detail.patient.id}
                  demo={demo}
                  demoEvents={detail.audit.map((a, i) => ({
                    id: i, at: a.created_at, action: a.action, actor: session.name, role: session.role,
                    record: null,
                  }))}
                />
              ) : tab === "vitals" ? (
                <VitalsWorkspace key={detail.patient.id} detail={detail} demo={demo}
                  range={route.range} selected={route.metric}
                  onRange={(range) => navigate({ range }, true)}
                  onSelect={(metric) => navigate({ metric })}
                  onRefresh={() => reload(detail.patient.id, requestId.current)} />
              ) : (
                <section className={tab === "lab" ? "panel lab-records" : "panel"}>
                  <div className="panel-heading">
                    <div>
                      <h2>
                        {tab === "lab"
                          ? "Blodprover"
                          : tab === "vaccination"
                            ? "Vaccinationer"
                            : "Bilddiagnostik"}
                      </h2>
                      <p>
                        {tab === "lab"
                          ? "Provtagningstillfällen, enskilda resultat och läkarens kommentar."
                          : tab === "vaccination"
                            ? "Granskade doser och uppgifter om registreringens källa."
                            : "Utlåtanden och referenser till undersökningar."}
                      </p>
                    </div>
                    <button
                      className="button primary"
                      onClick={() => setEditor({ kind: tab as Kind })}
                    >
                      <Plus size={16} />
                      Registrera{" "}
                      {tab === "lab"
                        ? "provsvar"
                        : tab === "vaccination"
                          ? "vaccination"
                          : "utlåtande"}
                    </button>
                  </div>
                  {tab === "imaging" && (
                    <div className="info-note">
                      <ImageIcon size={18} />
                      <p>
                        Bifoga bilder (DICOM, JPEG eller PNG) som en ZIP-fil när du registrerar ett utlåtande.
                        Patienten kan öppna bilderna i GoHealth när du publicerar utlåtandet.
                      </p>
                    </div>
                  )}
                  {tab === "lab" && (
                    <LabBody records={detail.records} identity={detail.patient.identity_label} />
                  )}
                  {tab === "imaging" ? (
                    <ImagingWorkspace
                      records={records}
                      demo={demo}
                      canRemove={(r) => r.status === "draft" || session.role === "doctor"}
                      onChanged={() => reload(detail.patient.id, requestId.current)}
                      renderReport={(r) => (
                        <RecordCard
                          record={r}
                          hideArchive
                          canPublish={session.role === "doctor"}
                          onEdit={() =>
                            setEditor({
                              kind: r.kind,
                              record: r,
                              correction: r.status === "published",
                            })
                          }
                          onPublish={() => setPublishing(r)}
                        />
                      )}
                    />
                  ) : records.filter((x) => x.kind === tab).length ? (
                    (tab === "lab"
                      ? records.filter((x) => x.kind === tab).sort((a, b) => Date.parse(b.payload.sampledAt) - Date.parse(a.payload.sampledAt))
                      : records.filter((x) => x.kind === tab)
                    ).map((r) => (
                        <RecordCard
                          key={r.id}
                          record={r}
                          compactLab={tab === "lab"}
                          canPublish={session.role === "doctor"}
                          onEdit={() =>
                            setEditor({
                              kind: r.kind,
                              record: r,
                              correction: r.status === "published",
                            })
                          }
                          onPublish={() => setPublishing(r)}
                        />
                      ))
                  ) : (
                    <Empty
                      title="Inga uppgifter registrerade"
                      description="Börja med ett utkast. Granska innehållet innan det publiceras till patienten."
                    />
                  )}
                  {detail.records.some(
                    (x) => x.kind === tab && x.superseded_at,
                  ) && (
                    <details className="previous">
                      <summary>Tidigare, rättade versioner</summary>
                      {detail.records
                        .filter((x) => x.kind === tab && x.superseded_at)
                        .map((r) => (
                          <RecordCard key={r.id} record={r} />
                        ))}
                    </details>
                  )}
                </section>
              )}
            </>
          )}
          {busy && (
            <div className="loading" role="status">
              Arbetar…
            </div>
          )}
        </main>
      </div>
      {consulting && detail && (
        <ConsultDialog
          patient={detail.patient}
          records={detail.records}
          demo={demo}
          onClose={() => setConsulting(false)}
          onSent={(colleague) => {
            setConsulting(false);
            setNotice(`Konsultationen har skickats till ${colleague}.`);
          }}
        />
      )}
      {editor && detail && (
        <Editor
          key={editor.record?.id || editor.kind}
          kind={editor.kind}
          patient={detail.patient}
          record={editor.record}
          correction={editor.correction}
          canAttachCt={!demo}
          onClose={() => setEditor(null)}
          onSave={save}
          onAnnul={editor.record && (editor.record.status === "draft" || session.role === "doctor") ? annul : undefined}
        />
      )}
      {publishing && detail && (
        <Dialog
          onClose={() => setPublishing(null)}
          title="Granska och publicera"
        >
          <p className="dialog-patient">
            {detail.patient.display_name} · {detail.patient.identity_label}
          </p>
          <RecordCard record={publishing} />
          <p>
            Bekräfta att rätt patient, datum, källa och samtliga uppgifter har
            kontrollerats. {publishing.payload.archiveId
              ? "Utlåtandet och de bifogade bilderna blir tillgängliga i patientens app."
              : "Svaret blir tillgängligt i patientens app."}
          </p>
          <div className="dialog-actions">
            <button
              className="button secondary"
              onClick={() => setPublishing(null)}
            >
              Avbryt
            </button>
            <button
              className="button primary"
              onClick={publish}
              disabled={busy || !detail.patient.identity_verified}
            >
              <Check size={16} />
              Publicera till patienten
            </button>
          </div>
        </Dialog>
      )}
      {editingContact && detail && (
        <ContactDialog patient={detail.patient} onClose={() => setEditingContact(false)} onSave={saveContact} />
      )}
      {changingPassword && (
        <ChangePasswordDialog
          demo={demo}
          onClose={(result) => {
            setChangingPassword(false);
            if (!result) return;
            setNotice(result.message);
            if (result.signedOut) clearSession();
          }}
        />
      )}
    </div>
  );
}

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}
function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <Heart size={24} />
      </span>
      <span>
        Go<span>Health</span>
        <i>.</i>
      </span>
    </div>
  );
}
function Empty({ title, description }: { title: string; description: string }) {
  return (
    <div className="empty">
      <ClipboardList size={25} />
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
function RecordCard({
  record: r,
  onEdit,
  onPublish,
  canPublish,
  hideArchive,
  compactLab = false,
}: {
  record: ClinicalRecord;
  onEdit?: () => void;
  onPublish?: () => void;
  canPublish?: boolean;
  hideArchive?: boolean;
  compactLab?: boolean;
}) {
  return (
    <article className={compactLab ? "record record-lab" : "record"}>
      <div className="record-top">
        <div>
          <span
            className={`pill ${r.status === "draft" ? "draft" : "published"}`}
          >
            {r.annulled_at
              ? "Borttagen"
              : r.superseded_at
              ? "Rättad version"
              : r.status === "draft"
                ? "Utkast"
                : "Publicerat"}
          </span>
          <span className="version">Version {r.version}</span>
          {compactLab ? (
            <h3 className="lab-record-heading">
              <time dateTime={r.payload.sampledAt}>{date(r.payload.sampledAt)}</time>
              <span>{r.payload.source}</span>
              {!/^blodprover?$/i.test(r.payload.title.trim()) && <span>{r.payload.title}</span>}
            </h3>
          ) : (
            <>
              <h3>{r.payload.title}</h3>
              <p>{date(r.payload.sampledAt)} · {r.payload.source}</p>
            </>
          )}
        </div>
        {onEdit && (
          <button className="button secondary small" onClick={onEdit}>
            {r.status === "draft" ? "Redigera" : "Skapa rättelse"}
          </button>
        )}
      </div>
      {r.kind === "lab" && compactLab ? (
        <ul className="lab-result-list">
          {r.payload.observations.map((observation, index) => {
            const { comparator, value, unit, referenceLow, referenceHigh, referenceText } = observation;
            const literal = comparator === "=" || comparator === "text" ? value : comparator + value;
            const numeric = comparator === "=" && value.trim() !== "" ? Number(value.replace(",", ".")) : NaN;
            const status = displayStatus({ ...observation, value: value.replace(",", ".") });
            return (
              <li key={`${observation.code}-${index}`} className="lab-result-row">
                <strong>{observation.name}</strong>
                <LabRange value={Number.isFinite(numeric) ? numeric : null} low={referenceLow} high={referenceHigh}
                  result={`${comparator === "text" ? literal : literal.replace(".", ",")} ${unit}`.trim()} note={referenceText} />
                <span className={status === "Utanför intervall" ? "warning" : "muted"}>{status}</span>
              </li>
            );
          })}
        </ul>
      ) : r.kind === "lab" ? (
        <div className="table-scroll">
          <table className="results">
            <thead>
              <tr>
                <th>Analys</th>
                <th>Resultat</th>
                <th>Referens</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {r.payload.observations.map((o) => (
                <tr key={o.code}>
                  <td>{o.name}</td>
                  <td>
                    <strong>
                      {o.comparator === "=" || o.comparator === "text"
                        ? ""
                        : o.comparator}
                      {o.value} <small>{o.unit}</small>
                    </strong>
                  </td>
                  <td>
                    {o.referenceText ||
                      `${o.referenceLow ?? "—"} – ${o.referenceHigh ?? "—"}`}
                  </td>
                  <td>
                    <span
                      className={
                        displayStatus(o) === "Utanför intervall"
                          ? "warning"
                          : "muted"
                      }
                    >
                      {displayStatus(o)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : r.kind === "vaccination" ? (
        <p>
          <strong>{r.payload.vaccine}</strong> · Dos {r.payload.dose} ·{" "}
          {r.payload.location}
          {r.payload.batch && ` · Batch ${r.payload.batch}`}
        </p>
      ) : (
        <>
          <p>
            <strong>
              {r.payload.modality} · {r.payload.bodyPart}
            </strong>
          </p>
          <p className="prewrap">{r.payload.conclusion}</p>
          {r.payload.studyId && (
            <small>Undersöknings-ID: {r.payload.studyId}</small>
          )}
          {r.payload.archiveId && !hideArchive && <CtArchiveDownload recordId={r.id} />}
        </>
      )}
      {r.payload.comment && <p className="comment">{r.payload.comment}</p>}
      {r.correction_reason && (
        <p className="muted">Rättelseorsak: {r.correction_reason}</p>
      )}
      {r.annulled_at && (
        <p className="muted">Orsak till borttagning: {r.annulment_reason}</p>
      )}
      <div className="record-footer">
        <small>
          Manuellt registrerat
          {r.published_at && ` · Granskat ${timestamp(r.published_at)}`}
        </small>
        {r.status === "draft" && onPublish && (
          <button
            className="button primary small"
            onClick={onPublish}
            disabled={!canPublish}
          >
            <FileCheck2 size={15} />
            {canPublish ? "Granska och publicera" : "Läkare behöver publicera"}
          </button>
        )}
      </div>
    </article>
  );
}
function CtArchiveDownload({ recordId }: { recordId: string }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setDownloading(true);
    setError("");
    try {
      const { url } = await ctArchiveRequest<{ url: string }>({ action: "download", recordId });
      const link = document.createElement("a");
      link.href = url;
      link.download = "bilder.zip";
      link.click();
    } catch (error) {
      setError(error instanceof Error ? error.message : "ZIP-filen kunde inte hämtas.");
    } finally {
      setDownloading(false);
    }
  }
  return (
    <div className="ct-archive-download">
      <button type="button" className="button secondary small" onClick={download} disabled={downloading}>
        <Download size={15} /> {downloading ? "Hämtar…" : "Hämta bilder (ZIP)"}
      </button>
      {error && <p role="alert" className="alert error">{error}</p>}
    </div>
  );
}

function Login({
  demo,
  administration,
  activationUrl,
  session,
  message,
  onSession,
}: {
  demo: boolean;
  administration: boolean;
  activationUrl: string;
  session: Session | null;
  message: string;
  onSession: (s: Session) => void;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [factor, setFactor] = useState<{
      factorId: string;
      qr?: string;
      secret?: string;
    } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const preparation = useRef<Promise<{
    factorId: string;
    qr?: string;
    secret?: string;
  }> | null>(null);
  async function prepareFactor() {
    setBusy(true);
    setError("");
    try {
      // React may repeat an effect in development; reuse the enrollment request.
      preparation.current ??= api("mfa", { action: "prepare" });
      setFactor(await preparation.current);
    } catch (e) {
      preparation.current = null;
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function login(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      onSession(await api("auth", { action: "login", email, password }));
      setPassword("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (session && !portalSessionReady(session)) void prepareFactor();
  }, [session]);
  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!factor) return;
    setBusy(true);
    setError("");
    try {
      await api("mfa", { action: "verify", factorId: factor.factorId, code });
      onSession(await api("auth"));
      setFactor(null);
      setCode("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-shell">
      <section className="auth-story" aria-label="GoHealth">
        <Brand />
      </section>
      <section className="auth-card">
        <div className="auth-icon">
          <Stethoscope size={26} />
        </div>
        <p className="eyebrow">{administration ? "ADMINISTRATION" : "VÅRDPORTALEN"}</p>
        <h2>{session ? "Bekräfta din inloggning" : "Välkommen tillbaka"}</h2>
        {message && <p role="status">{message}</p>}
        <p>
          {session
            ? "Använd din autentiseringsapp för att fortsätta."
            : administration ? "Logga in med ditt personliga administratörskonto." : "Logga in med ditt personliga vårdgivarkonto."}
        </p>
        {error && (
          <div role="alert" className="alert error">
            {error}
          </div>
        )}
        {!session ? (
          <form onSubmit={login}>
            <label>
              E-postadress
              <input
                required
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Lösenord
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="button primary" disabled={busy}>
              Fortsätt <ArrowRight size={17} />
            </button>
          </form>
        ) : (
          <form onSubmit={verify}>
            {!factor && error && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => void prepareFactor()}
              >
                Försök hämta tvåfaktorsinloggningen igen
              </button>
            )}
            {factor?.qr && (
              <div className="mfa-setup">
                <p>
                  Skanna QR-koden i din autentiseringsapp och ange sedan koden.
                </p>
                <img
                  src={
                    factor.qr.startsWith("data:")
                      ? factor.qr
                      : `data:image/svg+xml;utf8,${encodeURIComponent(factor.qr)}`
                  }
                  alt="QR-kod för att konfigurera tvåfaktorsinloggning"
                  width={180}
                  height={180}
                />
                <details>
                  <summary>Visa inställningsnyckel</summary>
                  <code>{factor.secret}</code>
                </details>
              </div>
            )}
            <label>
              Engångskod
              <input
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button className="button primary" disabled={busy || !factor}>
              Verifiera och öppna <ArrowRight size={17} />
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                void api("auth", { action: "logout" }).then(() =>
                  location.reload(),
                )
              }
            >
              Avbryt inloggningen
            </button>
          </form>
        )}
        <div className="auth-note">
          <LockKeyhole size={16} />
          <span>
            Endast inbjuden personal har tillgång. Kontakta din administratör om
            du behöver ett konto eller hjälp med inloggningen.
          </span>
        </div>
        {!demo && (
          <>
            <a href={activationUrl + "?reset=1"}>Glömt lösenord?</a>
            <br />
            <a href={activationUrl}>Första gången? Aktivera din behörighet</a>
          </>
        )}
        {demo && <a href="/demo">Öppna testprofilen igen</a>}
      </section>
    </main>
  );
}

function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="dialog"
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Stäng" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function ContactDialog({ patient, onClose, onSave }: {
  patient: Patient;
  onClose: () => void;
  onSave: (phone: string, email: string) => Promise<void>;
}) {
  const [phone, setPhone] = useState(patient.phone ?? ""), [email, setEmail] = useState(patient.email ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (phone.trim() && !validPhone(phone)) return setError("Ange telefonnumret med siffror, t.ex. 070-123 45 67.");
    if (email.trim() && !validEmail(email)) return setError("Ange en giltig e-postadress.");
    setBusy(true);
    try {
      await onSave(phone.trim(), email.trim());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Kontaktuppgifter" onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit}>
        <p className="dialog-patient">{patient.display_name} · {patient.identity_label}</p>
        {error && <div className="alert error" role="alert">{error}</div>}
        <label>Telefon
          <input type="tel" autoComplete="off" autoFocus maxLength={24} value={phone} disabled={busy}
            placeholder="070-123 45 67" onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label>E-post
          <input type="email" autoComplete="off" maxLength={254} value={email} disabled={busy}
            placeholder="namn@exempel.se" onChange={(e) => setEmail(e.target.value)} />
        </label>
        <p className="muted">Tomt fält tar bort uppgiften. Utan egen e-post används adressen patienten loggar in i appen med.</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Avbryt</button>
          <button className="button primary" disabled={busy}>Spara</button>
        </div>
      </form>
    </Dialog>
  );
}

function ChangePasswordDialog({ demo, onClose }: {
  demo: boolean;
  onClose: (result?: { message: string; signedOut: boolean }) => void;
}) {
  const [password, setPassword] = useState(""), [confirmation, setConfirmation] = useState("");
  const [mfaCode, setMfaCode] = useState(""), [mfaNeeded, setMfaNeeded] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("De två lösenorden behöver vara lika.");
      return;
    }
    setBusy(true);
    try {
      if (demo) {
        onClose({ message: "Lösenordet är ändrat i testmiljön. Inga uppgifter sparas.", signedOut: false });
        return;
      }
      const result = await api("auth", { action: "changePassword", password, mfaCode: mfaCode || undefined });
      onClose({
        message: result.signedOut
          ? "Lösenordet är ändrat och dina tidigare sessioner har avslutats. Logga in igen med ditt nya lösenord."
          : "Lösenordet är ändrat, men utloggningen kunde inte bekräftas. Logga ut på dina andra enheter och logga in igen.",
        signedOut: !!result.signedOut,
      });
    } catch (e) {
      const message = (e as Error).message;
      if (message === "Ange koden från kontots autentiseringsapp.") setMfaNeeded(true);
      setError(message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Byt lösenord" onClose={() => onClose()}>
      <form onSubmit={submit}>
        {error && <div className="alert error" role="alert">{error}</div>}
        <label>Nytt lösenord
          <input type="password" autoComplete="new-password" autoFocus required minLength={12} maxLength={200}
            value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>Bekräfta nytt lösenord
          <input type="password" autoComplete="new-password" required minLength={12} maxLength={200}
            value={confirmation} disabled={busy} onChange={(e) => setConfirmation(e.target.value)} />
        </label>
        {mfaNeeded && <label>Kod från kontots autentiseringsapp
          <input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6}
            value={mfaCode} disabled={busy} onChange={(e) => setMfaCode(e.target.value)} />
        </label>}
        <p className="muted">Dina tidigare inloggningar avslutas när lösenordet ändras.</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => onClose()}>Avbryt</button>
          <button className="button primary" disabled={busy}>Spara nytt lösenord</button>
        </div>
      </form>
    </Dialog>
  );
}
function Editor({
  kind,
  patient,
  record,
  correction,
  canAttachCt,
  onClose,
  onSave,
  onAnnul,
}: {
  kind: Kind;
  patient: Patient;
  record?: ClinicalRecord;
  correction?: boolean;
  canAttachCt: boolean;
  onClose: () => void;
  onSave: (payload: unknown, reason: string) => Promise<void>;
  onAnnul?: (reason: string) => Promise<void>;
}) {
  const [removing, setRemoving] = useState(false),
    [removeReason, setRemoveReason] = useState(""),
    [removeWord, setRemoveWord] = useState("");
  const p = record?.payload;
  const recordedTime = p ? new Date(p.sampledAt) : undefined;
  const recordedLocalTime = recordedTime
    ? new Date(recordedTime.getTime() - recordedTime.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : "";
  const [title, setTitle] = useState(p?.title || registrationTitles[kind][0]),
    [source, setSource] = useState(p?.source || ""),
    [recordDate, setRecordDate] = useState(recordedLocalTime.slice(0, 10)),
    [recordTime, setRecordTime] = useState(recordedLocalTime.slice(11)),
    [comment, setComment] = useState(p?.comment || ""),
    [reason, setReason] = useState(record?.correction_reason || ""),
    [rows, setRows] = useState<Observation[]>(
      p?.observations || [newObservation("tsh")],
    ),
    [vaccine, setVaccine] = useState(p?.vaccine || ""),
    [dose, setDose] = useState(p?.dose || ""),
    [batch, setBatch] = useState(p?.batch || ""),
    [place, setPlace] = useState(p?.location || ""),
    [modality, setModality] = useState<NonNullable<Payload["modality"]> | "">(p?.modality || ""),
    [bodyPart, setBodyPart] = useState(p?.bodyPart || ""),
    [conclusion, setConclusion] = useState(p?.conclusion || ""),
    [studyId, setStudyId] = useState(p?.studyId || ""),
    [archiveId, setArchiveId] = useState(p?.archiveId),
    [archiveFile, setArchiveFile] = useState<File>(),
    [uploadProgress, setUploadProgress] = useState<number>(),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const archiveUpload = useRef<CtArchiveUpload | undefined>(undefined);
  const archiveInput = useRef<HTMLInputElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const needsReason = correction || !!record?.replaces_id;
  const eventName = { lab: "Provtagning", vaccination: "Vaccination", imaging: "Undersökning" }[kind];
  const nextAnalysis = catalog.find((analysis) => !rows.some((row) => row.code === analysis.code));
  function discardUpload(clearInput = true) {
    const id = archiveUpload.current?.id;
    archiveUpload.current = undefined;
    if (id) void ctArchiveRequest({ action: "cancel", id }).catch(() => undefined);
    setArchiveFile(undefined);
    if (clearInput && archiveInput.current) archiveInput.current.value = "";
  }
  function close() {
    if (saving) return;
    discardUpload();
    onClose();
  }
  function edit(i: number, patch: Partial<Observation>) {
    setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      if (needsReason && !reason.trim())
        throw new Error("Ange orsaken till rättelsen.");
      const selectedLocalTime = `${recordDate}T${recordTime}`;
      const base = {
        title,
        source,
        sampledAt: p && selectedLocalTime === recordedLocalTime
          ? p.sampledAt
          : parseLocalDateTime(selectedLocalTime),
        comment,
      };
      const payload =
        kind === "lab"
          ? { ...base, observations: rows }
          : kind === "vaccination"
            ? { ...base, vaccine, dose, batch, location: place }
            : { ...base, modality, bodyPart, conclusion, studyId, archiveId: modality ? archiveId : undefined };
      const validated = validatePayload(kind, payload);
      if (kind === "imaging" && modality && archiveFile) {
        const reservation = archiveUpload.current ?? await ctArchiveRequest<CtArchiveUpload>({
          action: "begin",
          patientId: patient.id,
          size: archiveFile.size,
        });
        archiveUpload.current = reservation;
        setUploadProgress(reservation.uploaded ? 100 : 0);
        if (!reservation.uploaded) await uploadCtArchive(archiveFile, reservation, setUploadProgress);
        let attachment: { id: string };
        try {
          attachment = await ctArchiveRequest({ action: "finish", id: reservation.id });
        } catch (error) {
          if (error instanceof CtArchiveRequestError && error.status === 400) discardUpload();
          throw error;
        }
        await onSave({ ...validated, archiveId: attachment.id }, reason);
        archiveUpload.current = undefined;
        return;
      }
      await onSave(validated, reason);
    } catch (e) {
      if (e instanceof ClinicalDateError) dateInput.current?.focus();
      setError(
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "Kontrollera alla fält. Numeriska resultat och intervall måste vara giltiga.",
      );
    } finally {
      setUploadProgress(undefined);
      setSaving(false);
    }
  }
  return (
    <Dialog
      title={
        correction
          ? "Skapa rättelse"
          : record
            ? "Redigera utkast"
            : "Registrera nya uppgifter"
      }
      onClose={close}
    >
      <p className="dialog-patient">
        {patient.display_name} · {patient.identity_label}
      </p>
      <form onSubmit={submit}>
        {error && (
          <div role="alert" className="alert error">
            {error}
          </div>
        )}
        <div className="form-grid">
          <label>
            {`${eventName}sdatum`}
            <input
              ref={dateInput}
              type="date"
              required
              value={recordDate}
              onChange={(e) => setRecordDate(e.target.value)}
            />
          </label>
          <label>
            {`${eventName}stid`}
            <input
              type="time"
              required
              value={recordTime}
              onChange={(e) => setRecordTime(e.target.value)}
            />
          </label>
          <PresetField label="Titel" value={title} onChange={setTitle}
            options={registrationTitles[kind]} otherLabel="Egen titel" maxLength={160} />
          <PresetField label={kind === "lab" ? "Laboratorium / originalkälla" : "Uppgifternas källa"}
            value={source} onChange={setSource} options={registrationSources[kind]}
            placeholder="Välj källa" otherLabel="Annan källa" maxLength={160} />
        </div>
        {kind === "lab" ? (
          <>
            <div className="editor-rows">
              {rows.map((row, i) => (
                <div className="editor-row" key={row.code}>
                  <div className="editor-row-top">
                    <strong>Analys {i + 1}</strong>
                    <button
                      type="button"
                      className="text-button"
                      disabled={rows.length === 1}
                      onClick={() => setRows(rows.filter((_, j) => i !== j))}
                    >
                      Ta bort
                    </button>
                  </div>
                  <div className="form-grid">
                    <label>
                      Analys
                      <select
                        value={row.code}
                        onChange={(e) =>
                          setRows(
                            rows.map((r, j) =>
                              i === j ? newObservation(e.target.value) : r,
                            ),
                          )
                        }
                      >
                        {catalog.filter((c) => c.code === row.code || !rows.some((r) => r.code === c.code)).map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <PresetField key={row.comparator === "text" ? "qualitative" : "numeric"}
                      label="Enhet" value={row.unit} onChange={(unit) => edit(i, { unit })}
                      options={catalog.filter((c) => c.code === row.code).map((c) => c.unit)}
                      placeholder={row.comparator === "text" ? "Ingen enhet" : "Välj enhet"}
                      otherLabel="Annan enhet" maxLength={80} required={row.comparator !== "text"} />
                    <label>
                      Resultattyp
                      <select
                        aria-label={`Resultattyp analys ${i + 1}`}
                        value={row.comparator}
                        onChange={(e) => {
                          const comparator = e.target.value as Observation["comparator"];
                            if ((comparator === "text") !== (row.comparator === "text")) {
                              const unit = comparator === "text" ? "" : newObservation(row.code).unit;
                              edit(i, { comparator, value: "", unit });
                            } else {
                              edit(i, { comparator });
                            }
                        }}
                      >
                        {["=", "<", ">", "<=", ">=", "text"].map((x) => (
                          <option key={x} value={x}>{x === "text" ? "Kvalitativt svar" : x}</option>
                        ))}
                      </select>
                    </label>
                    {row.comparator === "text" ? (
                      <PresetField label="Resultat" value={row.value} onChange={(value) => edit(i, { value })}
                        options={qualitativeLabResults} otherLabel="Annat svar" maxLength={120} />
                    ) : (
                      <label>
                        Resultat
                        <input
                          aria-label={`Resultat analys ${i + 1}`}
                          inputMode="decimal"
                          pattern="-?[0-9]+([.,][0-9]+)?"
                          required
                          value={row.value}
                          onChange={(e) => edit(i, { value: e.target.value.replace(",", ".") })}
                          maxLength={120}
                        />
                      </label>
                    )}
                    <label>
                      Referensintervall
                      <div className="result-input">
                        <input
                          aria-label={`Nedre referens analys ${i + 1}`}
                          type="number"
                          step="any"
                          placeholder="Nedre"
                          value={row.referenceLow ?? ""}
                          onChange={(e) =>
                            edit(i, {
                              referenceLow:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                        />
                        <input
                          aria-label={`Övre referens analys ${i + 1}`}
                          type="number"
                          step="any"
                          placeholder="Övre"
                          value={row.referenceHigh ?? ""}
                          onChange={(e) =>
                            edit(i, {
                              referenceHigh:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </div>
                    </label>
                    <label className="full">
                      Referenstext från laboratoriet, vid behov
                      <input
                        maxLength={300}
                        value={row.referenceText}
                        onChange={(e) =>
                          edit(i, { referenceText: e.target.value })
                        }
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="button secondary"
              disabled={!nextAnalysis}
              onClick={() => {
                if (nextAnalysis) setRows([...rows, newObservation(nextAnalysis.code)]);
              }}
            >
              <Plus size={15} />
              Lägg till analys
            </button>
            <p className="footnote">
              Kontrollera enheten mot originalsvaret. Systemet gör ingen
              automatisk enhetskonvertering.
            </p>
          </>
        ) : kind === "vaccination" ? (
          <div className="form-grid">
            <PresetField label="Vaccin" value={vaccine} onChange={(value) => {
              setVaccine(value);
              setDose("");
            }} options={vaccineChoices} placeholder="Välj vaccin" otherLabel="Annat vaccin" maxLength={120} />
            <PresetField key={vaccine} label="Dos" value={dose} onChange={setDose}
              options={vaccineDoseChoices(vaccine)} placeholder={vaccine.trim() ? "Välj dos" : "Välj vaccin först"}
              otherLabel="Annan dos" maxLength={80} disabled={!vaccine.trim()} />
            <label>
              Batchnummer, om känt
              <input
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                maxLength={80}
              />
            </label>
            <PresetField label="Vaccinationsställe" value={place} onChange={setPlace}
              options={vaccinationLocations} otherLabel="Annat vaccinationsställe" maxLength={160} />
          </div>
        ) : (
          <div className="form-grid">
            <label>
              Modalitet
              <select
                value={modality}
                required
                disabled={saving}
                onChange={(e) => {
                  setModality(e.target.value as typeof modality);
                }}
              >
                <option value="" disabled>Välj undersökningstyp</option>
                <option value="CT">Datortomografi (DT/CT)</option>
                <option value="MR">Magnetkamera (MR)</option>
                <option value="US">Ultraljud (UL)</option>
                <option value="XR">Konventionell röntgen</option>
                <option value="OTHER">Annan modalitet</option>
              </select>
            </label>
            <PresetField label="Kroppsdel" value={bodyPart} onChange={setBodyPart}
              options={imagingBodyParts} otherLabel="Annan kroppsdel" maxLength={120} />
            <label className="full">
              Undersöknings-ID från bildtjänsten, om ansluten
              <input
                value={studyId}
                onChange={(e) => setStudyId(e.target.value)}
                maxLength={36}
              />
            </label>
            {canAttachCt && modality && (
              <div className="full ct-archive-field">
                <label>
                  Bifoga bilder (ZIP)
                  <input
                    ref={archiveInput}
                    type="file"
                    accept=".zip,application/zip"
                    disabled={saving}
                    aria-describedby="ct-archive-help"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      discardUpload(false);
                      setError("");
                      if (!file) return;
                      if (!/\.zip$/i.test(file.name) || file.size < 22 || file.size > CT_ARCHIVE_MAX_BYTES) {
                        event.target.value = "";
                        setError("Välj en ZIP-fil på högst 50 MB.");
                        return;
                      }
                      setArchiveFile(file);
                    }}
                  />
                </label>
                <p id="ct-archive-help" className="muted">En ZIP-fil med DICOM-, JPEG- eller PNG-bilder. Högst 50 MB.</p>
                {(archiveFile || archiveId) && (
                  <div className="ct-archive-selection">
                    <span>{archiveFile ? "Filen laddas upp när du sparar." : "ZIP-fil bifogad"}</span>
                    <button type="button" className="text-button" disabled={saving} onClick={() => {
                      discardUpload();
                      setArchiveId(undefined);
                    }}>Ta bort bilaga</button>
                  </div>
                )}
                {uploadProgress !== undefined && (
                  <div className="ct-archive-progress" role="status">
                    <progress aria-label="ZIP-uppladdning" value={uploadProgress} max={100} />
                    {uploadProgress < 100 ? `Laddar upp ZIP-filen… ${uploadProgress} %` : "Kontrollerar och sparar ZIP-filen…"}
                  </div>
                )}
              </div>
            )}
            <label className="full">
              Utlåtande
              <textarea
                required
                value={conclusion}
                onChange={(e) => setConclusion(e.target.value)}
                maxLength={8000}
              />
            </label>
          </div>
        )}
        <label>
          Kommentar som patienten får läsa
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={4000}
          />
        </label>
        {needsReason && (
          <label>
            Orsak till rättelsen
            <input
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          </label>
        )}
        {removing && record && onAnnul && (
          <div className="remove-panel" role="alertdialog" aria-label="Bekräfta borttagning">
            <strong>Ta bort undersökningen</strong>
            <p>
              Utlåtandet{record.payload.archiveId ? " och bilderna" : ""} tas bort från journalen och försvinner för patienten.
              En spärrad kopia med orsaken sparas i loggen. Det går inte att ångra.
            </p>
            <label>
              Orsak
              <input
                value={removeReason}
                maxLength={500}
                onChange={(e) => setRemoveReason(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              />
            </label>
            <label>
              <span>Skriv <b>Ta bort</b> för att bekräfta</span>
              <input
                value={removeWord}
                autoComplete="off"
                onChange={(e) => setRemoveWord(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              />
            </label>
            <div className="remove-actions">
              <button type="button" className="button secondary" disabled={saving} onClick={() => {
                setRemoving(false);
                setRemoveReason("");
                setRemoveWord("");
              }}>
                Avbryt
              </button>
              <button
                type="button"
                className="button danger-fill"
                disabled={saving || removeWord !== "Ta bort" || !removeReason.trim()}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    discardUpload();
                    await onAnnul(removeReason.trim());
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Undersökningen kunde inte tas bort.");
                    setSaving(false);
                  }
                }}
              >
                Ta bort undersökningen
              </button>
            </div>
          </div>
        )}
        <div className="dialog-actions">
          {record && onAnnul && (
            <button type="button" className="button danger" onClick={() => {
              setRemoving(true);
              setTimeout(() => document.querySelector(".remove-panel")?.scrollIntoView({ block: "center", behavior: "smooth" }), 30);
            }} disabled={saving || removing}>
              Ta bort
            </button>
          )}
          <button type="button" className="button secondary" onClick={close} disabled={saving}>
            Avbryt
          </button>
          <button className="button primary" disabled={saving}>
            {saving ? "Sparar…" : "Spara utkast"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function newObservation(code: string): Observation {
  const c = catalog.find((x) => x.code === code)!;
  return {
    code: c.code,
    name: c.name,
    value: "",
    comparator: "=",
    unit: c.unit,
    referenceLow: null,
    referenceHigh: null,
    referenceText: "",
  };
}
