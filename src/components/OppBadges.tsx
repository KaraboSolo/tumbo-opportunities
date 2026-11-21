import { type OppStatus, OPP_TYPES, typeLabel } from "../lib/types";
import { Icon } from "./Icon";

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });

export function TypeBadge({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
      {typeLabel(type)}
    </span>
  );
}

/**
 * Expiry badge (addendum section 7): open green, closing soon amber, expired red with the
 * date in bold, unknown grey. Text always carries the meaning, not colour alone.
 */
export function StatusBadge({ status, closingDate, daysLeft, closingText }: {
  status: OppStatus;
  closingDate: string | null;
  daysLeft: number | null;
  closingText?: string | null;
}) {
  if (status === "withdrawn") {
    return <span className="inline-flex rounded-full bg-black/[0.06] px-2.5 py-1 text-xs font-medium text-ink-soft">Withdrawn</span>;
  }
  if (status === "expired" && closingDate) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs text-red-800 ring-1 ring-red-200">
        <Icon name="clock" className="h-3.5 w-3.5" />Closed on <strong className="font-bold">{fmtDate(closingDate)}</strong>
      </span>
    );
  }
  if (status === "closing_soon" && closingDate) {
    const d = daysLeft ?? 0;
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
        <Icon name="clock" className="h-3.5 w-3.5" />
        {d <= 0 ? "Closes today" : d === 1 ? "Closes tomorrow" : `Closes in ${d} days`}
      </span>
    );
  }
  if (status === "open" && closingDate) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-800 ring-1 ring-green-200">
        <Icon name="calendar" className="h-3.5 w-3.5" />Closes {fmtDate(closingDate)}
        {daysLeft !== null && <span className="font-normal text-green-700">· {daysLeft} days left</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2.5 py-1 text-xs text-ink-soft">
      {closingText ? closingText : "Closing date not stated, check the source"}
    </span>
  );
}

/** Type chips plus the "Include closed" toggle, shared by My matches, Results and Explore. */
export function OppFilters({ types, onTypes, includeClosed, onIncludeClosed, counts }: {
  types: string[];
  onTypes: (t: string[]) => void;
  includeClosed: boolean;
  onIncludeClosed: (v: boolean) => void;
  counts?: Record<string, number>;
}) {
  const visible = counts ? OPP_TYPES.filter((t) => (counts[t.value] ?? 0) > 0) : OPP_TYPES;
  const toggle = (v: string) => onTypes(types.includes(v) ? types.filter((x) => x !== v) : [...types, v]);
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="group" aria-label="Filter by type">
      <button type="button" className="chip shrink-0" aria-pressed={types.length === 0} onClick={() => onTypes([])}>All types</button>
      {visible.map((t) => (
        <button key={t.value} type="button" className="chip shrink-0" aria-pressed={types.includes(t.value)} onClick={() => toggle(t.value)}>
          {t.plural}
          {counts && <span className="text-xs opacity-60">{counts[t.value] ?? 0}</span>}
        </button>
      ))}
      <span className="mx-1 w-px shrink-0 bg-hairline" aria-hidden="true" />
      <button type="button" className="chip shrink-0" aria-pressed={includeClosed} onClick={() => onIncludeClosed(!includeClosed)}>
        Include closed
      </button>
    </div>
  );
}

/** The fraud warning shown on every card (addendum section 14). */
export function NeverPay() {
  return (
    <p className="flex items-center gap-1.5 text-[11px] text-ink-faint">
      <Icon name="check" className="h-3.5 w-3.5" />Never pay to apply. Genuine opportunities don't charge applicants.
    </p>
  );
}
