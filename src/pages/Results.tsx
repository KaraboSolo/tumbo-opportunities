import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Match } from "../lib/types";
import { MatchCard } from "../components/MatchCard";
import { OppFilters } from "../components/OppBadges";
import { Alert, PageTitle, Spinner } from "../components/ui";
import { ExplorePrompt, useMatches } from "./Matches";

const isClosed = (m: Match) => m.status === "expired" || m.status === "withdrawn";

export function Results() {
  const { profile } = useAuth();
  const { matches, error } = useMatches();
  const [types, setTypes] = useState<string[]>([]);
  const [includeClosed, setIncludeClosed] = useState(false);

  if (error) return <Alert>We couldn't load your matches. Please refresh the page.</Alert>;
  if (!matches) return <Spinner label="Loading your matches" />;

  const channels = [
    profile?.notify_email && "email",
    profile?.notify_whatsapp && profile.whatsapp_number && "WhatsApp",
  ].filter(Boolean).join(" and ") || "email";
  const open = matches.filter((m) => !isClosed(m));
  const n = open.length;
  const shown = matches.filter((m) => (includeClosed || !isClosed(m)) && (types.length === 0 || types.includes(m.type)));
  const counts = matches.filter((m) => includeClosed || !isClosed(m))
    .reduce<Record<string, number>>((c, m) => ({ ...c, [m.type]: (c[m.type] ?? 0) + 1 }), {});

  const markViewed = (m: Match) => {
    supabase.rpc("mark_match_viewed", { p_match_id: m.id }).then(() => undefined);
  };

  return (
    <div>
      {profile && !profile.contact_email_verified_at && profile.notify_email && (
        <div className="mb-6">
          <Alert kind="info">
            Please confirm your email so we can send you new matches. Check your inbox, or{" "}
            <Link to="/settings" className="font-medium underline">resend the link in Settings</Link>.
          </Alert>
        </div>
      )}

      {matches.length === 0 ? (
        <>
          <PageTitle eyebrow="Your first round" title="Nothing quite fits yet" />
          <div className="card text-[15px] leading-relaxed text-ink-soft">
            Nothing quite fits yet, and that's okay. New opportunities arrive every day. We'll message you the moment a
            good one comes in. Meanwhile, you can{" "}
            <Link to="/onboarding?restart=1" className="font-medium text-brand">adjust your preferences</Link> to widen
            the search.
          </div>
        </>
      ) : (
        <>
          <PageTitle
            eyebrow="Your first round"
            title={n >= 3 ? `We found ${n} opportunities that suit you` : `We found ${n} strong match${n === 1 ? "" : "es"} so far`}
            subtitle={
              n >= 3
                ? "Here's why each one stood out."
                : "We only show opportunities that genuinely fit you, so we'd rather send fewer, better ones. We're still watching every day and will message you as soon as something fits."
            }
          />
          <div className="mb-6">
            <OppFilters types={types} onTypes={setTypes} includeClosed={includeClosed} onIncludeClosed={setIncludeClosed} counts={counts} />
          </div>
          <div className="space-y-4">
            {shown.map((m, i) => <MatchCard key={m.id} match={m} onOpen={markViewed} index={i} />)}
          </div>
          {!includeClosed && matches.length > open.length && (
            <p className="mt-4 text-sm text-ink-soft">
              We also found {matches.length - open.length} that have closed but often reopen.{" "}
              <button type="button" className="font-medium text-brand" onClick={() => setIncludeClosed(true)}>Show them</button>
            </p>
          )}
          {n >= 3 && (
            <p className="mt-8 rounded-3xl bg-white/60 p-5 text-[15px] leading-relaxed text-ink-soft">
              That's your first round. We'll keep searching every day, and we'll message you on {channels} as soon as
              new opportunities that fit you come in. You can also find everything we've matched you with under{" "}
              <Link to="/matches" className="font-medium text-brand">My matches</Link>.
            </p>
          )}
        </>
      )}
      <ExplorePrompt />
    </div>
  );
}
