import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { useToolState } from "../../lib/toolsStore";
import { Busy, Field, Problem, runTool, Step, ToolPage } from "./shared";

interface Q { question: string; why_they_ask: string; tip: string }
interface Feedback { strengths: string[]; improve: string[]; stronger_answer: string }
interface State {
  role: string; kind: "job" | "learnership" | "bursary" | "university"; about: string;
  questions: Q[]; answers: Record<number, string>; feedback: Record<number, Feedback>;
}
const START: State = { role: "", kind: "job", about: "", questions: [], answers: {}, feedback: {} };
const KINDS = [
  { v: "job" as const, label: "Job" },
  { v: "learnership" as const, label: "Learnership or internship" },
  { v: "bursary" as const, label: "Bursary or scholarship" },
  { v: "university" as const, label: "University or res" },
];

export function InterviewTool() {
  const [s, setS, left, clear] = useToolState<State>("interview", START);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(s.questions.length ? 0 : null);

  async function prepare() {
    setBusy("q"); setError(null);
    try {
      const r = await runTool<{ questions: Q[] }>("questions", { role: s.role, kind: s.kind, about: s.about });
      setS({ ...s, questions: r.questions, answers: {}, feedback: {} });
      setOpen(0);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  async function check(i: number) {
    setBusy(`f${i}`); setError(null);
    try {
      const r = await runTool<Feedback>("feedback", { role: s.role, question: s.questions[i].question, answer: s.answers[i] ?? "" });
      setS({ ...s, feedback: { ...s.feedback, [i]: r } });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  const done = Object.keys(s.feedback).length;

  return (
    <ToolPage tool="/tools/interview" minutesLeft={left} onClear={() => { clear(); setOpen(null); }}>
      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <div className="space-y-4 lg:sticky lg:top-24">
          <Step n={1} title="The interview">
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => <button key={k.v} type="button" className="chip" aria-pressed={s.kind === k.v} onClick={() => setS({ ...s, kind: k.v })}>{k.label}</button>)}
            </div>
            <Field label="Role or opportunity">
              <input className="input" value={s.role} onChange={(e) => setS({ ...s, role: e.target.value })} maxLength={250}
                placeholder="e.g. Junior data capturer at Capitec" />
            </Field>
            <Field label="About you (optional)" hint="Helps the tips point to your own examples.">
              <textarea className="input min-h-[90px]" value={s.about} onChange={(e) => setS({ ...s, about: e.target.value })}
                placeholder="e.g. Matric 2024, part-time cashier, love working with numbers" />
            </Field>
            <button type="button" className="btn-primary w-full" disabled={!s.role.trim() || !!busy} onClick={prepare}>
              {busy === "q" ? <Busy text="Preparing questions" /> : <><Icon name="sparkles" className="h-4 w-4" />{s.questions.length ? "Get new questions" : "Get my questions"}</>}
            </button>
          </Step>
          {s.questions.length > 0 && (
            <p className="px-2 text-[14px] text-ink-soft">
              {done === 0 ? "Pick a question, type your answer the way you'd say it, and get feedback." : `You've practised ${done} of ${s.questions.length}. Keep going.`}
            </p>
          )}
          <div className="rounded-3xl bg-lilac p-5 text-[14px] text-ink">
            <p className="font-bold">Want to practise out loud?</p>
            <p className="mt-1 text-ink-soft">Members can do a spoken mock interview with Mehlo for any opportunity on their slip.</p>
            <Link to="/signup" className="mt-2 inline-block font-bold text-brand underline">Join free</Link>
          </div>
          <Problem error={error} />
        </div>

        <div>
          {s.questions.length === 0 ? (
            <div className="grid min-h-[420px] place-items-center rounded-[28px] border-[1.5px] border-dashed border-hairline p-8 text-center">
              <div>
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-lilac text-brand"><Icon name="chat" className="h-7 w-7" /></span>
                <p className="mt-4 text-[18px] font-bold text-ink">Your practice questions show up here</p>
                <p className="mt-1 max-w-sm text-[14px] text-ink-soft">With why they ask each one, how to answer it, and feedback on your answers.</p>
              </div>
            </div>
          ) : (
            <ol className="space-y-3">
              {s.questions.map((q, i) => {
                const fb = s.feedback[i];
                const isOpen = open === i;
                return (
                  <li key={i} className={`overflow-hidden rounded-3xl bg-white shadow-card transition ${isOpen ? "ring-2 ring-ink" : ""}`}>
                    <button type="button" className="flex w-full items-start gap-4 p-5 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i)}>
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-extrabold ${fb ? "bg-go text-ink" : "bg-canvas text-ink-soft"}`}>
                        {fb ? <Icon name="check" className="h-4 w-4" /> : i + 1}
                      </span>
                      <span className="flex-1 text-[17px] font-bold leading-snug text-ink">{q.question}</span>
                      <Icon name="chevronRight" className={`mt-1 h-5 w-5 shrink-0 text-ink-faint transition ${isOpen ? "rotate-90" : ""}`} />
                    </button>
                    {isOpen && (
                      <div className="space-y-4 border-t border-hairline p-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-2xl bg-canvas p-4 text-[14px]"><p className="font-bold text-ink">Why they ask</p><p className="mt-1 text-ink-soft">{q.why_they_ask}</p></div>
                          <div className="rounded-2xl bg-sun-soft p-4 text-[14px]"><p className="font-bold text-ink">How to answer</p><p className="mt-1 text-ink-soft">{q.tip}</p></div>
                        </div>
                        <Field label="Your answer" hint="Write it the way you'd say it in the room.">
                          <textarea className="input min-h-[130px]" value={s.answers[i] ?? ""} maxLength={2500}
                            onChange={(e) => setS({ ...s, answers: { ...s.answers, [i]: e.target.value } })} />
                        </Field>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className="btn-ink" disabled={!!busy || (s.answers[i] ?? "").trim().length < 5} onClick={() => check(i)}>
                            {busy === `f${i}` ? <Busy text="Reading your answer" /> : fb ? "Check it again" : "Get feedback"}
                          </button>
                          {i < s.questions.length - 1 && <button type="button" className="btn-ghost" onClick={() => setOpen(i + 1)}>Next question</button>}
                        </div>
                        {fb && (
                          <div className="space-y-3 animate-rise">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <List title="What worked" items={fb.strengths} dot="bg-go" />
                              <List title="Try this" items={fb.improve} dot="bg-flare" />
                            </div>
                            <div className="rounded-2xl bg-lilac p-4">
                              <p className="text-[14px] font-bold text-ink">A stronger way to say it</p>
                              <p className="mt-1 whitespace-pre-line text-[15px] text-ink-soft">{fb.stronger_answer}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </ToolPage>
  );
}

function List({ title, items, dot }: { title: string; items: string[]; dot: string }) {
  return (
    <div className="rounded-2xl border border-hairline p-4">
      <p className="text-[14px] font-bold text-ink">{title}</p>
      <ul className="mt-2 space-y-1.5 text-[14px] text-ink-soft">
        {items.map((t) => <li key={t} className="flex gap-2"><span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />{t}</li>)}
      </ul>
    </div>
  );
}
