import { type OppStatus, OPP_TYPES, typeLabel } from "../lib/types";
import { Icon } from "./Icon";

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });

/** One colour per kind of opportunity, shared with the home page. */
export const TYPE_TONE: Record<string, string> = {
  bursary: "bg-go-soft text-go-ink",
  scholarship: "bg-[#e3eefb] text-[#12508f]",
  job: "bg-flare-soft text-flare-ink",
  learnership: "bg-[#dcf2f3] text-[#0a6168]",
  internship: "bg-lilac text-[#6d1a8c]",
  apprenticeship: "bg-[#fdf3d0] text-[#7a5a00]",
};

export function TypeBadge({ type }: { type: string }) {
  return (
    <span className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-[13px] font-bold ${TYPE_TONE[type] ?? "bg-canvas text-ink-soft"}`}>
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
    return <span className="inline-flex rounded-full bg-canvas px-2.5 py-1 text-[13px] font-semibold text-ink-soft">Withdrawn</span>;
  }
  if (status === "expired" && closingDate) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-[13px] font-semibold text-red-800">
        <Icon name="clock" className="h-3.5 w-3.5" />Closed on <strong className="font-bold">{fmtDate(closingDate)}</strong>
      </span>
    );
  }
  if (status === "closing_soon" && closingDate) {
    const d = daysLeft ?? 0;
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-flare-soft px-2.5 py-1 text-[13px] font-bold text-flare-ink">
        <Icon name="clock" className="h-3.5 w-3.5" />
        {d <= 0 ? "Closes today" : d === 1 ? "Closes tomorrow" : `Closes in ${d} days`}
      </span>
    );
  }
  if (status === "open" && closingDate) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-go-soft px-2.5 py-1 text-[13px] font-semibold text-go-ink">
        <Icon name="calendar" className="h-3.5 w-3.5" />Closes {fmtDate(closingDate)}
        {daysLeft !== null && <span className="font-normal">, {daysLeft} days left</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2.5 py-1 text-[13px] text-ink-soft">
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
    <p className="flex items-center gap-1.5 text-[13px] text-ink-faint">
      <Icon name="check" className="h-3.5 w-3.5" />Never pay to apply. Genuine opportunities don't charge applicants.
    </p>
  );
}
