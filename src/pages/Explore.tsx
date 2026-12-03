import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { JOB_TYPES, moneyLine, type OppStatus, type OppType, PROVINCES } from "../lib/types";
import { Icon } from "../components/Icon";
import { NeverPay, OppFilters, StatusBadge, TypeBadge } from "../components/OppBadges";
import { Alert, ago } from "../components/ui";

const PAGE = 20;

interface Result {
  id: number;
  type: OppType;
  title: string;
  organisation: string | null;
  location_display: string | null;
  salary_min_monthly: number | null;
  salary_max_monthly: number | null;
  salary_is_predicted: boolean;
  stipend_text: string | null;
  funding_text: string | null;
  apply_url: string | null;
  how_to_apply: string | null;
  source_url: string | null;
  source_name: string | null;
  last_checked_at: string | null;
  closing_date: string | null;
  status: OppStatus;
  days_left: number | null;
  posted_at: string | null;
  snippet: string | null;
  is_match: boolean;
  total_count: number;
}

export function Explore() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [types, setTypes] = useState<string[]>(params.get("types")?.split(",").filter(Boolean) ?? []);
  const [includeClosed, setIncludeClosed] = useState(params.get("closed") === "1");
  const [province, setProvince] = useState(params.get("province") ?? "");
  const [jobType, setJobType] = useState(params.get("type") ?? "");
  const [remote, setRemote] = useState(params.get("remote") === "1");

  const [results, setResults] = useState<Result[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const requestId = useRef(0);

  async function load(offset: number) {
    const id = ++requestId.current;
    setLoading(true);
    setError(false);
    const { data, error: e } = await supabase.rpc("search_opportunities", {
      p_query: query.trim(),
      p_types: types.length ? types : null,
      p_province: province || null,
      p_job_type: jobType || null,
      p_remote: remote,
      p_include_closed: includeClosed,
      p_limit: PAGE,
      p_offset: offset,
    });
    if (id !== requestId.current) return; // a newer search has started
    setLoading(false);
    if (e) {
      setError(true);
      return;
    }
    const rows = (data as Result[]) ?? [];
    setResults((prev) => (offset === 0 ? rows : [...(prev ?? []), ...rows]));
    if (offset === 0) setTotal(rows[0]?.total_count ?? 0);
  }

  // Search as the user types (debounced) and whenever a filter changes.
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim());
    if (types.length) next.set("types", types.join(","));
    if (includeClosed) next.set("closed", "1");
    if (province) next.set("province", province);
    if (jobType) next.set("type", jobType);
    if (remote) next.set("remote", "1");
    setParams(next, { replace: true });

    const t = setTimeout(() => load(0), query ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, types, includeClosed, province, jobType, remote]);

  const filtered = !!(query.trim() || province || jobType || remote || types.length);
  const jobsOnly = types.length === 1 && types[0] === "job";

  return (
    <div>
      <div className="mb-6 animate-rise">
        <p className="text-[13px] font-semibold uppercase tracking-wider text-ink-faint">Explore</p>
        <h1 className="text-[28px] font-bold tracking-tight text-ink">All opportunities</h1>
        <p className="mt-1 text-[15px] text-ink-soft">
          Jobs, learnerships, internships, apprenticeships and bursaries. For ones chosen for you, see{" "}
          <Link to="/matches" className="font-medium text-brand">My matches</Link>.
        </p>
      </div>

      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint" />
        <input
          type="search"
          inputMode="search"
          aria-label="Search opportunities"
          placeholder="Title, skill, field or organisation"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="input rounded-2xl border-transparent bg-black/[0.05] py-3.5 pl-11 pr-11 focus:bg-white [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            className="absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/20 text-white hover:bg-black/30"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-3 space-y-2">
        <OppFilters types={types} onTypes={setTypes} includeClosed={includeClosed} onIncludeClosed={setIncludeClosed} />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          <label className="chip relative shrink-0 pr-8" aria-pressed={!!province}>
            <span>{province || "All provinces"}</span>
            <Icon name="chevronRight" className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 rotate-90" />
            <select aria-label="Province" value={province} onChange={(e) => setProvince(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0">
              <option value="">All provinces</option>
              {PROVINCES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <button type="button" className="chip shrink-0" aria-pressed={remote} onClick={() => setRemote(!remote)}>Remote</button>
          {jobsOnly && JOB_TYPES.map((t) => (
            <button key={t.value} type="button" className="chip shrink-0" aria-pressed={jobType === t.value}
              onClick={() => setJobType(jobType === t.value ? "" : t.value)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between text-sm text-ink-soft" aria-live="polite">
        <span>
          {results === null
            ? "Searching..."
            : `${total > 1000 ? "1 000+" : total.toLocaleString("en-ZA")} ${total === 1 ? "opportunity" : "opportunities"}${filtered ? "" : includeClosed ? "" : " open now"}`}
        </span>
        {loading && results !== null && (
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/10 border-t-brand" aria-hidden="true" />
        )}
      </div>

      {error && <div className="mt-3"><Alert>Search isn't working right now. Please try again.</Alert></div>}

      {results && results.length > 0 && (
        <>
          <ul className="panel mt-3 divide-y divide-hairline overflow-hidden">
            {results.map((r) => <ResultRow key={r.id} r={r} />)}
          </ul>
          <div className="mt-3 px-1"><NeverPay /></div>
        </>
      )}

      {results && results.length === 0 && !loading && (
        <div className="mt-3 rounded-2xl bg-white/60 px-5 py-10 text-center text-ink-soft">
          Nothing matches that. Try fewer words, clear a filter, or include closed opportunities.
        </div>
      )}

      {results && results.length < total && (
        <div className="mt-5 text-center">
          <button type="button" className="btn-secondary" disabled={loading} onClick={() => load(results.length)}>
            {loading ? "Loading..." : "Show more"}
          </button>
        </div>
      )}
    </div>
  );
}

/** A compact row: deliberately quieter than a match card. */
function ResultRow({ r }: { r: Result }) {
  const money = moneyLine(r);
  const meta = [r.organisation, r.location_display].filter(Boolean).join(" · ");
  const closed = r.status === "expired" || r.status === "withdrawn";
  const href = r.apply_url ?? r.source_url ?? undefined;
  const checked = r.last_checked_at
    ? new Date(r.last_checked_at).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })
    : null;

  return (
    <li className={closed ? "bg-black/[0.015]" : ""}>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-start gap-3 px-4 py-3.5 transition hover:bg-black/[0.02] active:bg-black/[0.04]"
      >
        <div className={`min-w-0 flex-1 ${closed ? "opacity-80" : ""}`}>
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <TypeBadge type={r.type} />
            {r.is_match && (
              <span className="inline-flex items-center gap-1 rounded-full bg-brand/[0.08] px-2 py-0.5 text-[11px] font-semibold text-brand">
                <Icon name="sparkles" className="h-3 w-3" />
                Your match
              </span>
            )}
          </div>
          <h2 className="text-[15px] font-semibold leading-snug text-ink">{r.title}</h2>
          {meta && <p className="truncate text-sm text-ink-soft">{meta}</p>}
          {r.snippet && <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-ink-faint">{r.snippet}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-faint">
            <StatusBadge status={r.status} closingDate={r.closing_date} daysLeft={r.days_left} />
            {money && <span>{money}</span>}
          </div>
          <p className="mt-1.5 text-[11px] text-ink-faint">
            {r.source_name ? `Source: ${r.source_name}${checked ? `, checked ${checked}` : ""}` : r.posted_at ? `Posted ${ago(r.posted_at)?.toLowerCase()}` : ""}
            {!r.apply_url && r.how_to_apply ? ` · ${r.how_to_apply}` : ""}
          </p>
        </div>
        <Icon
          name="arrowUpRight"
          className="mt-1 h-4 w-4 shrink-0 text-ink-faint transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand"
        />
      </a>
      {!closed && (r.type === "bursary" || r.type === "scholarship") && (
        <div className="-mt-1.5 px-4 pb-3">
          <Link to={`/apply/opp/${r.id}`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand hover:underline">
            <Icon name="sparkles" className="h-3.5 w-3.5" />
            Help me apply
          </Link>
        </div>
      )}
    </li>
  );
}
