import { useEffect, useState } from "react";
import { adminAction, adminRpc, when } from "../lib/admin";
import { OPP_TYPES, typeLabel } from "../lib/types";
import { Icon } from "../components/Icon";
import { Alert, Spinner } from "../components/ui";
import { AdminTitle } from "./ui";

// deno-lint-ignore no-explicit-any
type Opp = Record<string, any>;

const EDIT_FIELDS: { key: string; label: string; kind?: "type" | "date" | "number" | "long" }[] = [
  { key: "type", label: "Type", kind: "type" },
  { key: "title", label: "Title" },
  { key: "organisation", label: "Organisation" },
  { key: "closing_date", label: "Closing date", kind: "date" },
  { key: "closing_date_text", label: "Closing date wording" },
  { key: "intake_year", label: "Intake year", kind: "number" },
  { key: "location_display", label: "Location" },
  { key: "province", label: "Province" },
  { key: "stipend_text", label: "Stipend" },
  { key: "funding_text", label: "What it covers" },
  { key: "degree_level", label: "Degree level (undergraduate, honours, masters, phd...)" },
  { key: "host_country", label: "Host country" },
  { key: "host_institution", label: "Host institution" },
  { key: "field_of_study_text", label: "Field of study" },
  { key: "other_costs_text", label: "Other costs the applicant pays" },
  { key: "typical_window_text", label: "Usual window" },
  { key: "apply_url", label: "Apply link" },
  { key: "apply_email", label: "Apply email" },
  { key: "how_to_apply", label: "How to apply", kind: "long" },
  { key: "description", label: "Description", kind: "long" },
];

