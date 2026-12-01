// Leads from third-party sites, conflicts with official pages, and the organisation registry
// (bursaries task, sections 9 and 12). Admins only: every read goes through an admin RPC.
import { useEffect, useState } from "react";
import { adminAction, adminRpc, when } from "../lib/admin";
import { Alert, Spinner } from "../components/ui";
import { Panel, StatusPill, Table } from "./ui";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

const STATUSES = ["new", "resolving", "matched_existing", "resolved", "no_official_found", "duplicate", "rejected", "suspected_scam"];

interface LeadRow {
  lead: Json;
  source_slug: string;
  opportunity_title: string | null;
}
interface Stat {
  source_slug: string;
  status: string;
  leads: number;
  lead_accuracy: number | null;
}

export function Leads() {
  const [status, setStatus] = useState<string>("no_official_found");
  const [rows, setRows] = useState<LeadRow[] | null>(null);
  const [stats, setStats] = useState<Stat[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [adding, setAdding] = useState<{ id: number; name: string; domain: string } | null>(null);

  const load = () => {
    setRows(null);
    adminRpc<LeadRow[]>("admin_leads", { p_status: status || null }).then(setRows).catch((e) => setError(e.message));
    adminRpc<Stat[]>("admin_lead_stats").then(setStats).catch(() => undefined);
  };
  useEffect(load, [status]);

  async function act(id: number, decision: string, extra: Json = {}) {
    setBusy(id);
    try {
      await adminAction("lead", { id, decision, ...extra });
      setAdding(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const sources = [...new Set(stats.map((s) => s.source_slug))];
  const count = (slug: string, st: string) => stats.find((s) => s.source_slug === slug && s.status === st)?.leads ?? 0;

  return (
    <div className="space-y-5">
      {error && <Alert>{error}</Alert>}
      <Panel title="Leads by source">
        <p className="mb-3 text-sm text-ink-soft">
          Third-party sites are read only to find leads. Nothing from them is shown to users: a lead becomes an opportunity only
          from its official page, or when you approve it by hand (then it shows as unverified and is never sent in alerts).
        </p>
        <Table head={["Source", ...STATUSES.map((s) => s.replace(/_/g, " ")), "Claims agree"]} empty={sources.length === 0}>
          {sources.map((slug) => (
            <tr key={slug}>
              <td className="px-5 py-2.5 font-mono text-xs">{slug}</td>
              {STATUSES.map((st) => <td key={st} className="px-5 py-2.5 tabular-nums">{count(slug, st) || ""}</td>)}
              <td className="px-5 py-2.5 tabular-nums">
                {stats.find((s) => s.source_slug === slug)?.lead_accuracy != null
                  ? `${Math.round(Number(stats.find((s) => s.source_slug === slug)!.lead_accuracy) * 100)}%`
                  : "—"}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel
        title="Leads"
        action={
          <select className="input w-auto py-1.5 text-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
          </select>
        }
      >
        {!rows ? <Spinner /> : (
          <Table head={["Lead", "Claimed", "Status", ""]} empty={rows.length === 0}>
            {rows.map(({ lead: l, source_slug, opportunity_title }) => (
              <tr key={l.id} className="align-top">
                <td className="px-5 py-2.5">
                  <span className="font-medium text-ink">{l.title}</span>
                  <span className="block text-xs text-ink-soft">{l.organisation_guess ?? "Organisation unclear"} · {l.type_guess} · {source_slug}</span>
                  <a href={l.lead_url} target="_blank" rel="noopener noreferrer" className="block max-w-md truncate text-xs text-brand">{l.lead_url}</a>
                  {(l.official_url_candidates ?? []).map((u: string) => (
                    <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="block max-w-md truncate text-xs text-ink-soft">Points to {u}</a>
                  ))}
                  {l.note && <span className="block text-xs text-ink-faint">{l.note}</span>}
                </td>
                <td className="whitespace-nowrap px-5 py-2.5 text-xs text-ink-soft">
                  {l.claimed?.closing_date && <span className="block">Closes {l.claimed.closing_date}</span>}
                  {l.claimed?.intake_year && <span className="block">Intake {l.claimed.intake_year}</span>}
                  {l.claimed?.host_country && <span className="block">{l.claimed.host_country}</span>}
                  <span className="block text-ink-faint">Seen {when(l.first_seen_at)}</span>
                </td>
                <td className="px-5 py-2.5">
                  <StatusPill status={l.status} />
                  <span className="block text-xs text-ink-faint">{l.attempts} of 3 checks</span>
                  {opportunity_title && <span className="block text-xs text-ink-soft">→ {opportunity_title}</span>}
                </td>
                <td className="whitespace-nowrap px-5 py-2.5 text-right">
                  {!["resolved", "matched_existing", "rejected"].includes(l.status) && (
                    <div className="flex flex-col items-end gap-1">
                      <button type="button" className="btn-ghost py-1 text-sm" disabled={busy === l.id}
                        onClick={() => setAdding({ id: l.id, name: l.organisation_guess ?? "", domain: "" })}>Add organisation</button>
                      <button type="button" className="btn-ghost py-1 text-sm" disabled={busy === l.id}
                        onClick={() => confirm("Publish this lead without an official page? It will show as unverified and never be sent in alerts.") && act(l.id, "approve_manual")}>
                        Approve manually
                      </button>
                      <button type="button" className="btn-ghost py-1 text-sm text-red-700" disabled={busy === l.id} onClick={() => act(l.id, "reject")}>Reject</button>
                    </div>
                  )}
                  {adding && adding.id === l.id && (
                    <form className="mt-2 flex flex-col items-end gap-1" onSubmit={(e) => { e.preventDefault(); act(l.id, "add_org", { org_name: adding.name, domain: adding.domain }); }}>
                      <input className="input py-1 text-sm" placeholder="Organisation" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
                      <input className="input py-1 text-sm" placeholder="Official domain, e.g. weathersa.co.za" value={adding.domain} onChange={(e) => setAdding({ ...adding, domain: e.target.value })} />
                      <button type="submit" className="btn-primary py-1 text-sm">Save and check again</button>
                    </form>
                  )}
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

interface ConflictRow {
  evidence: Json;
  opportunity_id: number;
  title: string;
  organisation: string | null;
  closing_date: string | null;
  intake_year: number | null;
  official_url: string | null;
  trust_score: number | null;
}

const FIELD: Record<string, string> = {
  closing_date: "Closing date", intake_year: "Intake year", host_country: "Host country", apply_domain: "Apply link", fee_statement: "Fees",
};

export function Conflicts() {
  const [rows, setRows] = useState<ConflictRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminRpc<ConflictRow[]>("admin_conflicts").then(setRows).catch((e) => setError(e.message));
  }, []);
  if (error) return <Alert>{error}</Alert>;
  if (!rows) return <Spinner />;
  return (
    <Panel title="Third-party claims that disagree with the official page">
      <p className="mb-3 text-sm text-ink-soft">The official value is always the one stored and shown. "Explained" means the official page itself mentions the other value (for example a returning-applicant deadline).</p>
      <Table head={["Opportunity", "Field", "Third party says", "Official", "Trust"]} empty={rows.length === 0}>
        {rows.flatMap((r) =>
          (Object.entries(r.evidence.conflicts ?? {}) as [string, [unknown, unknown]][]).map(([field, [claimed, official]]) => {
            const explained = (r.evidence.observed_fields?.explained ?? []).includes(field);
            return (
              <tr key={`${r.evidence.id}-${field}`} className="align-top">
                <td className="px-5 py-2.5">
                  <span className="font-medium text-ink">{r.title}</span>
                  <span className="block text-xs text-ink-soft">{r.organisation}</span>
                  {r.official_url && <a href={r.official_url} target="_blank" rel="noopener noreferrer" className="block max-w-xs truncate text-xs text-brand">Official page</a>}
                  <a href={r.evidence.url} target="_blank" rel="noopener noreferrer" className="block max-w-xs truncate text-xs text-ink-soft">Third party: {r.evidence.url}</a>
                </td>
                <td className="px-5 py-2.5">{FIELD[field] ?? field}{explained && <span className="block text-xs text-green-700">Explained</span>}</td>
                <td className="px-5 py-2.5 text-ink-soft">{String(claimed)}</td>
                <td className="px-5 py-2.5 font-medium text-ink">{String(official)}</td>
                <td className="px-5 py-2.5 tabular-nums">{r.trust_score ?? "—"}</td>
              </tr>
            );
          })
        )}
      </Table>
    </Panel>
  );
}

// ---------------------------------------------------------------------------

interface Org {
  id: number;
  name: string;
  aliases: string[];
  official_domains: string[];
  apply_domains: string[];
  careers_urls: string[];
  created_by: string;
}

export function Organisations() {
  const [rows, setRows] = useState<Org[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<Org> & { id?: number } | null>(null);
  const load = () => adminRpc<Org[]>("admin_organisations").then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function save() {
    if (!editing) return;
    try {
      await adminAction("organisation", {
        id: editing.id,
        patch: {
          name: editing.name,
          aliases: editing.aliases,
          official_domains: editing.official_domains,
          apply_domains: editing.apply_domains,
          careers_urls: editing.careers_urls,
        },
      });
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const listField = (key: "aliases" | "official_domains" | "apply_domains" | "careers_urls", label: string) => (
    <label className="block text-sm">
      <span className="text-ink-soft">{label}</span>
      <input className="input mt-1" value={(editing?.[key] ?? []).join(", ")}
        onChange={(e) => setEditing({ ...editing, [key]: e.target.value.split(/[\s,]+/).filter(Boolean) })} />
    </label>
  );

  if (!rows) return error ? <Alert>{error}</Alert> : <Spinner />;
  return (
    <Panel title="Organisations" action={<button type="button" className="btn-primary py-1.5 text-sm" onClick={() => setEditing({ name: "", aliases: [], official_domains: [], apply_domains: [], careers_urls: [] })}>Add</button>}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-3 text-sm text-ink-soft">Official domains decide which pages count as official when a lead is checked. Apply domains are where applications may be sent.</p>
      {editing && (
        <form className="mb-4 grid gap-3 rounded-2xl bg-black/[0.03] p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label className="block text-sm">
            <span className="text-ink-soft">Name</span>
            <input className="input mt-1" required value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </label>
          {listField("aliases", "Other names (comma separated)")}
          {listField("official_domains", "Official domains")}
          {listField("apply_domains", "Apply domains")}
          {listField("careers_urls", "Bursary or careers pages")}
          <div className="flex items-end justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="btn-primary">Save</button>
          </div>
        </form>
      )}
      <Table head={["Organisation", "Official domains", "Apply domains", ""]} empty={rows.length === 0}>
        {rows.map((o) => (
          <tr key={o.id} className="align-top">
            <td className="px-5 py-2.5"><span className="font-medium text-ink">{o.name}</span>
              {o.aliases.length > 0 && <span className="block text-xs text-ink-soft">{o.aliases.join(", ")}</span>}</td>
            <td className="px-5 py-2.5 font-mono text-xs">{o.official_domains.join(", ") || "—"}</td>
            <td className="px-5 py-2.5 font-mono text-xs">{o.apply_domains.join(", ") || "—"}</td>
            <td className="px-5 py-2.5 text-right"><button type="button" className="btn-ghost py-1 text-sm" onClick={() => setEditing(o)}>Edit</button></td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}
