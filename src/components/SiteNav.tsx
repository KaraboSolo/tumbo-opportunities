import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Logo } from "./Bets";
import { Icon } from "./Icon";

export const SITE_LINKS = [
  { to: "/tools", label: "AI Tools", hint: "Free CV, letters and interview prep" },
  { to: "/blog", label: "Blog", hint: "Tips from people who've been there" },
  { to: "/events", label: "Events", hint: "Open days, expos and news" },
  { to: "/about", label: "About", hint: "Who we are and why it's free" },
];

/**
 * Events, About, Blog and AI Tools.
 * Visitors: inline links on large screens, a full-screen menu below that.
 * Members (whose header already has their own tabs): a "More" dropdown on tablets and up, the full-screen
 * menu on phones.
 */
export function SiteNav({ variant }: { variant: "visitor" | "member" }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { session } = useAuth();
  const closeBtn = useRef<HTMLButtonElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  // While open: no page scrolling behind it, Escape closes, focus goes to the close button and back after.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", onKey);
    closeBtn.current?.focus();
    const btn = menuBtn.current;
    return () => {
      document.body.style.overflow = prev;
      removeEventListener("keydown", onKey);
      btn?.focus();
    };
  }, [open]);

  const inline = variant === "visitor" ? "hidden lg:flex" : "hidden";
  const button = variant === "visitor" ? "lg:hidden" : "md:hidden";

  return (
    <>
      <nav aria-label="More from Tumbo" className={`${inline} items-center gap-1`}>
        {SITE_LINKS.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-full px-3 py-2 text-[15px] font-semibold transition ${isActive ? "bg-lilac text-brand" : "text-ink-soft hover:text-ink"}`}>
            {l.label}
            {l.to === "/tools" && <span className="ml-1.5 rounded-full bg-sun px-1.5 py-0.5 text-[11px] font-extrabold text-ink">Free</span>}
          </NavLink>
        ))}
      </nav>

      {variant === "member" && <MoreMenu />}

      <button ref={menuBtn} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-haspopup="dialog" aria-label="Menu"
        className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink transition hover:bg-canvas ${button}`}>
        <Icon name="menu" className="h-[22px] w-[22px]" />
      </button>

      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Menu"
          style={{ animationDuration: "200ms" }}
          className={`fixed inset-0 z-[100] flex animate-fade flex-col overflow-y-auto bg-ink text-white ${button}`}>
          <div className="flex h-16 shrink-0 items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
            <Link to="/" onClick={() => setOpen(false)} aria-label="TUMBO Bets home" className="rounded-lg bg-white px-2 py-1">
              <Logo small />
            </Link>
            <button ref={closeBtn} type="button" onClick={() => setOpen(false)} aria-label="Close menu"
              className="grid h-11 w-11 place-items-center rounded-full bg-white/10 transition hover:bg-white/20">
              <Icon name="close" className="h-[22px] w-[22px]" />
            </button>
          </div>

          <nav aria-label="More from Tumbo" className="flex-1 px-4 pb-6 pt-6">
            <ul className="space-y-1">
              {SITE_LINKS.map((l, i) => (
                <li key={l.to} className="animate-rise" style={{ animationDelay: `${60 + i * 50}ms` }}>
                  <NavLink to={l.to} onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      `group flex items-center gap-4 rounded-3xl px-4 py-4 transition ${isActive ? "bg-white/10" : "hover:bg-white/[0.06]"}`}>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2.5">
                        <span className="display text-[40px] leading-none sm:text-[48px]">{l.label}</span>
                        {l.to === "/tools" && <span className="rounded-full bg-sun px-2 py-0.5 text-[12px] font-extrabold text-ink">Free</span>}
                      </span>
                      <span className="mt-1.5 block text-[15px] text-white/60">{l.hint}</span>
                    </span>
                    <Icon name="chevronRight" className="h-6 w-6 shrink-0 text-white/40 transition group-hover:translate-x-1 group-hover:text-white" />
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="shrink-0 border-t border-white/10 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5">
            {session ? (
              <Link to="/matches" onClick={() => setOpen(false)} className="btn-primary h-12 w-full text-[16px]">Back to my matches</Link>
            ) : (
              <div className="flex gap-3">
                <Link to="/login" onClick={() => setOpen(false)} className="btn h-12 flex-1 border-[1.5px] border-white/40 text-[16px] text-white hover:bg-white/10">Log in</Link>
                <Link to="/signup" onClick={() => setOpen(false)} className="btn-primary h-12 flex-1 text-[16px]">Join free</Link>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Members on tablets and up: one "More" button with the site pages in a dropdown. */
function MoreMenu() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const here = SITE_LINKS.some((l) => pathname.startsWith(l.to));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", onDown);
    addEventListener("keydown", onKey);
    return () => { removeEventListener("pointerdown", onDown); removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={box} className="relative hidden md:block">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"
        className={`inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full pl-4 pr-3 text-[15px] font-semibold transition ${
          open || here ? "bg-lilac text-brand" : "text-ink-soft hover:bg-canvas hover:text-ink"}`}>
        More
        <span className="hidden rounded-full bg-sun px-1.5 py-0.5 text-[11px] font-extrabold text-ink lg:inline">Free tools</span>
        <Icon name="chevronRight" className={`h-4 w-4 transition ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+10px)] z-50 w-[320px] animate-rise rounded-3xl bg-white p-2 shadow-lift ring-1 ring-hairline"
          style={{ animationDuration: "200ms" }}>
          {SITE_LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} role="menuitem"
              className={({ isActive }) => `flex items-center gap-3 rounded-2xl px-4 py-3 transition ${isActive ? "bg-lilac" : "hover:bg-canvas"}`}>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[16px] font-bold text-ink">
                  {l.label}
                  {l.to === "/tools" && <span className="rounded-full bg-sun px-1.5 py-0.5 text-[11px] font-extrabold">Free</span>}
                </span>
                <span className="block text-[13px] text-ink-faint">{l.hint}</span>
              </span>
              <Icon name="chevronRight" className="h-4 w-4 text-ink-faint" />
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}
