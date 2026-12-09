import { useEffect, useRef } from "react";

/**
 * Mehlo, Tumbo's assistant: a navy face with two eyes inside the five TUMBO colours.
 * Moods follow the conversation: idle, listening, thinking, speaking, happy.
 * The chat itself is MehloChat.tsx.
 */
export type Mood = "idle" | "listening" | "thinking" | "speaking" | "happy";

const RING = ["#8A2EEB", "#C3048F", "#F07A1A", "#2E9E44", "#1E7FD6"];
const arc = (r: number, a0: number, a1: number) => {
  const pt = (a: number) => [100 + r * Math.cos((a * Math.PI) / 180), 100 + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
const SEGMENTS = RING.map((c, i) => ({ c, d: arc(88, -90 + i * 72 + 7, -90 + i * 72 + 65), delay: `${i * 0.15}s` }));
const reduceMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The face. Eyes follow the pointer, glance about while thinking, and the ring moves with speech. */
export function MehloFace({ mood = "idle", wink = false, still = false, className = "" }: { mood?: Mood; wink?: boolean; still?: boolean; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    if (reduceMotion() || still) return;
    let look: [number, number] | null = null;
    const onMove = (e: PointerEvent) => (look = [e.clientX, e.clientY]);
    addEventListener("pointermove", onMove, { passive: true });
    const t0 = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const el = svg.current, g = eyes.current;
      if (el && g) {
        const t = (now - t0) / 1000, m = moodRef.current;
        const r = el.getBoundingClientRect();
        let x = 0, y = 0;
        if (look && r.width) {
          const dx = look[0] - (r.left + r.width / 2), dy = look[1] - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 300);
          x = (dx / d) * 8 * k;
          y = (dy / d) * 7 * k;
        }
        if (m === "thinking") { x = Math.sin(t * 1.6) * 7; y = -6; }
        const segs = el.querySelectorAll<SVGPathElement>(".seg");
        if (m === "speaking") {
          y += Math.sin(t * 9) * 1.2;
          segs.forEach((p, i) => {
            const a = (Math.sin(t * 7 + i * 1.7) + Math.sin(t * 11.3 + i)) * 0.5;
            p.style.strokeWidth = (11 + Math.max(0, a) * 8).toFixed(1);
          });
        } else segs.forEach((p) => (p.style.strokeWidth = ""));
        if (m === "happy") { x *= 0.3; y = -2; }
        g.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", onMove);
    };
  }, [still]);

  return (
    <svg ref={svg} viewBox="0 0 200 200" aria-hidden="true" data-s={mood} className={`mehlo-face ${wink ? "wink" : ""} ${className}`}>
      <g className="ring">
        {SEGMENTS.map((s) => (
          <path key={s.c} className="seg" style={{ animationDelay: s.delay }} d={s.d} stroke={s.c} strokeWidth={10} strokeLinecap="round" fill="none" />
        ))}
      </g>
      <circle cx="100" cy="104" r="62" fill="#16264D" opacity=".18" />
      <circle cx="100" cy="100" r="64" fill="url(#mehlo-face-fill)" />
      <path d="M60 78a46 46 0 0 1 34-30" stroke="#fff" strokeOpacity=".22" strokeWidth="5" strokeLinecap="round" fill="none" />
      <g ref={eyes} className="eyes">
        <rect className="eye l" x="69" y="80" width="18" height="34" rx="9" fill="#fff" />
        <rect className="eye r" x="113" y="80" width="18" height="34" rx="9" fill="#fff" />
        <path className="happy" d="M68 101q10-14 20 0M112 101q10-14 20 0" stroke="#fff" strokeWidth="8" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}

/** The shared gradient for every face on the page. Render once. */
export function MehloDefs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        <radialGradient id="mehlo-face-fill" cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#3A5DA8" /><stop offset=".6" stopColor="#264585" /><stop offset="1" stopColor="#16264D" />
        </radialGradient>
      </defs>
    </svg>
  );
}

