import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { loadSlip, setInSlip, setStage, type SlipItem, type Stage, STAGES, useSlip } from "../lib/slip";
import { useSetting } from "../lib/settings";
import { formatSalary } from "../lib/types";
import { Countdown } from "../components/Bets";
import { Icon } from "../components/Icon";
import { NeverPay, StatusBadge, TypeBadge } from "../components/OppBadges";
import { Alert, PageTitle, Spinner } from "../components/ui";

const live = (i: SlipItem) => i.status !== "expired" && i.status !== "withdrawn";
const FUNDING = ["bursary", "scholarship"];
const todo = (i: SlipItem) => live(i) && (i.stage === "saved" || i.stage === "preparing");
const done = (i: SlipItem) => i.stage === "offer" || i.stage === "unsuccessful" || (!live(i) && (i.stage === "saved" || i.stage === "preparing"));

const VIEWS = [
  { id: "all", label: "All", test: () => true },
  { id: "todo", label: "To do", test: todo },
  { id: "applied", label: "Applied", test: (i: SlipItem) => i.stage === "applied" },
  { id: "interview", label: "Interviews", test: (i: SlipItem) => i.stage === "interview" },
  { id: "done", label: "Done", test: done },
] as const;
type View = (typeof VIEWS)[number]["id"];

