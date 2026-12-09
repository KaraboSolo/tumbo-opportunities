import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

/**
 * Mehlo, Tumbo's assistant: a navy face with two eyes inside the five TUMBO colours.
 * Moods follow the conversation: idle, listening, thinking, speaking, happy.
 * Answers here are written from the live home feed; the full AI agent replaces them later.
 * Voice uses the browser's own speech recognition and voices.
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
export function MehloFace({ mood = "idle", wink = false, className = "" }: { mood?: Mood; wink?: boolean; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    if (reduceMotion()) return;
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
  }, []);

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

export interface Answer { match: RegExp; text: string; follow: string[] }
interface Msg { who: "bot" | "me"; text: string; items?: { title: string; note: string }[] }

const STATUS: Record<Mood, string> = { idle: "Your Tumbo guide", listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…", happy: "Your Tumbo guide" };
const GREETED = "mehlo-greeted";
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

type SR = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void;
  onstart: (() => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null };
const SpeechRec = (): (new () => SR) | undefined =>
  typeof window === "undefined" ? undefined : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => SR) | undefined;

/**
 * Floating assistant with a first-visit hello, chat and voice.
 * `reply` turns a question into an answer (with optional listed items).
 */
export function MehloAssistant({ reply, starters }: {
  reply: (q: string) => { text: string; items?: { title: string; note: string }[]; follow: string[] };
  starters: string[];
}) {
  const [open, setOpen] = useState(false);
  const [bubble, setBubble] = useState(false);
  const [mood, setMoodState] = useState<Mood>("idle");
  const [wink, setWink] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [quick, setQuick] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const moodTimer = useRef<number>();
  const rec = useRef<SR | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const setMood = useCallback((m: Mood, back?: number) => {
    clearTimeout(moodTimer.current);
    setMoodState(m);
    if (back) moodTimer.current = window.setTimeout(() => setMoodState("idle"), back);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { if (!store.get(GREETED)) setBubble(true); }, 3500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, typing]);

  const stopVoice = useCallback(() => {
    if (rec.current) { rec.current.onend = null; rec.current.abort(); rec.current = null; }
    setListening(false);
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }, []);

  const openChat = useCallback((v: boolean) => {
    setOpen(v);
    setBubble(false);
    store.set(GREETED, "1");
    if (v) {
      setMsgs((m) => m.length ? m : [{ who: "bot", text: "Sawubona! I'm Mehlo. I can help you find opportunities that fit you, explain how Tumbo works, or help you get an application in on time. What's on your mind?" }]);
      setQuick((q) => q.length ? q : starters);
      setTimeout(() => input.current?.focus(), 250);
    } else {
      stopVoice();
      setMood("idle");
    }
  }, [starters, stopVoice, setMood]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (open) openChat(false); setBubble(false); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, openChat]);

  function speak(words: string) {
    if (!("speechSynthesis" in window)) return setMood("happy", 1600);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(words);
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang === "en-ZA") ?? voices.find((x) => /en-GB/.test(x.lang)) ?? voices.find((x) => /^en/.test(x.lang));
    if (v) { u.voice = v; u.lang = v.lang; }
    let started = false;
    u.onstart = () => { started = true; setMood("speaking"); };
    u.onend = () => setMood("happy", 1600);
    u.onerror = () => setMood("happy", 1600); // no voice available: the written answer still stands
    speechSynthesis.speak(u);
    setTimeout(() => { if (!started) setMood("happy", 1600); }, 2500);
  }

  function ask(q: string, byVoice = false) {
    setMsgs((m) => [...m, { who: "me", text: q }]);
    setQuick([]);
    setTyping(true);
    setMood("thinking");
    const r = reply(q);
    setTimeout(() => {
      setTyping(false);
      setMsgs((m) => [...m, { who: "bot", text: r.text, items: r.items }]);
      setQuick(r.follow);
      if (byVoice) speak([r.text, ...(r.items ?? []).map((i) => `${i.title}, ${i.note}.`)].join(" "));
      else setMood("happy", 1600);
    }, reduceMotion() ? 200 : 900 + Math.random() * 500);
  }

  function say(t: string) { setMsgs((m) => [...m, { who: "bot", text: t }]); }

  function startVoice() {
    if (listening) { rec.current?.stop(); return; }
    const R = SpeechRec();
    if (!R) { say("Voice chat needs Chrome, Edge or Safari. You can type your question instead."); return; }
    stopVoice();
    let heard = "";
    const r = new R();
    r.lang = "en-ZA"; r.interimResults = true; r.continuous = false;
    r.onstart = () => { setListening(true); setText(""); setMood("listening"); };
    r.onresult = (e) => { heard = Array.from(e.results).map((x) => x[0].transcript).join(""); setText(heard); };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") say("I need your permission to use the microphone. Allow it in your browser, then tap the mic again.");
      else if (e.error === "no-speech") say("I didn't catch that. Tap the mic and try again.");
      else if (e.error === "network") say("I couldn't reach the speech service. Check your connection, or type your question.");
    };
    r.onend = () => {
      setListening(false);
      rec.current = null;
      const q = heard.trim();
      if (q) { setText(""); ask(q, true); } else setMood("idle");
    };
    rec.current = r;
    try { r.start(); } catch { setMood("idle"); }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q) { setText(""); ask(q); }
  };

  return (
    <div className="mehlo fixed bottom-4 right-4 z-50 sm:bottom-6 sm:right-6">
      {/* First-visit hello */}
      <div
        role="dialog"
        aria-label="Mehlo says hello"
        className={`absolute bottom-[94px] right-0 w-[min(310px,calc(100vw-32px))] origin-bottom-right rounded-[22px] rounded-br-md bg-white p-[18px] shadow-lift transition duration-300 ${bubble ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0"}`}
      >
        <button type="button" aria-label="Close" onClick={() => { setBubble(false); store.set(GREETED, "1"); }}
          className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-xl text-ink-soft hover:bg-canvas">×</button>
        <p className="mr-6 text-[17px] font-extrabold">Sawubona! I'm Mehlo 👋</p>
        <p className="mt-1 text-[15px] leading-snug text-ink-soft">Ask me which bursaries fit you, how Tumbo works, or what a learnership is. You can also talk to me.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {starters.slice(0, 3).map((s) => (
            <button key={s} type="button" className="rounded-full bg-lilac px-3 py-2 text-sm font-bold text-brand hover:bg-[#e6d3f7]" onClick={() => { openChat(true); setTimeout(() => ask(s), 250); }}>{s}</button>
          ))}
          <button type="button" className="rounded-full bg-lilac px-3 py-2 text-sm font-bold text-brand hover:bg-[#e6d3f7]" onClick={() => { openChat(true); setTimeout(startVoice, 300); }}>🎙 Talk to me</button>
        </div>
      </div>

      {/* Chat */}
      <div
        role="dialog"
        aria-label="Chat with Mehlo"
        className={`absolute bottom-[94px] right-0 flex h-[min(540px,calc(100vh-130px))] w-[min(380px,calc(100vw-32px))] origin-bottom-right flex-col overflow-hidden rounded-3xl bg-white shadow-lift transition duration-300 ${open ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"}`}
      >
        <header className="flex items-center gap-3 bg-brand px-4 py-3 text-white">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white"><MehloFace mood={mood} className="h-11 w-11" /></span>
          <div>
            <b className="block text-[17px]">Mehlo</b>
            <small className="inline-flex items-center gap-1.5 text-[13px] opacity-90" aria-live="polite">
              <span className="h-[7px] w-[7px] rounded-full bg-go" />{STATUS[mood]}
            </small>
          </div>
          <button type="button" aria-label="Close chat" onClick={() => openChat(false)} className="ml-auto grid h-9 w-9 place-items-center rounded-full text-2xl hover:bg-white/15">×</button>
        </header>
        <div ref={list} className="flex flex-1 flex-col gap-2.5 overflow-y-auto bg-canvas p-4">
          {msgs.map((m, i) => (
            <div key={i} className={`max-w-[86%] animate-rise rounded-[18px] px-3.5 py-2.5 text-[15px] leading-snug ${m.who === "me" ? "self-end rounded-br-md bg-brand text-white" : "self-start rounded-bl-md bg-white"}`}>
              {m.text}
              {m.items?.map((it) => (
                <span key={it.title} className="mt-2 block rounded-xl bg-lilac px-3 py-2 text-sm">
                  <b className="block text-brand">{it.title}</b>{it.note}
                </span>
              ))}
            </div>
          ))}
          {typing && (
            <div className="inline-flex gap-1 self-start rounded-[18px] bg-white px-4 py-3.5" aria-label="Mehlo is typing">
              {[0, 1, 2].map((d) => <i key={d} className="h-[7px] w-[7px] animate-bounce rounded-full bg-[#c1b3d8]" style={{ animationDelay: `${d * 0.15}s` }} />)}
            </div>
          )}
        </div>
        {quick.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-hairline bg-white px-3.5 pt-2.5">
            {quick.map((q) => (
              <button key={q} type="button" onClick={() => ask(q)} className="rounded-full bg-lilac px-3 py-1.5 text-[13px] font-bold text-brand hover:bg-[#e6d3f7]">{q}</button>
            ))}
          </div>
        )}
        <form onSubmit={submit} className="flex gap-2 bg-white px-3.5 pb-2 pt-2.5">
          <button type="button" onClick={startVoice} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Talk to Mehlo"}
            className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full transition ${listening ? "bg-[#c3048f] text-white" : "bg-lilac text-brand hover:bg-[#e6d3f7]"}`}>
            {listening && <span className="absolute -inset-1 animate-ping rounded-full border-2 border-[#c3048f]" aria-hidden="true" />}
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? "Listening… tap the mic to stop" : "Ask Mehlo anything"}
            aria-label="Your question" autoComplete="off" className="h-11 min-w-0 flex-1 rounded-full border-[1.5px] border-hairline px-4 text-[15px] outline-none focus:border-brand" />
          <button type="submit" aria-label="Send" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-white">
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
          </button>
        </form>
        <p className="bg-white pb-2.5 text-center text-xs text-ink-faint">
          Voice uses your browser's speech service. <Link to="/privacy" className="underline">Privacy</Link>
        </p>
      </div>

      <button
        type="button"
        aria-label="Ask Mehlo, your Tumbo guide"
        onClick={() => openChat(!open)}
        onMouseEnter={() => { if (!open && !reduceMotion()) { setWink(true); setTimeout(() => setWink(false), 260); } }}
        className="relative grid h-[76px] w-[76px] place-items-center rounded-full bg-white shadow-[0_12px_30px_rgba(38,69,133,.28)] transition duration-300 hover:scale-105"
      >
        <MehloFace mood={mood} wink={wink} className="h-[68px] w-[68px]" />
        {!open && !store.get(GREETED) && <span className="absolute right-1 top-1 h-3.5 w-3.5 rounded-full border-[2.5px] border-white bg-go" />}
      </button>
    </div>
  );
}
