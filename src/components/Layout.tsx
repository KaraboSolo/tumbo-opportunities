import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useSetting } from "../lib/settings";
import { loadSlip, resetSlip, useSlip } from "../lib/slip";
import { Logo } from "./Bets";
import { Icon, type IconName } from "./Icon";
import { MehloDefs } from "./Mehlo";
import { SITE_LINKS, SiteNav } from "./SiteNav";
import { AppPrompt } from "./AppPrompt";

const ALL_TABS: { to: string; label: string; icon: IconName; section: boolean }[] = [
  { to: "/matches", label: "My matches", icon: "sparkles", section: true },
  { to: "/explore", label: "Explore", icon: "search", section: true },
  { to: "/slip", label: "My Slip", icon: "slip", section: true },
  { to: "/government", label: "Government", icon: "building", section: true },
  { to: "/settings", label: "Settings", icon: "gear", section: false },
];

/** Opens the visitor's slip drawer on the home page. */
export const OPEN_SLIP_EVENT = "tumbo:open-slip";

export function Layout() {
  const { session, profile } = useAuth();
  const { pathname } = useLocation();
  const slip = useSlip();
  const onboarded = profile?.onboarding_status === "matched";
  const showTabs = !!session && onboarded;
  const govEnabled = useSetting("gov_vacancies_enabled");
  const TABS = ALL_TABS.filter((t) => t.to !== "/government" || govEnabled);
  const home = pathname === "/";
  // Pages that lay out their own full-width sections.
  const wide = /^\/(about|blog|events|tools)(\/|$)/.test(pathname);
  const slipCount = session ? slip.items?.length ?? 0 : slip.pending.length;

  // Keep My Slip in step with the signed-in account.
  const userId = session?.user.id;
  useEffect(() => {
    if (userId) loadSlip(true);
    else resetSlip();
  }, [userId]);

  // The slip ticket, with the count on it once something's been picked. Picks fly to this.
  const count = (
    <span data-slip-count className="relative grid h-7 w-7 place-items-center">
      <Icon name="slip" className="h-[22px] w-[22px]" />
      {slipCount > 0 && (
        <span key={slipCount} className="absolute -right-2 -top-1.5 grid h-[19px] min-w-[19px] animate-rise place-items-center rounded-full border-2 border-white bg-go px-1 text-[11px] font-extrabold tabular-nums leading-none text-ink">
          {slipCount}
        </span>
      )}
    </span>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <MehloDefs />
      <header className="glass sticky top-0 z-40 border-b border-hairline">
        <div className={`mx-auto flex h-16 items-center gap-3 px-4 sm:gap-4 ${home ? "max-w-6xl sm:px-6" : wide ? "max-w-6xl" : "max-w-5xl"}`}>
          <Link to={session ? (onboarded ? "/matches" : "/onboarding") : "/"} aria-label="TUMBO Bets home" className="shrink-0">
            <Logo />
          </Link>

          {showTabs && (
            <nav className="segmented ml-1 hidden md:inline-flex md:[&>*]:px-3 lg:ml-2 lg:[&>*]:px-4" aria-label="Sections">
              {TABS.filter((t) => t.section).map((t) => (
                <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "active" : "hover:text-ink")}>
                  {t.label}
                  {t.to === "/slip" && slipCount > 0 && <span className="ml-1.5 tabular-nums opacity-70">{slipCount}</span>}
                </NavLink>
              ))}
            </nav>
          )}

          <div className="flex-1" />

          {session ? (
            <>
              <SiteNav variant="member" />
              {showTabs && (
                <Link to="/slip" aria-label={`My Slip, ${slipCount} saved`} className="inline-flex h-11 items-center gap-2 rounded-full border-[1.5px] border-hairline pl-3 pr-4 text-[15px] font-bold transition hover:border-ink md:hidden">
                  {count}<span>My Slip</span>
                </Link>
              )}
              <NavLink
                to="/settings"
                aria-label="Settings"
                className={({ isActive }) =>
                  `h-10 w-10 items-center justify-center rounded-full transition ${
                    isActive ? "bg-ink text-white" : "text-ink-soft hover:bg-canvas hover:text-ink"
                  } ${showTabs ? "hidden md:flex" : "flex"}`}
              >
                <Icon name="gear" />
              </NavLink>
            </>
          ) : (
            <>
              {home && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event(OPEN_SLIP_EVENT))}
                  aria-label={`My Slip, ${slipCount} picked`}
                  className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border-[1.5px] border-hairline px-2.5 text-[15px] font-bold transition hover:border-ink min-[400px]:pl-3 min-[400px]:pr-4"
                >
                  {count}<span className="hidden min-[400px]:inline">My Slip</span>
                </button>
              )}
              <SiteNav variant="visitor" />
              {pathname !== "/login" && <Link to="/login" className="btn-secondary hidden h-11 sm:inline-flex">Log in</Link>}
              {pathname !== "/signup" && <Link to="/signup" className="btn-primary h-11">Join free</Link>}
            </>
          )}
        </div>
      </header>

      <main className={home ? "flex-1" : wide ? `flex-1 ${showTabs ? "pb-28 md:pb-16" : "pb-16"}` : `mx-auto w-full max-w-3xl flex-1 px-4 pt-8 ${showTabs ? "pb-28 md:pb-12" : "pb-12"}`}>
        <Outlet />
      </main>

      <footer className={home ? "bg-go" : `border-t border-hairline ${showTabs ? "mb-20 md:mb-0" : ""}`}>
        <div className={`mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm ${home ? "max-w-6xl border-t border-ink/15 pb-28 text-ink sm:px-6 sm:pb-6 sm:pr-32" : "max-w-5xl text-ink-faint"}`}>
          <span>&copy; {new Date().getFullYear()} TUMBO</span>
          <span className="flex flex-wrap gap-x-5 gap-y-1">
            {SITE_LINKS.map((l) => <Link key={l.to} to={l.to} className="hover:underline">{l.label}</Link>)}
            <Link to="/privacy" className="hover:underline">Privacy policy</Link>
            <span>
              Jobs powered by{" "}
              <a href="https://www.adzuna.co.za" target="_blank" rel="noopener noreferrer" className="underline">Adzuna</a>
            </span>
          </span>
        </div>
      </footer>

      {showTabs && <AppPrompt />}

      {showTabs && (
        <nav
          className="glass fixed inset-x-0 bottom-0 z-30 border-t border-hairline pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Sections"
        >
          <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition ${
                    isActive ? "text-ink" : "text-ink-faint"
                  }`}
              >
                {({ isActive }) => (
                  <>
                    <span className={`grid h-8 w-12 place-items-center rounded-full transition ${isActive ? "bg-sun" : ""}`}>
                      <Icon name={t.icon} className="h-[22px] w-[22px]" />
                    </span>
                    {t.label}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
