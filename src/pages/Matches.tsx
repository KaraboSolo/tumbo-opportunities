import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { byStatus, type Match } from "../lib/types";
import { MatchCard } from "../components/MatchCard";
import { OppFilters } from "../components/OppBadges";
import { Icon } from "../components/Icon";
import { Alert, PageTitle, Spinner } from "../components/ui";

/** Loads my_matches and applies the type and status filters (addendum section 7). */
export function useMatches() {
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    supabase
      .from("my_matches")
      .select("*")
      .then(({ data, error: e }) => {
        if (e) setError(true);
        else setMatches(((data as Match[]) ?? []).sort(byStatus));
      });
  }, []);
  return { matches, setMatches, error };
}

const isClosed = (m: Match) => m.status === "expired" || m.status === "withdrawn";

export function Matches() {
  const { matches, setMatches, error } = useMatches();
  const [types, setTypes] = useState<string[]>([]);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [newOnly, setNewOnly] = useState(false);

  const markViewed = (m: Match) => {
    if (m.viewed_at) return;
    const now = new Date().toISOString();
    setMatches((list) => list?.map((x) => (x.id === m.id ? { ...x, viewed_at: now } : x)) ?? null);
    supabase.rpc("mark_match_viewed", { p_match_id: m.id }).then(() => undefined);
  };

  const all = matches ?? [];
  const counts = useMemo(
    () => all.filter((m) => includeClosed || !isClosed(m)).reduce<Record<string, number>>((c, m) => ({ ...c, [m.type]: (c[m.type] ?? 0) + 1 }), {}),
    [all, includeClosed],
  );
  const closedCount = all.filter(isClosed).length;
  const shown = all.filter((m) =>
    (includeClosed || !isClosed(m)) && (types.length === 0 || types.includes(m.type)) && (!newOnly || !m.viewed_at)
  );
  const newCount = all.filter((m) => !m.viewed_at && !isClosed(m)).length;

  return (
    <div>
      <PageTitle
        eyebrow="For you"
        title="My matches"
        subtitle={
          matches && all.length > 0
            ? `${all.length - closedCount} open ${all.length - closedCount === 1 ? "match" : "matches"} picked for you. Updated daily.`
            : "Opportunities picked for your experience and goals. Updated daily."
        }
      />

      {all.length > 0 && (
        <div className="mb-6 space-y-3">
          <OppFilters types={types} onTypes={setTypes} includeClosed={includeClosed} onIncludeClosed={setIncludeClosed} counts={counts} />
          {newCount > 0 && (
            <button type="button" className="chip" aria-pressed={newOnly} onClick={() => setNewOnly(!newOnly)}>
              New only <span className="text-xs opacity-60">{newCount}</span>
            </button>
          )}
        </div>
      )}

      {error && <Alert>We couldn't load your matches. Please refresh the page.</Alert>}
      {!matches && !error && <Spinner label="Loading your matches" />}

      {matches && shown.length === 0 && (
        <div className="card py-10 text-center text-ink-soft">
          {all.length === 0
            ? "No matches yet. New opportunities arrive every day, and we'll let you know as soon as one fits."
            : newOnly
            ? "You're all caught up."
            : !includeClosed && closedCount > 0
            ? "Nothing open matches these filters. Turn on \"Include closed\" to see programmes that have closed."
            : "Nothing matches these filters."}
        </div>
      )}

      <div className="space-y-4">
        {shown.map((m, i) => <MatchCard key={m.id} match={m} onOpen={markViewed} showNew index={i} />)}
      </div>

      {matches && <ExplorePrompt />}
    </div>
  );
}

/** A quiet hand-off to Explore, visibly secondary to the matches above. */
export function ExplorePrompt() {
  return (
    <Link
      to="/explore"
      className="group mt-10 flex items-center gap-4 rounded-2xl border border-dashed border-black/15 px-5 py-4 transition hover:border-brand/40 hover:bg-white"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-ink-soft transition group-hover:bg-brand/10 group-hover:text-brand">
        <Icon name="search" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium text-ink">Looking for something else?</span>
        <span className="block text-sm text-ink-soft">Search every opportunity we have, across South Africa.</span>
      </span>
      <Icon name="chevronRight" className="h-5 w-5 text-ink-faint transition group-hover:translate-x-0.5" />
    </Link>
  );
}
