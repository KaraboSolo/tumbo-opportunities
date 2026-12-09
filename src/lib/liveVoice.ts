import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@google/genai";
import { type Mic, Speaker, startMic } from "./liveAudio";
import type { Mood } from "../components/Mehlo";

export interface VoiceLine { who: "mehlo" | "you"; text: string }

/**
 * A spoken conversation with Gemini Live. `getToken` returns a one-use token from our server;
 * the API key never reaches the browser. Mood follows the conversation for Mehlo's face.
 */
export function useLiveVoice(getToken: () => Promise<{ token: string; model: string; max_seconds?: number }>) {
  const [state, setState] = useState<"off" | "connecting" | "on">("off");
  const [mood, setMood] = useState<Mood>("idle");
  const [lines, setLines] = useState<VoiceLine[]>([]);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMutedState] = useState(false);

  const session = useRef<Session | null>(null);
  const mic = useRef<Mic | null>(null);
  const speaker = useRef<Speaker | null>(null);
  const linesRef = useRef<VoiceLine[]>([]);
  const heard = useRef(0);
  const ending = useRef(false);
  const cap = useRef<number>();

  const add = (who: VoiceLine["who"], text: string) => {
    const cur = linesRef.current;
    const last = cur[cur.length - 1];
    linesRef.current = last && last.who === who
      ? [...cur.slice(0, -1), { who, text: last.text + text }]
      : [...cur, { who, text: text.trimStart() }];
    setLines(linesRef.current);
  };

  const stop = useCallback((): VoiceLine[] => {
    ending.current = true;
    window.clearTimeout(cap.current);
    mic.current?.stop();
    mic.current = null;
    try { session.current?.close(); } catch { /* already closed */ }
    session.current = null;
    speaker.current?.close();
    speaker.current = null;
    setState("off");
    setMood("idle");
    setLevel(0);
    return linesRef.current.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text);
  }, []);

  useEffect(() => () => { stop(); }, [stop]);

  // Face: speaking while audio plays, thinking just after they stop talking, otherwise listening.
  useEffect(() => {
    if (state !== "on") return;
    let raf = 0;
    const tick = () => {
      const now = Date.now();
      if (speaker.current?.playing) setMood("speaking");
      else if (heard.current && now - heard.current > 700 && now - heard.current < 2500) setMood("thinking");
      else setMood("listening");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  const start = useCallback(async (greeting = "Hi") => {
    setError(null);
    setState("connecting");
    setMood("thinking");
    ending.current = false;
    linesRef.current = [];
    setLines([]);
    heard.current = 0;
    try {
      speaker.current = new Speaker();
      await speaker.current.resume();
      // Ask for the microphone first, so a blocked mic doesn't spend a token.
      const pending: string[] = [];
      mic.current = await startMic(
        (b64) => {
          if (session.current) session.current.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } });
          else if (pending.length < 30) pending.push(b64);
        },
        (l) => {
          setLevel(l);
          if (l > 0.12) heard.current = Date.now();
        },
      );
      const [{ GoogleGenAI, Modality }, t] = await Promise.all([import("@google/genai"), getToken()]);
      const ai = new GoogleGenAI({ apiKey: t.token, httpOptions: { apiVersion: "v1alpha" } });
      session.current = await ai.live.connect({
        model: t.model,
        config: { responseModalities: [Modality.AUDIO] },
        callbacks: {
          onmessage: (m) => {
            const sc = m.serverContent;
            if (!sc) return;
            if (sc.interrupted) speaker.current?.flush();
            for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) speaker.current?.play(p.inlineData.data);
            if (sc.outputTranscription?.text) add("mehlo", sc.outputTranscription.text);
            if (sc.inputTranscription?.text) {
              heard.current = Date.now();
              add("you", sc.inputTranscription.text);
            }
          },
          onerror: () => { if (!ending.current) setError("The voice connection dropped. You can carry on by typing."); },
          onclose: () => { if (!ending.current) { setError("The voice chat ended."); stop(); } },
        },
      });
      session.current.sendClientContent({ turns: [{ role: "user", parts: [{ text: greeting }] }], turnComplete: true });
      setState("on");
      if (t.max_seconds) cap.current = window.setTimeout(() => { setError("Voice chats last up to five minutes. Tap the mic to start another."); stop(); }, t.max_seconds * 1000);
    } catch (e) {
      const err = e as Error;
      stop();
      setError(err.name === "NotAllowedError" || /permission|denied|not allowed/i.test(err.message ?? "")
        ? "I need your microphone to talk. Allow it in your browser's site settings, or type instead."
        : err.name === "NotFoundError" ? "I can't find a microphone on this device. You can type instead."
        : err.message || "I couldn't start the voice chat. Try typing instead.");
    }
  }, [getToken, stop]);

  const setMuted = (m: boolean) => {
    setMutedState(m);
    mic.current?.setMuted(m);
  };

  return { state, mood, lines, level, error, setError, muted, setMuted, start, stop };
}
