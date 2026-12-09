import { type Match, moneyLine, RECURRING_TYPES } from "../lib/types";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";
import { NeverPay, StatusBadge, TypeBadge } from "./OppBadges";
import { SlipButton, flyToSlip } from "./Bets";
import { ago } from "./ui";
import { useSetting } from "../lib/settings";

const LETTER_RE = /(motivation(al)?\s+letter|letter\s+of\s+motivation|cover(ing)?\s+letter|motivation\s+essay|personal\s+statement)/i;

const human = (s: string | null) => (s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : null);
const checked = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) : null;

interface Props {
  match: Match;
  onOpen?: (m: Match) => void;
  showNew?: boolean;
  index?: number;
}

/** A personal match: the primary card style, led by why it fits. */
export function MatchCard({ match, onOpen, showNew, index = 0 }: Props) {
  const closed = match.status === "expired" || match.status === "withdrawn";
  const letterOn = useSetting("letter_writer_enabled");
  const asksForLetter = LETTER_RE.test(match.how_to_apply ?? "");
  const money = moneyLine(match);
  const facts = [
    match.location_display && { icon: "pin" as const, text: match.location_display },
    money && { icon: "wallet" as const, text: money },
    match.type === "job" && (match.contract_type || match.contract_time) && {
      icon: "briefcase" as const,
      text: [human(match.contract_type), human(match.contract_time)].filter(Boolean).join(", "),
    },
  ].filter(Boolean) as { icon: "pin" | "wallet" | "briefcase"; text: string }[];
  const isNew = showNew && !match.viewed_at && !closed;
  const applyHref = match.apply_url ?? match.source_url;
  const recurring = closed && RECURRING_TYPES.includes(match.type);

  return (
    <article
      className={`card group animate-rise transition duration-300 sm:p-6 ${closed ? "bg-white/70" : "hover:-translate-y-0.5 hover:shadow-lift"}`}
      style={{ animationDelay: `${Math.min(index, 8) * 50}ms` }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <TypeBadge type={match.type} />
        <StatusBadge status={match.status} closingDate={match.closing_date} daysLeft={match.days_left} closingText={match.closing_date_text} />
        {isNew && (
          <span className="inline-flex shrink-0 items-center rounded-full bg-sun px-2.5 py-1 text-[13px] font-bold text-ink">New</span>
        )}
      </div>

      <div className={closed ? "opacity-75" : ""}>
        <p className="mt-3 truncate text-[15px] font-semibold text-ink-soft">{match.organisation ?? "Organisation not stated"}</p>
        <h2 className="mt-0.5 text-[21px] font-bold leading-snug text-ink">{match.title}</h2>

        {facts.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-ink-soft">
            {facts.map((f) => (
              <li key={f.icon} className="inline-flex items-center gap-1.5">
                <Icon name={f.icon} className="h-4 w-4 shrink-0 text-ink-faint" />
                {f.text}
              </li>
            ))}
          </ul>
        )}
        {match.work_back_obligation && (match.type === "bursary" || match.type === "scholarship") && (
          <p className="mt-1.5 text-sm text-ink-soft">Work-back: {match.work_back_obligation}</p>
        )}

        <div className="mt-4 rounded-2xl bg-lilac px-4 py-3.5">
          <p className="text-sm font-bold text-brand">Why this fits you</p>
          <p className="mt-1.5 text-[15px] leading-relaxed text-ink">{match.reason}</p>
        </div>
      </div>

      {closed && (
        <p className="mt-3 rounded-xl bg-red-50/70 px-3 py-2 text-sm text-red-900">
          {match.status === "withdrawn" ? "This opportunity was withdrawn." : `This ${match.type === "job" ? "post" : "programme"} has closed.`}
          {recurring && " Programmes like this often reopen. We'll let you know if it does."}
        </p>
      )}

      {!closed && match.how_to_apply && !match.apply_url && (
        <p className="mt-3 text-sm text-ink-soft"><span className="font-medium text-ink">How to apply:</span> {match.how_to_apply}</p>
      )}

      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1 text-xs text-ink-faint">
          {match.source_name && (
            <p>Source: {match.source_name}{match.last_checked_at && `, checked ${checked(match.last_checked_at)}`}</p>
          )}
          {!match.source_name && match.posted_at && <p>Posted {ago(match.posted_at)?.toLowerCase()}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {!closed && <SlipButton matchId={match.id} onAdded={flyToSlip} />}
        {!closed && (match.type === "bursary" || match.type === "scholarship") && (
          <Link to={`/apply/match/${match.id}`} className="btn-ink">
            Help me apply
          </Link>
        )}
        {!closed && letterOn && match.type !== "bursary" && match.type !== "scholarship" && (
          <Link to={`/letter/match/${match.id}`} className={asksForLetter ? "btn-ink" : "btn-secondary"}>
            {asksForLetter ? `Draft a ${match.type === "job" ? "cover" : "motivation"} letter for me` : `Write a ${match.type === "job" ? "cover" : "motivation"} letter`}
          </Link>
        )}
        {applyHref && (
          <a
            href={applyHref}
            target="_blank"
            rel="noopener noreferrer"
            className={closed ? "btn-secondary" : "btn-primary"}
            onClick={() => onOpen?.(match)}
          >
            {closed ? "View source" : "View and apply"}
            <Icon name="arrowUpRight" className="h-4 w-4" />
          </a>
        )}
        </div>
      </div>
      <div className="mt-3 border-t border-hairline pt-3">
        <NeverPay />
      </div>
    </article>
  );
}
