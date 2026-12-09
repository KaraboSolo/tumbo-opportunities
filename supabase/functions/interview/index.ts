// Interview practice with Mehlo.
//   get    {opportunity_id | match_id} -> the listing's name and earlier practice notes (no AI)
//   start  {opportunity_id | match_id} -> a one-use, short-lived Gemini Live token with the interviewer's
//                                         brief locked in, plus a session id. The API key never leaves here.
//   finish {session_id, transcript}    -> saves the transcript and writes the feedback notes (AI)
import { GoogleGenAI, Modality } from "npm:@google/genai@^3.8.0";
import { adminClient, env, HttpError, json, rateLimit, requireUser, serve, isAiPaused, AI_PAUSED_MESSAGE } from "../_shared/http.ts";
import { generateJson } from "../_shared/gemini.ts";
import { clip, loadCandidate, oppForModel, resolveOpportunity, settingOn } from "../_shared/candidate.ts";
import { feedbackSchema, feedbackSystem, interviewerBrief, isFeedback } from "./prompts.ts";

const DAY = 24 * 3600_000;
const LIVE_MODEL = () => Deno.env.get("GEMINI_MODEL_LIVE") ?? "gemini-3.8-live";
const VOICE = () => Deno.env.get("GEMINI_LIVE_VOICE") ?? "Kore";
const WRITE_MODEL = () => Deno.env.get("GEMINI_MODEL_WRITE") ?? Deno.env.get("GEMINI_MODEL_RERANK") ?? "gemini-3.8-flash";
const FUNDING = ["bursary", "scholarship", "learnership", "apprenticeship"];

serve(async (req) => {
  const userId = await requireUser(req);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = adminClient();
  if (!(await settingOn("interview_practice_enabled"))) throw new HttpError(403, "Interview practice is switched off for now.");

  switch (body.op) {
    case "get": {
      const o = await resolveOpportunity(userId, body);
      const { data: past } = await db.from("interview_sessions").select("id, started_at, feedback")
        .eq("user_id", userId).eq("opportunity_id", o.id).not("feedback", "is", null).order("started_at", { ascending: false }).limit(5);
      return json({ opportunity: { id: o.id, title: o.title, organisation: o.organisation, type: o.type }, past: past ?? [] });
    }

    case "start": {
      if (await isAiPaused()) throw new HttpError(503, AI_PAUSED_MESSAGE);
      await rateLimit(userId, "interview_start", 6, DAY, "You've practised six times today. Take a break and come back tomorrow.");
      const o = await resolveOpportunity(userId, body);
      const { candidate } = await loadCandidate(userId);
      const funding = FUNDING.includes(o.type);
      const model = LIVE_MODEL();

      const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY"), httpOptions: { apiVersion: "v1alpha" } });
      const token = await ai.authTokens.create({
        config: {
          uses: 1,
          expireTime: new Date(Date.now() + 20 * 60_000).toISOString(),
          newSessionExpireTime: new Date(Date.now() + 2 * 60_000).toISOString(),
          liveConnectConstraints: {
            model,
            config: {
              responseModalities: [Modality.AUDIO],
              systemInstruction: interviewerBrief(oppForModel(o), candidate, funding),
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE() } } },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              temperature: 0.8,
            },
          },
          httpOptions: { apiVersion: "v1alpha" },
        },
      });
      const { data: session, error } = await db.from("interview_sessions")
        .insert({ user_id: userId, opportunity_id: o.id }).select("id").single();
      if (error) throw error;
      await db.from("llm_usage").insert({ function_name: "interview-live", model, input_tokens: 0, output_tokens: 0, user_id: userId });

      // Practising means they're at the interview stage: put it on the slip if it isn't there.
      await db.from("slip_items").upsert({ user_id: userId, opportunity_id: o.id, stage: "interview" }, { onConflict: "user_id,opportunity_id", ignoreDuplicates: true });

      return json({
        token: token.name,
        model,
        session_id: session.id,
        opportunity: { id: o.id, title: o.title, organisation: o.organisation, type: o.type },
      });
    }

    case "finish": {
      const { data: session } = await db.from("interview_sessions").select("*")
        .eq("id", Number(body.session_id)).eq("user_id", userId).maybeSingle();
      if (!session) throw new HttpError(404, "We couldn't find that practice session.");
      const raw = Array.isArray(body.transcript) ? body.transcript.slice(0, 200) : [];
      const transcript = raw
        .map((t: Record<string, unknown>) => ({ who: t.who === "you" ? "you" : "interviewer", text: String(t.text ?? "").trim().slice(0, 3000) }))
        .filter((t) => t.text);
      await db.from("interview_sessions").update({ transcript, ended_at: new Date().toISOString() }).eq("id", session.id);

      const answered = transcript.filter((t) => t.who === "you").map((t) => t.text).join(" ").split(/\s+/).length;
      if (answered < 25) return json({ feedback: null, reason: "too_short" });
      await rateLimit(userId, "interview_feedback", 10, DAY, "You've had a lot of feedback today. Try again tomorrow.");

      const o = await resolveOpportunity(userId, { opportunity_id: session.opportunity_id });
      const { candidate } = await loadCandidate(userId);
      const lines = transcript.map((t) => `${t.who === "you" ? "Candidate" : "Interviewer"}: ${t.text}`).join("\n");
      const feedback = await generateJson({
        functionName: "interview",
        model: WRITE_MODEL(),
        system: feedbackSystem,
        parts: [{
          text: `<opportunity>\n${JSON.stringify(oppForModel(o))}\n</opportunity>\n<candidate>\n${JSON.stringify(candidate)}\n</candidate>\n` +
            `<transcript>\n${clip(lines, 30000)}\n</transcript>`,
        }],
        schema: feedbackSchema,
        validate: isFeedback,
        temperature: 0.4,
        maxOutputTokens: 5000,
        userId,
      });
      const tidy = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").trim();
      const clean = {
        summary: tidy(feedback.summary),
        went_well: feedback.went_well.slice(0, 3).map(tidy),
        work_on: feedback.work_on.slice(0, 3).map(tidy),
        answers: feedback.answers.slice(0, 6).map((a) => ({ question: tidy(a.question), tip: tidy(a.tip), stronger: tidy(a.stronger) })),
      };
      await db.from("interview_sessions").update({ feedback: clean }).eq("id", session.id);
      return json({ feedback: clean });
    }

    default:
      throw new HttpError(400, "Unknown request.");
  }
});
