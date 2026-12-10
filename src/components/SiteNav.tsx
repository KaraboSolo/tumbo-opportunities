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
 * Events, About, Blog and AI Tools. Inline links where there's room (from `inlineFrom`); below that a menu
 * button that opens a full-screen menu.
 */
export function SiteNav({ inlineFrom }: { inlineFrom: "lg" | "xl" }) {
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

  const inline = inlineFrom === "lg" ? "hidden lg:flex" : "hidden xl:flex";
  const button = inlineFrom === "lg" ? "lg:hidden" : "xl:hidden";

  return (
    <>
      <nav aria-label="More from Tumbo" className={`${inline} items-center gap-1`}>
        {SITE_LINKS.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) =>
              `rounded-full px-3 py-2 text-[15px] font-semibold transition ${isActive ? "bg-lilac text-brand" : "text-ink-soft hover:text-ink"}`}>
            {l.label}
            {l.to === "/tools" && <span className="ml-1.5 rounded-full bg-sun px-1.5 py-0.5 text-[11px] font-extrabold text-ink">Free</span>}
          </NavLink>
        ))}
      </nav>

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
