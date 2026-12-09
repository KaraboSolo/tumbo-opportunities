import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Icon } from "./Icon";

export const SITE_LINKS = [
  { to: "/tools", label: "AI Tools", hint: "Free CV, letters and interview prep" },
  { to: "/blog", label: "Blog", hint: "Tips from people who've been there" },
  { to: "/events", label: "Events", hint: "Open days, expos and news" },
  { to: "/about", label: "About", hint: "Who we are and why it's free" },
];

/**
 * Events, About, Blog and AI Tools. Inline links where there's room (from `inlineFrom`), a menu button below that.
 */
export function SiteNav({ inlineFrom }: { inlineFrom: "lg" | "xl" }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", onDown);
    addEventListener("keydown", onKey);
    return () => { removeEventListener("pointerdown", onDown); removeEventListener("keydown", onKey); };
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

      <div ref={box} className={`relative ${button}`}>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu"
          className={`grid h-11 w-11 place-items-center rounded-full transition ${open ? "bg-ink text-white" : "text-ink hover:bg-canvas"}`}>
          <Icon name={open ? "close" : "menu"} className="h-[22px] w-[22px]" />
        </button>
        {open && (
          <div className="absolute right-0 top-[52px] z-50 w-[min(86vw,320px)] animate-rise overflow-hidden rounded-3xl bg-white p-2 shadow-lift ring-1 ring-hairline">
            {SITE_LINKS.map((l) => (
              <NavLink key={l.to} to={l.to}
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
    </>
  );
}
