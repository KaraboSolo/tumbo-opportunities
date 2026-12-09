import { useState } from "react";
import { Icon } from "../../components/Icon";
import { useToolState } from "../../lib/toolsStore";
import { Busy, CopyButton, Field, Grow, PrivateBox, Problem, runTool, Step, ToolPage } from "./shared";

const PURPOSES = [
  { v: "apply", label: "Sending my application" },
  { v: "follow_up", label: "Following up" },
  { v: "thank_you", label: "Thank you after an interview" },
  { v: "ask", label: "Asking a question" },
  { v: "accept", label: "Accepting an offer" },
];
interface State { purpose: string; organisation: string; role: string; notes: string; name: string; phone: string; subject: string; body: string }
const START: State = { purpose: "apply", organisation: "", role: "", notes: "", name: "", phone: "", subject: "", body: "" };

export function EmailTool() {
  const [s, setS, left, clear] = useToolState<State>("email", START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof State>(k: K, v: State[K]) => setS({ ...s, [k]: v });
  const signed = [s.name, s.phone].map((x) => x.trim()).filter(Boolean).join("\n");
  const full = s.body ? `${s.body.trimEnd()}${signed ? `\n${signed}` : ""}` : "";

  async function write() {
    setBusy(true); setError(null);
    try {
      const r = await runTool<{ subject: string; body: string }>("email", { purpose: s.purpose, organisation: s.organisation, role: s.role, notes: s.notes });
      setS({ ...s, subject: r.subject, body: r.body });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <ToolPage tool="/tools/email" minutesLeft={left} onClear={clear}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-5">
          <Step n={1} title="What's the email for?">
            <div className="flex flex-wrap gap-2">
              {PURPOSES.map((p) => <button key={p.v} type="button" className="chip" aria-pressed={s.purpose === p.v} onClick={() => set("purpose", p.v)}>{p.label}</button>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Organisation"><input className="input" value={s.organisation} onChange={(e) => set("organisation", e.target.value)} placeholder="e.g. Transnet" /></Field>
              <Field label="Opportunity"><input className="input" value={s.role} onChange={(e) => set("role", e.target.value)} placeholder="e.g. Engineering learnership, ref TNPA123" /></Field>
            </div>
            <Field label="Anything to mention (optional)" hint="e.g. what you attached, when you applied, what you'd like to ask.">
              <textarea className="input min-h-[90px]" value={s.notes} onChange={(e) => set("notes", e.target.value)} />
            </Field>
          </Step>
          <Step n={2} title="Sign it">
            <PrivateBox>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Full name"><input className="input" value={s.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></Field>
                <Field label="Phone (optional)"><input className="input" value={s.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" inputMode="tel" /></Field>
              </div>
            </PrivateBox>
          </Step>
          <button type="button" className="btn-primary h-12 w-full text-[16px]" disabled={busy || !s.organisation.trim()} onClick={write}>
            {busy ? <Busy text="Writing your email" /> : <><Icon name="sparkles" className="h-4 w-4" />{s.body ? "Write it again" : "Write my email"}</>}
          </button>
          <Problem error={error} />
        </div>

        <div className="lg:sticky lg:top-24">
          {s.body ? (
            <div className="overflow-hidden rounded-[28px] bg-white shadow-lift">
              <div className="flex items-center gap-2 border-b border-hairline bg-canvas px-5 py-3 text-[13px] font-semibold text-ink-soft">
                <Icon name="mail" className="h-4 w-4" />New email
              </div>
              <div className="space-y-3 p-5">
                <label className="flex items-baseline gap-2 border-b border-hairline pb-2 text-[15px]">
                  <span className="text-ink-faint">Subject</span>
                  <input className="min-w-0 flex-1 bg-transparent font-bold text-ink outline-none" value={s.subject} onChange={(e) => set("subject", e.target.value)} />
                </label>
                <Grow aria-label="Email body" value={s.body} onChange={(v) => set("body", v)} className="text-[15px] leading-[1.6] text-ink" />
                {signed && <p className="whitespace-pre-line text-[15px] text-ink">{signed}</p>}
              </div>
              <div className="flex flex-wrap gap-2 border-t border-hairline p-4">
                <a className="btn-primary flex-1" href={`mailto:?subject=${encodeURIComponent(s.subject)}&body=${encodeURIComponent(full)}`}>
                  <Icon name="mail" className="h-4 w-4" />Open in my email app
                </a>
                <CopyButton text={s.subject} label="Copy subject" />
                <CopyButton text={full} label="Copy email" />
              </div>
            </div>
          ) : (
            <div className="grid min-h-[360px] place-items-center rounded-[28px] border-[1.5px] border-dashed border-hairline p-8 text-center">
              <div>
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-flare-soft text-flare-ink"><Icon name="mail" className="h-7 w-7" /></span>
                <p className="mt-4 text-[18px] font-bold text-ink">Your email shows up here</p>
                <p className="mt-1 max-w-xs text-[14px] text-ink-soft">Edit it, then open it in your email app or copy it.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </ToolPage>
  );
}
