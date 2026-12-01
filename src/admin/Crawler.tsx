import { useEffect, useState } from "react";
import { adminAction, adminRpc, fmt, when } from "../lib/admin";
import { Icon } from "../components/Icon";
import { Alert, Spinner } from "../components/ui";
import { AdminTitle, Panel, StatusPill, Switch, Table } from "./ui";
import { Conflicts, Leads, Organisations } from "./Leads";

type Tab = "sources" | "log" | "leads" | "conflicts" | "orgs" | "suggestions" | "fees";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

interface SourceRow {
  source: Json;
  opportunities: number;
  pending: number;
  last_run_events: Record<string, number>;
}

interface Run {
  id: number;
  started_at: string;
  finished_at: string | null;
  trigger: string;
  sources_attempted: number;
  pages_fetched: number;
  extractions: number;
  inserted: number;
  updated: number;
  flagged: number;
  errors: { source: string; error: string }[];
}

interface LogRow {
  id: number;
  run_id: number;
  source_slug: string | null;
  url: string | null;
  event: string;
  detail: Json | null;
  created_at: string;
}

// Events that need a person's attention (addendum section 12).
const LOUD: Record<string, string> = {
  robots_would_block: "bg-amber-50 text-amber-900",
  login_wall: "bg-amber-50 text-amber-900",
  bot_check: "bg-red-50 text-red-800",
  extraction_failed: "bg-red-50 text-red-800",
  source_failed: "bg-red-50 text-red-800",
  validation_rejected: "bg-black/[0.05] text-ink-soft",
};

