import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { callFunction } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSetting } from "../lib/settings";
import { useLiveVoice } from "../lib/liveVoice";
import { MehloFace, type Mood } from "./Mehlo";
import { SlipButton, flyToSlip } from "./Bets";
import { TypeBadge } from "./OppBadges";
import { Icon } from "./Icon";

export interface ChatItem { id?: number; type?: string; title: string; organisation?: string | null; days_left?: number | null; note?: string }
export interface ChatReply { text: string; items?: ChatItem[]; follow: string[]; cta?: string }

/** Buttons Mehlo can offer that go to a page. */
const PAGE_CTA: Record<string, { to: string; label: string }> = {
  tools: { to: "/tools", label: "Try the free AI tools" },
  cv: { to: "/tools/cv", label: "Build my CV free" },
  letter: { to: "/tools/letter", label: "Write my letter free" },
  interview: { to: "/tools/interview", label: "Practise my interview" },
  email: { to: "/tools/email", label: "Write my email" },
  blog: { to: "/blog", label: "Read the blog" },
  events: { to: "/events", label: "See events" },
  about: { to: "/about", label: "About Tumbo" },
};
interface Msg extends Partial<ChatReply> { who: "bot" | "me"; text: string; voice?: boolean }

const GREETED = "mehlo-greeted";
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};
const reduceMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const closes = (d: number | null | undefined) =>
  d == null ? null : d <= 0 ? "Closes today" : d === 1 ? "Closes tomorrow" : `Closes in ${d} days`;
const STATUS: Record<Mood, string> = {
  idle: "Your Tumbo guide", happy: "Your Tumbo guide", thinking: "Thinking", listening: "Listening", speaking: "Talking",
};
const HELLO = "Sawubona! I'm Mehlo. Ask me what's open, what's closing, or how Tumbo works. I can also talk if you tap the mic.";

/**
 * Mehlo on the home page: chat through Gemini, and voice through Gemini Live with the face showing
 * whether it's listening, thinking or talking. `fallback` answers from the page's own data when the
 * AI chat is switched off or can't be reached.
 */
