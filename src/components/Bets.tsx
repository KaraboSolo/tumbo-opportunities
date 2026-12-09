import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { inSlip, setInSlip, useSlip } from "../lib/slip";

/** The TUMBO logo with the BETS tag. */
export function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <img src="/logo.png" alt="TUMBO" className={small ? "h-6 w-auto" : "h-7 w-auto"} width={small ? 96 : 112} height={small ? 24 : 28} />
      <span className="brand-gradient display rounded-md px-1.5 pb-px pt-0.5 text-[12px] tracking-[0.06em] text-white sm:text-[13px]" style={{ fontStretch: "85%" }}>
        BETS
      </span>
    </span>
  );
}

/** Closing dates close at the end of the day, South African time. */
export const deadline = (closingDate: string) => new Date(`${closingDate}T23:59:59+02:00`).getTime();

function parts(ms: number): [number, string][] {
  const t = Math.max(0, ms);
  const d = Math.floor(t / 864e5), h = Math.floor((t % 864e5) / 36e5), m = Math.floor((t % 36e5) / 6e4), s = Math.floor((t % 6e4) / 1e3);
  return d > 0 ? [[d, "d"], [h, "h"], [m, "m"]] : [[h, "h"], [m, "m"], [s, "s"]];
}

// One shared clock for every countdown on the page.
const subs = new Set<(n: number) => void>();
let timer: number | undefined;
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    subs.add(setNow);
    if (!timer) timer = window.setInterval(() => { const n = Date.now(); subs.forEach((f) => f(n)); }, 1000);
    return () => {
      subs.delete(setNow);
      if (!subs.size) { clearInterval(timer); timer = undefined; }
    };
  }, []);
  return now;
}

function Digit({ c, hot }: { c: string; hot: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  const prev = useRef(c);
  useEffect(() => {
    if (prev.current !== c && el.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.current.classList.remove("flip");
      void el.current.offsetWidth;
      el.current.classList.add("flip");
    }
    prev.current = c;
  }, [c]);
  return (
    <span ref={el} className={`flap-d relative grid h-[31px] w-[22px] place-items-center overflow-hidden rounded-md font-display text-[19px] font-bold tabular-nums ${hot ? "bg-flare text-ink" : "bg-ink text-white"}`} style={{ fontStretch: "85%" }}>
      {c}
      <span className="absolute inset-x-0 top-1/2 h-px bg-black/35" aria-hidden="true" />
    </span>
  );
}

/** Split-flap countdown to a closing date. Under a day it shows hours, minutes and seconds, in orange. */
export function Countdown({ closingDate, label = true }: { closingDate: string; label?: boolean }) {
  const now = useNow();
  const left = deadline(closingDate) - now;
  const hot = left < 864e5;
  const units = parts(left);
  const spoken = units.map(([v, u]) => `${v} ${{ d: "days", h: "hours", m: "minutes", s: "seconds" }[u]}`).join(", ");
  return (
    <span className="inline-block">
      {label && <small className="mb-1 block text-[13px] font-semibold text-ink-faint">{hot ? "Closes today" : "Closes in"}</small>}
      <span className="inline-flex items-center gap-[3px]" role="img" aria-label={`Closes in ${spoken}`}>
        {units.map(([v, u]) => (
          <span key={u} className="inline-flex items-center gap-[2px]">
            {String(v).padStart(2, "0").split("").map((c, i) => <Digit key={i} c={c} hot={hot} />)}
            <span className="mx-[3px] self-end text-xs font-bold text-ink-faint">{u}</span>
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The + button that puts an opportunity on My Slip. Visitors' picks wait in the browser and are added
 * to their account when they join; `onVisitor` lets the page invite them to join.
 */
export function SlipButton({ opportunityId, matchId, onVisitor, onAdded, className = "" }: {
  opportunityId?: number;
  matchId?: number;
  onVisitor?: () => void;
  onAdded?: (from: HTMLElement) => void;
  className?: string;
}) {
  const { session } = useAuth();
  const slip = useSlip();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const on = inSlip(slip, { opportunityId, matchId });

  async function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    const from = e.currentTarget;
    if (!session && opportunityId == null) { navigate("/signup"); return; }
    setBusy(true);
    setErr(false);
    if (!on) onAdded?.(from);
    try {
      await setInSlip(!on, { opportunityId, matchId }, !!session);
      if (!session && !on) onVisitor?.();
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={on}
      aria-label={err ? "Couldn't update My Slip. Try again" : on ? "Remove from My Slip" : "Add to My Slip"}
      title={on ? "On your slip" : "Add to My Slip"}
      className={`grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full border-[1.5px] transition ${on ? "border-go bg-go text-ink" : err ? "border-flare text-flare-ink" : "border-hairline text-ink hover:border-ink"} ${className}`}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        {on ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 5v14M5 12h14" />}
      </svg>
    </button>
  );
}

/** A small dot that flies from a + button to the My Slip count in the header. */
export function flyToSlip(from: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = document.querySelector("[data-slip-count]");
  if (!target) return;
  const a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
  const dot = document.createElement("span");
  dot.style.cssText = "position:fixed;left:0;top:0;z-index:70;width:16px;height:16px;border-radius:50%;background:#2dc163;border:2px solid #1c1a4a;pointer-events:none";
  document.body.appendChild(dot);
  const x0 = a.left + a.width / 2 - 8, y0 = a.top + a.height / 2 - 8, x1 = b.left + b.width / 2 - 8, y1 = b.top + b.height / 2 - 8;
  dot.animate(
    [
      { transform: `translate(${x0}px, ${y0}px)` },
      { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 120}px) scale(1.3)`, offset: 0.5 },
      { transform: `translate(${x1}px, ${y1}px) scale(.6)` },
    ],
    { duration: 700, easing: "cubic-bezier(.5,0,.3,1)" },
  ).onfinish = () => {
    dot.remove();
    target.animate([{ transform: "scale(1)" }, { transform: "scale(1.4)" }, { transform: "scale(1)" }], { duration: 450 });
  };
}
