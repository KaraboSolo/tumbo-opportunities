import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Session } from "@google/genai";
import { callFunction } from "../lib/supabase";
import { type Mic, Speaker, startMic } from "../lib/liveAudio";
import { useSetting } from "../lib/settings";
import { Icon } from "../components/Icon";
import { MehloFace, type Mood } from "../components/Mehlo";
import { Alert, Spinner } from "../components/ui";

interface Opp { id: number; title: string; organisation: string | null; type: string }
interface Line { who: "interviewer" | "you"; text: string }
interface Feedback {
  summary: string;
  went_well: string[];
  work_on: string[];
  answers: { question: string; tip: string; stronger: string }[];
}
interface Past { id: number; started_at: string; feedback: Feedback | null }

type Phase = "intro" | "connecting" | "live" | "wrapping" | "debrief";

const FUNDING = ["bursary", "scholarship", "learnership", "apprenticeship"];
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Interview practice: Mehlo plays the interviewer out loud, then gives notes. */
export function Interview() {
  const { kind, id } = useParams();
  const target = useMemo(() => (kind === "match" ? { match_id: Number(id) } : { opportunity_id: Number(id) }), [kind, id]);
  const enabled = useSetting("interview_practice_enabled");

  const [opp, setOpp] = useState<Opp | null>(null);
  const [past, setPast] = useState<Past[] | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [error, setError] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood>("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [muted, setMuted] = useState(false);
  const [typing, setTyping] = useState(false);
  const [noMic, setNoMic] = useState(false);
  const [typed, setTyped] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [tooShort, setTooShort] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const session = useRef<Session | null>(null);
  const mic = useRef<Mic | null>(null);
  const speaker = useRef<Speaker | null>(null);
  const sessionId = useRef<number | null>(null);
  const linesRef = useRef<Line[]>([]);
  const heard = useRef(0);
  const ended = useRef(false);

  // The listing's name, and earlier practice for it.
  useEffect(() => {
    callFunction<{ opportunity: Opp; past: Past[] }>("interview", { op: "get", ...target })
      .then((r) => {
        setOpp(r.opportunity);
        setPast(r.past);
      })
      .catch((e: Error) => setError(e.message));
  }, [target]);

  // Clock and mood: speaking while audio plays, thinking after they stop talking, otherwise listening.
  useEffect(() => {
    if (phase !== "live") return;
    const t0 = Date.now();
    const clock = window.setInterval(() => setSeconds(Math.floor((Date.now() - t0) / 1000)), 1000);
    let raf = 0;
    const tick = () => {
      const sp = speaker.current;
      if (sp?.playing) setMood("speaking");
      else if (Date.now() - heard.current < 2500 && heard.current > 0 && Date.now() - heard.current > 700) setMood("thinking");
      else setMood("listening");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.clearInterval(clock);
      cancelAnimationFrame(raf);
    };
  }, [phase]);

  useEffect(() => () => teardown(), []);

  function teardown() {
    ended.current = true;
    mic.current?.stop();
    mic.current = null;
    try { session.current?.close(); } catch { /* closed */ }
    session.current = null;
    speaker.current?.close();
    speaker.current = null;
  }

  function addText(who: Line["who"], text: string) {
    const cur = linesRef.current;
    const last = cur[cur.length - 1];
    const next = last && last.who === who ? [...cur.slice(0, -1), { who, text: last.text + text }] : [...cur, { who, text: text.trimStart() }];
    linesRef.current = next;
    setLines(next);
  }

  async function start() {
    setError(null);
    setPhase("connecting");
    ended.current = false;
    linesRef.current = [];
    setLines([]);
    setSeconds(0);
    setFeedback(null);
    setTooShort(false);
    try {
      speaker.current = new Speaker();
      await speaker.current.resume();
      const [{ GoogleGenAI, Modality }, live] = await Promise.all([
        import("@google/genai"),
        callFunction<{ token: string; model: string; session_id: number }>("interview", { op: "start", ...target }),
      ]);
      sessionId.current = live.session_id;
      const ai = new GoogleGenAI({ apiKey: live.token, httpOptions: { apiVersion: "v1alpha" } });
      session.current = await ai.live.connect({
        model: live.model,
        config: { responseModalities: [Modality.AUDIO] },
        callbacks: {
          onmessage: (m) => {
            const sc = m.serverContent;
            if (!sc) return;
            if (sc.interrupted) speaker.current?.flush();
            for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) speaker.current?.play(p.inlineData.data);
            if (sc.outputTranscription?.text) addText("interviewer", sc.outputTranscription.text);
            if (sc.inputTranscription?.text) {
              heard.current = Date.now();
              addText("you", sc.inputTranscription.text);
            }
          },
          onerror: () => !ended.current && setError("The connection dropped. Your answers so far are kept: end the interview to get notes, or start again."),
          onclose: () => {
            if (!ended.current) setError("The interview connection closed. End the interview to get notes on what you covered.");
          },
        },
      });
      try {
        mic.current = await startMic(
          (b64) => session.current?.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } }),
          (l) => {
            setLevel(l);
            if (l > 0.12) heard.current = Date.now();
          },
        );
        setNoMic(false);
      } catch {
        // No microphone (blocked or missing): carry on with typed answers. Mehlo still speaks.
        setNoMic(true);
        setTyping(true);
      }
      session.current.sendClientContent({ turns: [{ role: "user", parts: [{ text: "Hi, I'm ready to start." }] }], turnComplete: true });
      setPhase("live");
    } catch (e) {
      teardown();
      const msg = (e as Error).message ?? "";
      setError(/permission|denied|notallowed/i.test(msg) || (e as Error).name === "NotAllowedError"
        ? "Tumbo needs your microphone for this. Allow it in your browser's site settings, then try again."
        : msg || "We couldn't start the interview. Try again in a minute.");
      setPhase("intro");
    }
  }

  function sendTyped() {
    const t = typed.trim();
    if (!t || !session.current) return;
    addText("you", (linesRef.current[linesRef.current.length - 1]?.who === "you" ? " " : "") + t);
    session.current.sendClientContent({ turns: [{ role: "user", parts: [{ text: t }] }], turnComplete: true });
    heard.current = Date.now();
    setTyped("");
  }

  function toggleMute() {
    const m = !muted;
    setMuted(m);
    mic.current?.setMuted(m);
  }

  async function end() {
    teardown();
    setPhase("wrapping");
    setMood("thinking");
    try {
      const r = await callFunction<{ feedback: Feedback | null; reason?: string }>("interview", {
        op: "finish", session_id: sessionId.current, transcript: linesRef.current,
      });
      setFeedback(r.feedback);
      setTooShort(r.reason === "too_short");
      if (r.feedback) setPast((p) => [{ id: sessionId.current!, started_at: new Date().toISOString(), feedback: r.feedback }, ...(p ?? [])]);
    } catch (e) {
      setError((e as Error).message);
    }
    setMood("happy");
    setPhase("debrief");
  }

  if (enabled === false) {
    return (
      <div className="card mx-auto max-w-xl text-center">
        <p className="text-[17px]">Interview practice is switched off for now.</p>
        <Link to="/slip" className="btn-secondary mt-4">Back to My Slip</Link>
      </div>
    );
  }
  if (!opp) return error ? <Alert>{error}</Alert> : <Spinner label="Getting the room ready" />;

  const funding = FUNDING.includes(opp.type);
  const interviewerLine = [...lines].reverse().find((l) => l.who === "interviewer");
  const lastLine = lines[lines.length - 1];
  const yourLine = lastLine?.who === "you" ? lastLine : null;
  const status = mood === "speaking" ? "Mehlo is talking" : mood === "thinking" ? "Mehlo is thinking"
    : noMic ? "Your turn. Type your answer below." : muted ? "You're muted" : "Your turn. Take your time.";

  return (
    <div className="mx-auto max-w-4xl">
      {phase !== "live" && (
        <Link to="/slip" className="btn-ghost -ml-3 mb-2"><Icon name="chevronLeft" className="h-4 w-4" />My Slip</Link>
      )}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {(phase === "intro" || phase === "connecting") && (
        <div className="grid items-center gap-8 md:grid-cols-[1fr_300px]">
          <div>
            <h1 className="display text-[38px] text-ink sm:text-[52px]">Practise your interview</h1>
            <p className="mt-2 text-[18px] text-ink-soft">{opp.title}{opp.organisation ? ` at ${opp.organisation}` : ""}</p>
            <ul className="mt-6 space-y-3 text-[16px] text-ink">
              <li className="flex gap-3"><Icon name="mic" className="mt-0.5 h-5 w-5 shrink-0 text-brand" />Mehlo plays the {funding ? "selection panel" : "interviewer"} and talks to you out loud. Answer the way you would in the room.</li>
              <li className="flex gap-3"><Icon name="clock" className="mt-0.5 h-5 w-5 shrink-0 text-brand" />About ten minutes, five or six questions, based on the listing and your CV.</li>
              <li className="flex gap-3"><Icon name="chat" className="mt-0.5 h-5 w-5 shrink-0 text-brand" />Stuck? Say so. Mehlo will give you a hint, like a kind interviewer would.</li>
              <li className="flex gap-3"><Icon name="document" className="mt-0.5 h-5 w-5 shrink-0 text-brand" />At the end you get notes on each answer. No marks, just what to keep and what to sharpen.</li>
            </ul>
            <p className="mt-5 text-sm text-ink-faint">Find a quiet spot. Earphones help. We keep the words of the conversation in your account, never the recording.</p>
            <button type="button" className="btn-primary mt-6 px-7 py-3 text-[17px]" onClick={start} disabled={phase === "connecting"}>
              <Icon name="mic" className="h-5 w-5" />{phase === "connecting" ? "Connecting" : "Start interview"}
            </button>
          </div>
          <div className="flex justify-center">
            <MehloFace mood={phase === "connecting" ? "thinking" : "idle"} className="h-56 w-56 md:h-72 md:w-72" />
          </div>
        </div>
      )}

      {phase === "intro" && past && past.length > 0 && (
        <section className="mt-12">
          <h2 className="display text-[26px] text-ink">Your earlier practice</h2>
          <div className="mt-3 space-y-3">
            {past.map((p) => p.feedback && (
              <details key={p.id} className="card">
                <summary className="cursor-pointer font-bold text-ink">
                  {new Date(p.started_at).toLocaleDateString("en-ZA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
                </summary>
                <Notes f={p.feedback} />
              </details>
            ))}
          </div>
        </section>
      )}

      {phase === "live" && (
        <section className="relative overflow-hidden rounded-[32px] bg-ink px-5 pb-6 pt-5 text-white shadow-lift sm:px-10 sm:pb-8" aria-label="Interview in progress">
          <div className="flex items-center justify-between text-[14px] text-white/70">
            <span className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-flare" />{mmss(seconds)}</span>
            <span className="truncate pl-4">{opp.organisation ?? opp.title}</span>
          </div>

          <div className="mt-4 flex flex-col items-center">
            <MehloFace mood={mood} className="h-44 w-44 sm:h-56 sm:w-56" />
            <p className="mt-3 text-[15px] font-semibold text-white/80" aria-live="polite">{status}</p>
            {/* Their voice level, so they know they're heard. */}
            <div className={`mt-2 h-5 items-end gap-1 ${noMic ? "hidden" : "flex"}`} aria-hidden="true">
              {[0.5, 0.8, 1, 0.8, 0.5].map((k, i) => (
                <span key={i} className="w-1.5 rounded-full bg-go transition-[height] duration-75" style={{ height: `${4 + Math.min(1, level * k * 1.6) * 16}px` }} />
              ))}
            </div>
          </div>

          <div className="mx-auto mt-5 min-h-[120px] max-w-2xl text-center">
            {interviewerLine && <p className="text-[19px] font-semibold leading-snug sm:text-[22px]">{interviewerLine.text}</p>}
            {yourLine && <p className="mt-3 text-[15px] text-white/60">{yourLine.text}</p>}
          </div>

          {noMic && (
            <p className="mx-auto mt-3 max-w-2xl rounded-2xl bg-white/10 px-4 py-2.5 text-center text-[14px] text-white/80">
              We can't use your microphone, so type your answers. To talk instead, allow the microphone in your browser's site settings and start again.
            </p>
          )}
          {typing && (
            <form className="mx-auto mt-4 flex max-w-2xl gap-2" onSubmit={(e) => { e.preventDefault(); sendTyped(); }}>
              <input className="input border-white/20 bg-white/10 text-white placeholder:text-white/50 focus:border-white" autoFocus
                placeholder="Type your answer" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type your answer" />
              <button type="submit" className="btn-primary" disabled={!typed.trim()}>Send</button>
            </form>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {!noMic && <button type="button" onClick={toggleMute} aria-pressed={muted}
              className={`btn ${muted ? "bg-sun text-ink" : "bg-white/10 text-white hover:bg-white/20"}`}>
              <Icon name={muted ? "micOff" : "mic"} className="h-4 w-4" />{muted ? "Unmute" : "Mute"}
            </button>}
            {!noMic && <button type="button" onClick={() => setTyping((t) => !t)} className="btn bg-white/10 text-white hover:bg-white/20">
              <Icon name="chat" className="h-4 w-4" />{typing ? "Hide typing" : "Type instead"}
            </button>}
            <button type="button" onClick={end} className="btn bg-flare text-white hover:bg-[#d96a10]">End interview</button>
          </div>
        </section>
      )}

      {phase === "wrapping" && (
        <div className="card flex flex-col items-center py-14 text-center" role="status">
          <MehloFace mood="thinking" className="h-28 w-28" />
          <p className="mt-5 text-[19px] font-bold">Writing your notes</p>
          <p className="mt-1 text-ink-soft">Going through each answer. This takes about 15 seconds.</p>
        </div>
      )}

      {phase === "debrief" && (
        <div>
          <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
            <MehloFace mood="happy" className="h-24 w-24 shrink-0" />
            <div>
              <h1 className="display text-[36px] text-ink sm:text-[44px]">{feedback ? "Well done for practising" : "That was short"}</h1>
              <p className="mt-1 text-ink-soft">{opp.title}{opp.organisation ? ` at ${opp.organisation}` : ""}, {mmss(seconds)} long</p>
            </div>
          </div>
          {tooShort && (
            <div className="card mt-6">
              <p>There wasn't enough of your answers to give useful notes. Try again and answer a few questions in full; even two minutes of talking helps.</p>
            </div>
          )}
          {feedback && <div className="card mt-6 sm:p-8"><Notes f={feedback} /></div>}
          {lines.length > 0 && (
            <div className="mt-4">
              <button type="button" className="btn-ghost" onClick={() => setShowAll((s) => !s)}>{showAll ? "Hide" : "Show"} the conversation</button>
              {showAll && (
                <ol className="card mt-2 space-y-3">
                  {lines.map((l, i) => (
                    <li key={i} className={l.who === "you" ? "pl-6 text-ink" : "text-ink-soft"}>
                      <span className="font-bold">{l.who === "you" ? "You" : "Mehlo"}: </span>{l.text}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={start}><Icon name="mic" className="h-4 w-4" />Practise again</button>
            <Link to="/slip" className="btn-secondary">Back to My Slip</Link>
          </div>
        </div>
      )}
    </div>
  );
}

function Notes({ f }: { f: Feedback }) {
  return (
    <div className="mt-2 space-y-6">
      <p className="text-[17px] leading-relaxed text-ink">{f.summary}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-go-soft p-5">
          <h3 className="font-bold text-go-ink">Keep doing</h3>
          <ul className="mt-2 space-y-2 text-[15px] text-ink">{f.went_well.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
        <div className="rounded-2xl bg-sun-soft p-5">
          <h3 className="font-bold text-ink">Work on</h3>
          <ul className="mt-2 space-y-2 text-[15px] text-ink">{f.work_on.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      </div>
      {f.answers.length > 0 && (
        <div>
          <h3 className="text-[17px] font-bold text-ink">Question by question</h3>
          <div className="mt-2 divide-y divide-hairline">
            {f.answers.map((a, i) => (
              <details key={i} className="group py-3">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-semibold text-ink">
                  {a.question}
                  <Icon name="chevronRight" className="mt-1 h-4 w-4 shrink-0 transition group-open:rotate-90" />
                </summary>
                <p className="mt-2 text-[15px] text-ink-soft">{a.tip}</p>
                <blockquote className="mt-2 rounded-2xl bg-lilac p-4 text-[15px] text-ink">
                  <span className="mb-1 block text-[13px] font-bold text-brand">A stronger way to say it</span>
                  {a.stronger}
                </blockquote>
              </details>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