export function MehloChat({ fallback, starters }: { fallback: (q: string) => ChatReply; starters: string[] }) {
  const { session } = useAuth();
  const aiChat = useSetting("mehlo_chat_enabled");
  const aiVoice = useSetting("mehlo_voice_enabled");
  const [open, setOpen] = useState(false);
  const [hello, setHello] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [mood, setMood] = useState<Mood>("idle");
  const [voiceMode, setVoiceMode] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const moodTimer = useRef<number>();

  const getToken = useCallback(() => callFunction<{ token: string; model: string; max_seconds: number }>("mehlo", { op: "voice" }), []);
  const voice = useLiveVoice(getToken);

  const flash = (m: Mood, ms = 1600) => {
    window.clearTimeout(moodTimer.current);
    setMood(m);
    moodTimer.current = window.setTimeout(() => setMood("idle"), ms);
  };

  useEffect(() => {
    const t = setTimeout(() => { if (!store.get(GREETED)) setHello(true); }, 3500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: reduceMotion() ? "auto" : "smooth" }); }, [msgs, busy]);

  // Full screen on phones: stop the page behind from scrolling.
  useEffect(() => {
    if (!open || !matchMedia("(max-width: 639px)").matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const show = useCallback((v: boolean) => {
    setOpen(v);
    setHello(false);
    store.set(GREETED, "1");
    if (v) {
      setMsgs((m) => (m.length ? m : [{ who: "bot", text: HELLO, follow: starters }]));
      if (matchMedia("(min-width: 640px)").matches) setTimeout(() => input.current?.focus(), 250);
    }
  }, [starters]);

  // Voice turns join the chat history when the voice chat ends.
  const endVoice = useCallback(() => {
    const said = voice.stop();
    setVoiceMode(false);
    if (said.length) setMsgs((m) => [...m, ...said.map((l) => ({ who: l.who === "you" ? "me" as const : "bot" as const, text: l.text, voice: true }))]);
  }, [voice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (voiceMode) endVoice();
      else if (open) show(false);
      setHello(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, voiceMode, endVoice, show]);

  // A failed voice start drops back to the chat with the reason.
  useEffect(() => {
    if (voice.error) {
      setMsgs((m) => [...m, { who: "bot", text: voice.error! }]);
      voice.setError(null);
      if (voice.state === "off") setVoiceMode(false);
    }
  }, [voice.error, voice.state, voice]);

  async function ask(q: string) {
    const history = [...msgs, { who: "me" as const, text: q }];
    setMsgs(history);
    setBusy(true);
    setMood("thinking");
    let reply: ChatReply;
    if (aiChat === false) {
      await new Promise((r) => setTimeout(r, 600));
      reply = fallback(q);
    } else {
      try {
        reply = await callFunction<ChatReply>("mehlo", { op: "chat", messages: history.filter((m) => !m.voice || m.text).map((m) => ({ who: m.who, text: m.text })) });
      } catch (e) {
        const msg = (e as Error).message;
        reply = /off|reach the server/i.test(msg) ? fallback(q) : { text: msg, follow: ["What's closing this week?", "Is it really free?"] };
      }
    }
    setBusy(false);
    setMsgs((m) => [...m, { who: "bot", ...reply }]);
    flash("happy");
  }

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const q = text.trim();
    if (!q || busy) return;
    setText("");
    ask(q);
  };

  function startVoice() {
    setVoiceMode(true);
    voice.start("Hi Mehlo");
  }

  const last = msgs[msgs.length - 1];
  const follow = !busy && last?.who === "bot" ? last.follow ?? [] : [];
  const faceMood: Mood = voiceMode ? voice.mood : busy ? "thinking" : mood;
  const latest = (who: "mehlo" | "you") => [...voice.lines].reverse().find((l) => l.who === who)?.text;
  const lastVoice = voice.lines[voice.lines.length - 1];

  return (
    <div className="mehlo">
      {/* First visit hello */}
      <div role="dialog" aria-label="Mehlo says hello"
        className={`fixed bottom-[92px] right-4 z-50 w-[min(320px,calc(100vw-32px))] origin-bottom-right rounded-[24px] rounded-br-md bg-white p-5 shadow-lift transition duration-300 sm:bottom-[112px] sm:right-6 ${hello && !open ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0"}`}>
        <button type="button" aria-label="Close" onClick={() => { setHello(false); store.set(GREETED, "1"); }}
          className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full text-ink-soft hover:bg-canvas">
          <Icon name="close" className="h-4 w-4" />
        </button>
        <p className="mr-6 text-[17px] font-extrabold">Sawubona! I'm Mehlo</p>
        <p className="mt-1 text-[15px] leading-snug text-ink-soft">Ask me what's open, what fits you, or how Tumbo works. You can type or talk.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {starters.slice(0, 2).map((s) => (
            <button key={s} type="button" className="rounded-full bg-lilac px-3 py-2 text-sm font-bold text-brand hover:bg-[#e6d3f7]"
              onClick={() => { show(true); setTimeout(() => ask(s), 200); }}>{s}</button>
          ))}
          {aiVoice !== false && (
            <button type="button" className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-2 text-sm font-bold text-white hover:bg-[#2c2970]"
              onClick={() => { show(true); startVoice(); }}>
              <Icon name="mic" className="h-4 w-4" />Talk to me
            </button>
          )}
        </div>
      </div>

      {/* The chat: a full screen sheet on phones, a tall panel on bigger screens */}
      <section role="dialog" aria-modal="false" aria-label="Chat with Mehlo"
        className={`fixed inset-0 z-[60] flex flex-col overflow-hidden bg-canvas transition duration-300 ease-out sm:inset-auto sm:bottom-[112px] sm:right-6 sm:h-[min(660px,calc(100vh-136px))] sm:w-[410px] sm:origin-bottom-right sm:rounded-[28px] sm:shadow-[0_24px_70px_rgba(28,26,74,.28)] ${open ? "translate-y-0 opacity-100 sm:scale-100" : "pointer-events-none translate-y-full opacity-0 sm:translate-y-0 sm:scale-95"}`}>

        <header className="flex items-center gap-3 bg-ink px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10"><MehloFace mood={faceMood} className="h-10 w-10" /></span>
          <div className="min-w-0">
            <p className="text-[17px] font-bold leading-tight">Mehlo</p>
            <p className="flex items-center gap-1.5 text-[13px] text-white/70" aria-live="polite">
              <span className={`h-2 w-2 rounded-full ${faceMood === "idle" || faceMood === "happy" ? "bg-go" : "bg-sun"}`} />
              {voiceMode && voice.state === "connecting" ? "Connecting" : STATUS[faceMood]}
            </p>
          </div>
          <button type="button" aria-label="Close chat" onClick={() => { if (voiceMode) endVoice(); show(false); }}
            className="ml-auto grid h-10 w-10 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white">
            <Icon name="close" className="h-5 w-5" />
          </button>
        </header>

        {voiceMode ? (
          /* Voice: Mehlo's face is the conversation */
          <div className="relative flex flex-1 flex-col items-center overflow-hidden bg-ink px-6 pb-[max(20px,env(safe-area-inset-bottom))] text-center text-white">
            <div className="flex flex-1 flex-col items-center justify-center">
              <MehloFace mood={voice.mood} className="h-44 w-44 sm:h-48 sm:w-48" />
              <p className="mt-4 text-[15px] font-semibold text-white/80" aria-live="polite">
                {voice.state === "connecting" ? "Getting ready" : voice.muted ? "You're muted"
                  : voice.mood === "speaking" ? "Mehlo is talking" : voice.mood === "thinking" ? "Thinking" : "Go ahead, I'm listening"}
              </p>
              <div className="mt-2 flex h-5 items-end gap-1" aria-hidden="true">
                {[0.5, 0.8, 1, 0.8, 0.5].map((k, i) => (
                  <span key={i} className="w-1.5 rounded-full bg-go transition-[height] duration-75" style={{ height: `${4 + Math.min(1, voice.level * k * 1.6) * 16}px` }} />
                ))}
              </div>
              <div className="mt-6 min-h-[96px] max-w-sm">
                {latest("mehlo") && <p className="text-[18px] font-semibold leading-snug">{latest("mehlo")}</p>}
                {lastVoice?.who === "you" && <p className="mt-2 text-[15px] text-white/60">{lastVoice.text}</p>}
              </div>
            </div>
            <div className="flex w-full max-w-sm items-center justify-center gap-3">
              <button type="button" onClick={() => voice.setMuted(!voice.muted)} aria-pressed={voice.muted} aria-label={voice.muted ? "Unmute" : "Mute"}
                className={`grid h-14 w-14 place-items-center rounded-full ${voice.muted ? "bg-sun text-ink" : "bg-white/10 text-white hover:bg-white/20"}`}>
                <Icon name={voice.muted ? "micOff" : "mic"} className="h-6 w-6" />
              </button>
              <button type="button" onClick={endVoice} className="btn h-14 flex-1 bg-flare text-[16px] text-white hover:bg-[#d96a10]">
                <Icon name="chat" className="h-5 w-5" />Back to typing
              </button>
            </div>
          </div>
        ) : (
          <>
            <div ref={list} className="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-5" aria-live="polite">
              {msgs.map((m, i) => <Bubble key={i} m={m} signedIn={!!session} />)}
              {busy && (
                <div className="flex items-end gap-2" aria-label="Mehlo is thinking">
                  <MehloFace mood="thinking" className="h-7 w-7 shrink-0" />
                  <div className="inline-flex gap-1 rounded-[20px] rounded-bl-md bg-white px-4 py-3.5 shadow-sm">
                    {[0, 1, 2].map((d) => <i key={d} className="h-2 w-2 animate-bounce rounded-full bg-[#c1b3d8]" style={{ animationDelay: `${d * 0.15}s` }} />)}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-hairline bg-white pb-[max(8px,env(safe-area-inset-bottom))]">
              {follow.length > 0 && (
                <div className="flex gap-2 overflow-x-auto px-3 pt-3 [scrollbar-width:none]">
                  {follow.map((q) => (
                    <button key={q} type="button" onClick={() => ask(q)}
                      className="shrink-0 rounded-full bg-lilac px-3.5 py-2 text-[14px] font-bold text-brand transition hover:bg-[#e6d3f7]">{q}</button>
                  ))}
                </div>
              )}
              <form onSubmit={submit} className="flex items-end gap-2 px-3 pb-1 pt-3">
                <div className="flex min-h-[48px] flex-1 items-end rounded-[24px] bg-canvas pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-ink/20">
                  <textarea ref={input} rows={1} value={text} maxLength={500}
                    onChange={(e) => { setText(e.target.value); e.target.style.height = "0px"; e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`; }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                    placeholder="Ask Mehlo anything" aria-label="Your question"
                    className="max-h-[120px] min-w-0 flex-1 resize-none bg-transparent py-3 text-[16px] leading-snug outline-none placeholder:text-ink-faint" />
                  <button type="submit" aria-label="Send" disabled={!text.trim() || busy}
                    className="mb-1.5 ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-white transition disabled:bg-transparent disabled:text-ink-faint">
                    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                  </button>
                </div>
                {aiVoice !== false && (
                  <button type="button" onClick={startVoice} aria-label="Talk to Mehlo"
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-go text-ink transition hover:bg-go-hi">
                    <Icon name="mic" className="h-[22px] w-[22px]" />
                  </button>
                )}
              </form>
              <p className="px-4 pb-1 pt-1.5 text-center text-[12px] text-ink-faint">
                Mehlo can get things wrong. Check details on the official site. <Link to="/privacy" className="underline">Privacy</Link>
              </p>
            </div>
          </>
        )}
      </section>

      {/* Launcher */}
      <button type="button" aria-label={open ? "Close Mehlo" : "Ask Mehlo, your Tumbo guide"} aria-expanded={open}
        onClick={() => { if (open && voiceMode) endVoice(); show(!open); }}
        className={`fixed bottom-4 right-4 z-50 grid h-[68px] w-[68px] place-items-center rounded-full bg-white shadow-[0_12px_30px_rgba(38,69,133,.28)] transition duration-300 hover:scale-105 sm:bottom-6 sm:right-6 sm:h-[76px] sm:w-[76px] ${open ? "max-sm:pointer-events-none max-sm:scale-0 max-sm:opacity-0" : ""}`}>
        {open
          ? <Icon name="close" className="h-7 w-7 text-ink" />
          : <MehloFace mood={faceMood} className="h-[60px] w-[60px] sm:h-[68px] sm:w-[68px]" />}
        {!open && !store.get(GREETED) && <span className="absolute right-1 top-1 h-3.5 w-3.5 rounded-full border-[2.5px] border-white bg-go" />}
      </button>
    </div>
  );
}

function Bubble({ m, signedIn }: { m: Msg; signedIn: boolean }) {
  if (m.who === "me") {
    return (
      <div className="max-w-[85%] animate-rise self-end rounded-[20px] rounded-br-md bg-brand px-4 py-2.5 text-[15px] leading-snug text-white">
        {m.voice && <Icon name="mic" className="mr-1 inline h-3.5 w-3.5 opacity-70" />}{m.text}
      </div>
    );
  }
  return (
    <div className="flex max-w-[92%] animate-rise items-end gap-2 self-start">
      <MehloFace still className="h-7 w-7 shrink-0" />
      <div className="min-w-0 space-y-2">
        <div className="rounded-[20px] rounded-bl-md bg-white px-4 py-2.5 text-[15px] leading-snug text-ink shadow-sm">
          {m.voice && <Icon name="mic" className="mr-1 inline h-3.5 w-3.5 text-ink-faint" />}{m.text}
        </div>
        {m.items && m.items.length > 0 && (
          <ul className="space-y-2">
            {m.items.map((it, i) => (
              <li key={it.id ?? i} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <div className="min-w-0 flex-1">
                  {it.type && <TypeBadge type={it.type} />}
                  <p className="mt-1 line-clamp-2 text-[14px] font-bold leading-snug text-ink">{it.title}</p>
                  <p className="truncate text-[13px] text-ink-soft">
                    {[it.organisation, closes(it.days_left), it.note].filter(Boolean).join(". ")}
                  </p>
                </div>
                {it.id != null && <SlipButton opportunityId={it.id} onAdded={flyToSlip} className="h-10 w-10" />}
              </li>
            ))}
          </ul>
        )}
        {m.cta === "join" && !signedIn && <Link to="/signup" className="btn-primary h-10 px-4 text-[14px]">Join free</Link>}
        {m.cta && PAGE_CTA[m.cta] && (
          <Link to={PAGE_CTA[m.cta].to} className="btn-ink h-10 px-4 text-[14px]">{PAGE_CTA[m.cta].label}</Link>
        )}
        {m.cta === "app" && !signedIn && <Link to="/signup" className="btn-primary h-10 px-4 text-[14px]">Join free to get the app</Link>}
        {m.cta === "explore" && (
          <Link to={signedIn ? "/explore" : "/signup"} className="btn-secondary h-10 px-4 text-[14px]">
            {signedIn ? "Explore everything" : "Join free to see everything"}
          </Link>
        )}
      </div>
    </div>
  );
}