export function Review() {
  const [items, setItems] = useState<Opp[] | null>(null);
  const [status, setStatus] = useState<"pending" | "rejected">("pending");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => {
    setItems(null);
    adminRpc<Opp[]>("admin_review_queue", { p_status: status, p_limit: 100 }).then(setItems).catch((e) => setError(e.message));
  };
  useEffect(load, [status]);

  async function decide(o: Opp, decision: "approve" | "reject" | "trust", extra: Record<string, unknown> = {}) {
    try {
      await adminAction("review", { id: o.id, decision, ...extra });
      setItems((list) => list?.filter((x) => x.id !== o.id) ?? null);
      setNotice(
        decision === "reject" ? `Rejected "${o.title}".`
          : decision === "trust" ? `Approved "${o.title}" and set ${o.source_name} to auto-approve.`
          : `Approved "${o.title}".`,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="animate-rise space-y-5">
      <AdminTitle
        title="Review queue"
        subtitle="Opportunities the crawler wasn't sure about, or from sources not yet trusted. Newest first."
        action={
          <div className="segmented" role="tablist">
            <button type="button" role="tab" aria-selected={status === "pending"} onClick={() => setStatus("pending")}>Pending</button>
            <button type="button" role="tab" aria-selected={status === "rejected"} onClick={() => setStatus("rejected")}>Rejected</button>
          </div>
        }
      />
      {notice && <Alert kind="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && (
        <p className="rounded-2xl bg-white/60 px-5 py-10 text-center text-ink-soft">
          {status === "pending" ? "Nothing waiting for review." : "Nothing rejected."}
        </p>
      )}
      {items?.map((o) => <ReviewCard key={o.id} o={o} readOnly={status === "rejected"} onDecide={decide} />)}
    </div>
  );
}

function ReviewCard({ o, readOnly, onDecide }: {
  o: Opp;
  readOnly: boolean;
  onDecide: (o: Opp, decision: "approve" | "reject" | "trust", extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const eligibility = Object.entries(o.eligibility ?? {}).filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0));
  const value = (k: string) => (k in edits ? edits[k] : o[k]) ?? "";

  return (
    <article className="rounded-3xl bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            {typeLabel(o.type)} · {o.source_name} · found {when(o.first_seen_at)}
          </p>
          <h2 className="mt-1 text-[18px] font-semibold text-ink">{o.title}</h2>
          <p className="text-sm text-ink-soft">{[o.organisation, o.location_display].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right text-xs text-ink-soft">
          <p>Confidence <strong className="tabular-nums text-ink">{o.extraction_confidence ?? "?"}</strong></p>
          <p>{o.closing_date ? `Closes ${o.closing_date}` : o.closing_date_text ?? "No closing date"}</p>
        </div>
      </div>

      {o.review_note && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <strong>Why it's here:</strong> {o.review_note}{!o.source_auto_approve && " · source not set to auto-approve"}
        </p>
      )}

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {[
          ["Stipend / salary", o.stipend_text ?? (o.salary_min ? `R${o.salary_min}–R${o.salary_max} a month` : null)],
          ["Covers", o.funding_text],
          ["Coverage", (o.coverage ?? []).join(", ").replace(/_/g, " ") || null],
          ["Level", o.degree_level],
          ["Study destination", o.is_international ? `${o.host_country ?? "abroad"}${o.host_institution ? ` (${o.host_institution})` : ""}` : o.is_international === false ? "South Africa" : null],
          ["Field", o.field_of_study_text],
          ["Needs an admission offer", o.requires_admission_offer === null || o.requires_admission_offer === undefined ? null : o.requires_admission_offer ? "Yes" : "No"],
          ["Other costs", o.other_costs_text],
          ["Usual window", o.typical_window_text],
          ["Verification", o.verification_status ? `${o.verification_status.replace(/_/g, " ")}${o.trust_score ? ` · trust ${o.trust_score}` : ""}` : null],
          ["Work-back", o.work_back_obligation],
          ["Intake year", o.intake_year],
          ["Reference", o.reference_number],
          ["How to apply", o.how_to_apply],
        ].filter(([, v]) => v).map(([k, v]) => (
          <div key={k as string}><dt className="text-xs text-ink-faint">{k}</dt><dd className="text-ink">{String(v)}</dd></div>
        ))}
        {eligibility.length > 0 && (
          <div className="sm:col-span-2">
            <dt className="text-xs text-ink-faint">Eligibility</dt>
            <dd className="text-ink">{eligibility.map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ")}</dd>
          </div>
        )}
      </dl>
      {o.description && <p className="mt-3 line-clamp-4 text-sm text-ink-soft">{o.description}</p>}

      <div className="mt-3 flex flex-wrap gap-3 text-sm">
        {o.source_url && <a href={o.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand">Source page<Icon name="arrowUpRight" className="h-3.5 w-3.5" /></a>}
        {o.apply_url && <a href={o.apply_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand">Apply link<Icon name="arrowUpRight" className="h-3.5 w-3.5" /></a>}
        {o.apply_email && <span className="text-ink-soft">{o.apply_email}</span>}
      </div>

      {editing && (
        <div className="mt-4 grid gap-3 rounded-2xl bg-black/[0.03] p-4 sm:grid-cols-2">
          {EDIT_FIELDS.map((f) => (
            <label key={f.key} className={f.kind === "long" ? "sm:col-span-2" : ""}>
              <span className="label">{f.label}</span>
              {f.kind === "type" ? (
                <select className="input py-2" value={String(value(f.key))} onChange={(e) => setEdits({ ...edits, [f.key]: e.target.value })}>
                  {OPP_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              ) : f.kind === "long" ? (
                <textarea rows={3} className="input py-2" value={String(value(f.key))} onChange={(e) => setEdits({ ...edits, [f.key]: e.target.value })} />
              ) : (
                <input className="input py-2" type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} value={String(value(f.key))}
                  onChange={(e) => setEdits({ ...edits, [f.key]: f.kind === "number" ? (e.target.value ? Number(e.target.value) : null) : e.target.value || null })} />
              )}
            </label>
          ))}
        </div>
      )}

      {rejecting && (
        <div className="mt-4 flex flex-wrap gap-2">
          <input className="input flex-1 py-2" placeholder="Reason (e.g. not a specific opportunity, shortlist, duplicate)" value={reason}
            onChange={(e) => setReason(e.target.value)} />
          <button type="button" className="btn bg-red-600 py-2 text-sm text-white hover:bg-red-700" onClick={() => onDecide(o, "reject", { note: reason })}>
            Reject
          </button>
          <button type="button" className="btn-secondary py-2 text-sm" onClick={() => setRejecting(false)}>Cancel</button>
        </div>
      )}

      {!readOnly && !rejecting && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-hairline pt-4">
          {editing ? (
            <>
              <button type="button" className="btn-primary py-2 text-sm" onClick={() => onDecide(o, "approve", { edits })}>Save and approve</button>
              <button type="button" className="btn-secondary py-2 text-sm" onClick={() => { setEditing(false); setEdits({}); }}>Cancel</button>
            </>
          ) : (
            <>
              <button type="button" className="btn-primary py-2 text-sm" onClick={() => onDecide(o, "approve")}>Approve</button>
              <button type="button" className="btn-secondary py-2 text-sm" onClick={() => setEditing(true)}>Edit and approve</button>
              <button type="button" className="btn-secondary py-2 text-sm" onClick={() => onDecide(o, "trust")}>Approve and trust {o.source_name}</button>
              <button type="button" className="btn-ghost py-2 text-sm text-red-700 hover:bg-red-50" onClick={() => setRejecting(true)}>Reject</button>
            </>
          )}
        </div>
      )}
      {readOnly && o.review_note && <p className="mt-3 text-sm text-ink-soft">Reason: {o.review_note}</p>}
    </article>
  );
}