export function Crawler() {
  const [tab, setTab] = useState<Tab>("sources");
  return (
    <div className="animate-rise space-y-5">
      <AdminTitle
        title="Crawler"
        subtitle="Official sites crawled daily by GitHub Actions. robots.txt is logged, not enforced, until RESPECT_ROBOTS is true."
        action={
          <div className="segmented" role="tablist">
            {([["sources", "Sources"], ["log", "Crawl log"], ["leads", "Leads"], ["conflicts", "Conflicts"], ["orgs", "Organisations"], ["suggestions", "Suggestions"], ["fees", "Fee warnings"]] as [Tab, string][]).map(([t, l]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>
            ))}
          </div>
        }
      />
      {tab === "sources" && <Sources />}
      {tab === "log" && <CrawlLog />}
      {tab === "leads" && <Leads />}
      {tab === "conflicts" && <Conflicts />}
      {tab === "orgs" && <Organisations />}
      {tab === "suggestions" && <Suggestions />}
      {tab === "fees" && <FeeWarnings />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Sources() {
  const [rows, setRows] = useState<SourceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = () => adminRpc<SourceRow[]>("admin_sources").then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function update(slug: string, patch: Json) {
    try {
      await adminAction("update_source", { slug, patch });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (error) return <Alert>{error}</Alert>;
  if (!rows) return <Spinner />;

  return (
    <div className="space-y-3">
      {rows.map(({ source: s, opportunities, pending, last_run_events }) => (
        <article key={s.slug} className="rounded-3xl bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[17px] font-semibold text-ink">{s.name}</h2>
                <StatusPill status={s.status === "active" ? "ready" : s.status === "broken" ? "failed" : s.status} />
                <span className="font-mono text-xs text-ink-faint">{s.slug}</span>
                {s.tier && <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-xs text-ink-soft">Tier {s.tier}{s.discovery_only ? " · leads only" : ""}</span>}
              </div>
              <p className="mt-0.5 text-sm text-ink-soft">
                {s.kind.replace(/_/g, " ")} · {s.fetch_method} · every {s.crawl_frequency_hours}h · {s.opp_types.join(", ") || "no opportunities"}
              </p>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className="text-ink-soft">Enabled</span>
              <Switch label={`Enable ${s.name}`} checked={s.enabled} onChange={(v) => update(s.slug, { enabled: v })} />
            </div>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-ink-faint">Last crawl</dt><dd>{when(s.last_crawled_at)}</dd></div>
            <div><dt className="text-xs text-ink-faint">Last success</dt><dd>{when(s.last_success_at)}</dd></div>
            <div><dt className="text-xs text-ink-faint">Opportunities</dt><dd className="tabular-nums">{fmt(opportunities)}{pending ? ` · ${pending} pending` : ""}</dd></div>
            <div>
              <dt className="text-xs text-ink-faint">Terms of use</dt>
              <dd>
                <select aria-label="Terms status" className="rounded-lg border border-hairline bg-white px-2 py-1 text-sm" value={s.terms_status}
                  onChange={(e) => update(s.slug, { terms_status: e.target.value })}>
                  {["unchecked", "ok", "ask_permission", "manual_only"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
                </select>
              </dd>
            </div>
          </dl>

          {s.status_reason && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{s.status_reason}</p>}
          {s.last_error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{s.last_error}</p>}
          {s.hints?.notes && <p className="mt-2 text-xs text-ink-faint">{s.hints.notes}</p>}
          {Object.keys(last_run_events).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.entries(last_run_events).map(([e, n]) => (
                <span key={e} className={`rounded-full px-2 py-0.5 text-xs ${LOUD[e] ?? "bg-black/[0.04] text-ink-soft"}`}>{e.replace(/_/g, " ")} {n}</span>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-hairline pt-4">
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <Switch label="Auto-approve" checked={s.auto_approve} onChange={(v) => update(s.slug, { auto_approve: v })} />
              Auto-approve
            </label>
            {s.status !== "active" && (
              <button type="button" className="btn-secondary py-1.5 text-sm" onClick={() => update(s.slug, { status: "active" })}>Mark active again</button>
            )}
            {s.status === "active" && (
              <button type="button" className="btn-ghost py-1.5 text-sm" onClick={() => update(s.slug, { status: "paused" })}>Pause</button>
            )}
            <button type="button" className="btn-ghost py-1.5 text-sm" onClick={() => setOpen(open === s.slug ? null : s.slug)}>
              {open === s.slug ? "Close" : "Edit URLs and hints · Run now"}
            </button>
          </div>
          {open === s.slug && <SourceEditor source={s} onSave={(patch) => update(s.slug, patch)} />}
        </article>
      ))}
    </div>
  );
}

function SourceEditor({ source, onSave }: { source: Json; onSave: (patch: Json) => Promise<void> }) {
  const [urls, setUrls] = useState((source.start_urls ?? []).join("\n"));
  const [hints, setHints] = useState(JSON.stringify(source.hints ?? {}, null, 2));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const command = `gh workflow run crawl.yml -f source=${source.slug} -f force=true`;

  return (
    <div className="mt-4 space-y-3 rounded-2xl bg-black/[0.03] p-4">
      <label className="block">
        <span className="label">Start URLs (one per line)</span>
        <textarea rows={3} className="input font-mono text-sm" value={urls} onChange={(e) => setUrls(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Hints (JSON: link_patterns, mode, notes)</span>
        <textarea rows={6} className="input font-mono text-sm" value={hints} onChange={(e) => setHints(e.target.value)} />
      </label>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary py-2 text-sm" onClick={() => {
          try {
            onSave({ start_urls: urls.split("\n").map((u: string) => u.trim()).filter(Boolean), hints: JSON.parse(hints) });
            setError(null);
          } catch {
            setError("Hints must be valid JSON.");
          }
        }}>Save</button>
      </div>
      <div>
        <p className="label">Run now (GitHub Actions)</p>
        <button type="button" className="inline-flex max-w-full items-center gap-2 rounded-xl bg-white px-3 py-2 text-left font-mono text-xs text-ink shadow-sm"
          onClick={() => navigator.clipboard?.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
          <span className="truncate">{command}</span>
          <span className="shrink-0 font-sans font-medium text-brand">{copied ? "Copied" : <Icon name="copy" className="h-4 w-4" />}</span>
        </button>
        <p className="mt-1 text-xs text-ink-faint">Or open the repository's Actions tab, choose Crawl, then Run workflow with this source.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function CrawlLog() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [events, setEvents] = useState<LogRow[] | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminRpc<Run[]>("admin_crawl_runs", { p_limit: 20 }).then((r) => {
      setRuns(r);
      if (r[0]) setSelected(r[0].id);
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (selected === null) return;
    setEvents(null);
    adminRpc<LogRow[]>("admin_crawl_log", { p_run_id: selected, p_events: onlyProblems ? Object.keys(LOUD) : null, p_limit: 500 })
      .then(setEvents).catch((e) => setError(e.message));
  }, [selected, onlyProblems]);

  if (error) return <Alert>{error}</Alert>;
  if (!runs) return <Spinner />;
  if (runs.length === 0) return <p className="rounded-2xl bg-white/60 px-5 py-10 text-center text-ink-soft">No crawl runs yet.</p>;

  return (
    <div className="space-y-4">
      <Panel title="Recent runs">
        <Table head={["Started", "Trigger", "Sources", "Pages", "Gemini calls", "New", "Updated", "Flagged", "Errors"]}>
          {runs.map((r) => (
            <tr key={r.id} className={`cursor-pointer ${selected === r.id ? "bg-brand/[0.05]" : "hover:bg-black/[0.02]"}`} onClick={() => setSelected(r.id)}>
              <td className="whitespace-nowrap px-5 py-2.5">{when(r.started_at)}{!r.finished_at && " (running)"}</td>
              <td className="px-5 py-2.5 text-ink-soft">{r.trigger}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.sources_attempted}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.pages_fetched}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.extractions}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.inserted}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.updated}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.flagged}</td>
              <td className="px-5 py-2.5 tabular-nums">{r.errors?.length ? <span className="text-red-700">{r.errors.length}</span> : 0}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="Events" action={
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
          Only things to look at
        </label>
      }>
        {!events ? <Spinner /> : (
          <Table head={["Time", "Source", "Event", "Detail"]} empty={events.length === 0}>
            {events.map((e) => (
              <tr key={e.id} className="align-top">
                <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft">{when(e.created_at)}</td>
                <td className="px-5 py-2.5 font-mono text-xs">{e.source_slug}</td>
                <td className="px-5 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${LOUD[e.event] ?? "bg-black/[0.04] text-ink-soft"}`}>{e.event.replace(/_/g, " ")}</span>
                </td>
                <td className="max-w-[28rem] px-5 py-2.5 text-xs text-ink-soft">
                  {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" className="block truncate text-brand">{e.url}</a>}
                  {e.detail && <span className="break-words">{Object.entries(e.detail).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ")}</span>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Suggestion {
  id: number;
  name: string;
  abbreviation: string | null;
  website: string | null;
  sample_url: string | null;
  from_lead_id: number | null;
}

function Suggestions() {
  const [rows, setRows] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => adminRpc<Suggestion[]>("admin_suggestions").then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function decide(id: number, decision: "add" | "dismiss") {
    try {
      await adminAction("suggestion", { id, decision });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (error) return <Alert>{error}</Alert>;
  if (!rows) return <Spinner />;
  return (
    <Panel title="Suggested sources and organisations">
      <p className="mb-3 text-sm text-ink-soft">From directories: add one as a source (it starts paused; check the start URL and hints, then mark it active). From a lead: adding it records the organisation and its official domain, and the lead is checked again.</p>
      <Table head={["Organisation", "Website", ""]} empty={rows.length === 0}>
        {rows.map((s) => (
          <tr key={s.id}>
            <td className="px-5 py-2.5"><span className="font-medium text-ink">{s.abbreviation ?? s.name}</span><span className="block text-xs text-ink-soft">{s.name}</span></td>
            <td className="px-5 py-2.5">
              {s.website && <a href={s.website.startsWith("http") ? s.website : `https://${s.website}`} target="_blank" rel="noopener noreferrer" className="text-brand">{s.website}</a>}
              {s.sample_url && <a href={s.sample_url} target="_blank" rel="noopener noreferrer" className="block max-w-xs truncate text-xs text-ink-soft">Found at {s.sample_url}</a>}
            </td>
            <td className="whitespace-nowrap px-5 py-2.5 text-right">
              <button type="button" className="btn-primary py-1.5 text-sm" onClick={() => decide(s.id, "add")}>{s.from_lead_id ? "Add organisation" : "Add as source"}</button>
              <button type="button" className="btn-ghost ml-1 py-1.5 text-sm" onClick={() => decide(s.id, "dismiss")}>Dismiss</button>
            </td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

function FeeWarnings() {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminRpc<LogRow[]>("admin_crawl_log", { p_events: ["validation_rejected"], p_limit: 500 })
      .then((r) => setRows(r.filter((x) => ["mentions_fee", "scam_signals", "free_mail_contact", "lookalike_domain"].includes(x.detail?.reason))))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!rows) return <Spinner />;
  return (
    <Panel title="Rejected for fees or scam signals">
      <p className="mb-3 text-sm text-ink-soft">These never reach users. Check them by hand in case a genuine opportunity was caught.</p>
      <Table head={["Found", "Source", "Opportunity", "Reason"]} empty={rows.length === 0}>
        {rows.map((r) => (
          <tr key={r.id} className="align-top">
            <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft">{when(r.created_at)}</td>
            <td className="px-5 py-2.5 font-mono text-xs">{r.source_slug}</td>
            <td className="px-5 py-2.5">
              <span className="font-medium text-ink">{r.detail?.title}</span>
              <span className="block text-xs text-ink-soft">{r.detail?.organisation}</span>
              {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-brand">{r.url}</a>}
            </td>
            <td className="px-5 py-2.5"><StatusPill status={String(r.detail?.reason ?? "rejected")} /></td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}