function money(i: SlipItem) {
  if (i.type === "job") return i.salary_min_monthly || i.salary_max_monthly ? formatSalary({ ...i, salary_is_predicted: false }) : null;
  return FUNDING.includes(i.type) ? i.funding_text : i.stipend_text;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short" });

/** My Slip: the user's saved opportunities, tracked from saved to applied to interview. */
export function Slip() {
  const { items } = useSlip();
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("all");
  useEffect(() => { loadSlip(true); }, []);

  const all = items ?? [];
  const counts = Object.fromEntries(VIEWS.map((v) => [v.id, all.filter(v.test).length])) as Record<View, number>;
  const shown = all.filter(VIEWS.find((v) => v.id === view)!.test);
  // Things to act on first: open ones still to apply for, soonest closing; then the rest.
  const ordered = [...shown].sort((a, b) => Number(todo(b)) - Number(todo(a)) || Number(live(b)) - Number(live(a)));

  async function act(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      loadSlip(true);
    }
  }

  return (
    <div>
      <PageTitle
        title="My Slip"
        subtitle={all.length > 0
          ? counts.todo > 0
            ? `${counts.todo} still to apply for, soonest closing first. Move each one along as you go.`
            : "Everything here is on its way. Keep each one up to date as you hear back."
          : "The opportunities you've picked, from saved to applied to interview."}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!items && <Spinner label="Loading your slip" />}

      {items && all.length === 0 && (
        <div className="card py-10 text-center">
          <p className="text-[17px] text-ink-soft">Your slip is empty. Tap + on any match or listing to add it here.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to="/matches" className="btn-primary">See my matches</Link>
            <Link to="/explore" className="btn-secondary">Explore</Link>
          </div>
        </div>
      )}

      {all.length > 0 && (
        <div role="tablist" aria-label="Filter My Slip" className="-mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {VIEWS.filter((v) => v.id === "all" || counts[v.id] > 0 || v.id === view).map((v) => (
            <button key={v.id} role="tab" type="button" aria-selected={view === v.id} onClick={() => setView(v.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-[15px] font-bold transition ${view === v.id ? "bg-ink text-white" : "bg-white text-ink shadow-card hover:bg-lilac"}`}>
              {v.label} <span className={view === v.id ? "text-white/70" : "text-ink-faint"}>{counts[v.id]}</span>
            </button>
          ))}
        </div>
      )}

      {ordered.length > 0 && (
        <ul className="space-y-3">
          {ordered.map((i) => (
            <Row key={i.opportunity_id} i={i}
              onStage={(s) => act(() => setStage(i.opportunity_id, s))}
              onRemove={() => act(() => setInSlip(false, { opportunityId: i.opportunity_id }, true))} />
          ))}
        </ul>
      )}
      {items && all.length > 0 && shown.length === 0 && <p className="card text-ink-soft">Nothing here right now.</p>}
      {items && all.length > 0 && <div className="mt-4 px-1"><NeverPay /></div>}
    </div>
  );
}

/** The four steps most applications go through, with the current one filled in. */
function Track({ stage }: { stage: Stage }) {
  const steps: Stage[] = ["saved", "preparing", "applied", "interview"];
  const at = stage === "offer" || stage === "unsuccessful" ? 4 : steps.indexOf(stage);
  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      {steps.map((s, n) => (
        <span key={s} className={`h-1.5 w-7 rounded-full sm:w-9 ${n <= at ? (stage === "unsuccessful" ? "bg-ink-faint" : "bg-go") : "bg-hairline"}`} />
      ))}
      {(stage === "offer" || stage === "unsuccessful") && (
        <span className={`ml-1 h-1.5 w-7 rounded-full sm:w-9 ${stage === "offer" ? "bg-sun" : "bg-ink-faint"}`} />
      )}
    </div>
  );
}

function Row({ i, onStage, onRemove }: { i: SlipItem; onStage: (s: Stage) => void; onRemove: () => void }) {
  const letterOn = useSetting("letter_writer_enabled");
  const practiceOn = useSetting("interview_practice_enabled");
  const isLive = live(i);
  const href = i.apply_url ?? i.source_url;
  const funding = FUNDING.includes(i.type);
  const facts = [i.organisation, i.location_display, money(i)].filter((x): x is string => !!x);
  const ref = i.match_id ? `match/${i.match_id}` : `opp/${i.opportunity_id}`;
  const letterKind = i.type === "job" ? "cover" : "motivation";
  const toApply = todo(i);
  const urgent = toApply && i.days_left != null && i.days_left <= 5;
  const stageLabel = STAGES.find((s) => s.id === i.stage)?.label ?? "Saved";

  // Letter button: open the saved one, else offer to draft, loudest when the listing asks for one.
  const letter = i.letter_updated_at
    ? <Link to={`/letter/${ref}`} className="btn-secondary"><Icon name="document" className="h-4 w-4" />Open my letter</Link>
    : letterOn && toApply
      ? <Link to={`/letter/${ref}`} className={i.asks_for_letter ? "btn-ink" : "btn-secondary"}>
          <Icon name="pen" className="h-4 w-4" />{i.asks_for_letter ? `Draft a ${letterKind} letter for me` : `Write a ${letterKind} letter`}
        </Link>
      : null;

  const practice = practiceOn && (i.stage === "applied" || i.stage === "interview")
    ? <Link to={`/interview/${ref}`} className={i.stage === "interview" ? "btn-ink" : "btn-secondary"}>
        <Icon name="mic" className="h-4 w-4" />{i.practice_count > 0 ? "Practise again" : "Practise my interview"}
      </Link>
    : null;

  return (
    <li className={`card sm:p-6 ${isLive || !toApply ? "" : "bg-white/70"}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={i.type} />
            {(!isLive || !i.closing_date) && toApply && <StatusBadge status={i.status} closingDate={i.closing_date} daysLeft={i.days_left} />}
          </div>
          <h3 className={`mt-2.5 text-[19px] font-bold leading-snug ${isLive || !toApply ? "" : "opacity-75"}`}>{i.title}</h3>
          {facts.length > 0 && <p className="mt-0.5 text-[15px] text-ink-soft">{facts.join(", ")}</p>}
        </div>
        {toApply && i.closing_date && <Countdown closingDate={i.closing_date} />}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Track stage={i.stage} />
        <label className="relative inline-flex items-center">
          <span className="sr-only">Stage for {i.title}</span>
          <select value={i.stage} onChange={(e) => onStage(e.target.value as Stage)}
            className="appearance-none rounded-full bg-canvas py-1.5 pl-3.5 pr-8 text-[14px] font-bold text-ink outline-none transition hover:bg-lilac focus-visible:ring-4 focus-visible:ring-ink/20">
            {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <Icon name="chevronRight" className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 rotate-90 text-ink-soft" />
        </label>
        {!toApply && <span className="text-[13px] text-ink-faint">{stageLabel} since {shortDate(i.stage_updated_at)}</span>}
        {i.practice_count > 0 && <span className="text-[13px] text-ink-faint">Practised {i.practice_count === 1 ? "once" : `${i.practice_count} times`}</span>}
      </div>

      {urgent && (
        <p className="mt-3 rounded-2xl bg-flare-soft px-4 py-2.5 text-[14px] font-semibold text-flare-ink">
          {i.days_left === 0 ? "Closes today" : i.days_left === 1 ? "Closes tomorrow" : `Closes in ${i.days_left} days`} and it's not marked as applied yet.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {letter}
        {practice}
        {isLive && toApply && funding && <Link to={`/apply/${ref}`} className="btn-secondary">Help me apply</Link>}
        {href && toApply && (
          <a href={href} target="_blank" rel="noopener noreferrer" className={isLive ? "btn-primary" : "btn-secondary"}>
            {isLive ? "View and apply" : "View source"}
            <Icon name="arrowUpRight" className="h-4 w-4" />
          </a>
        )}
        {isLive && toApply && (
          <button type="button" onClick={() => onStage("applied")} className="btn-ghost text-go-ink hover:bg-go-soft">
            <Icon name="check" className="h-4 w-4" />I've applied
          </button>
        )}
        <button type="button" onClick={onRemove} className="btn-ghost ml-auto text-ink-soft hover:text-ink">Remove</button>
      </div>
    </li>
  );
}
