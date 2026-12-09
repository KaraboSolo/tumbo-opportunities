import { useState } from "react";
import { Icon } from "../../components/Icon";
import type { LetterDoc } from "../../lib/docExport";
import { useToolState } from "../../lib/toolsStore";
import { Busy, CopyButton, DownloadButtons, Field, Grow, PrivateBox, Problem, runTool, Step, todayZA, ToolPage } from "./shared";

interface Notes {
  kind: "motivation" | "cover";
  name: string; email: string; phone: string; address: string;
  applying_for: string; organisation: string; recipient: string;
  about: string; why: string; goals: string; tone: "warm" | "confident" | "humble";
}
const START: Notes = {
  kind: "motivation", name: "", email: "", phone: "", address: "",
  applying_for: "", organisation: "", recipient: "", about: "", why: "", goals: "", tone: "warm",
};
interface Draft { subject: string; greeting: string; body: string; closing: string }

const KINDS = [
  { v: "motivation" as const, label: "Motivation letter", hint: "Bursary, scholarship, university or residence" },
  { v: "cover" as const, label: "Cover letter", hint: "Job, learnership or internship" },
];
const TONES = [
  { v: "warm" as const, label: "Warm and professional" },
  { v: "confident" as const, label: "Confident" },
  { v: "humble" as const, label: "Humble and sincere" },
];

export function LetterTool() {
  const [n, setN, left, clearN] = useToolState<Notes>("letter-notes", START);
  const [draft, setDraft, , clearDraft] = useToolState<Draft | null>("letter-draft", null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Notes>(k: K, v: Notes[K]) => setN({ ...n, [k]: v });

  const sender = [n.name, n.address, n.phone, n.email].map((s) => s.trim()).filter(Boolean).join("\n");
  const recipient = n.recipient.trim() || n.organisation.trim();
  const doc = (d: Draft): LetterDoc => ({ ...d, sender, recipient, date: todayZA(), name: n.name });
  const plain = draft ? [sender, todayZA(), recipient, draft.greeting, draft.subject, draft.body, draft.closing, n.name].filter((s) => s.trim()).join("\n\n") : "";
  const ready = n.applying_for.trim() && (n.about.trim() || n.why.trim());

  async function write() {
    setBusy(true); setError(null);
    try {
      const r = await runTool<Draft>("letter", { kind: n.kind, applying_for: n.applying_for, organisation: n.organisation, about: n.about, why: n.why, goals: n.goals, tone: n.tone });
      setDraft(r);
      setTimeout(() => document.getElementById("letter-result")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function download(f: "pdf" | "docx") {
    if (!draft) return;
    setExporting(f); setError(null);
    try {
      const { exportLetter } = await import("../../lib/docExport");
      await exportLetter(doc(draft), f);
    } catch {
      setError("We couldn't make the file. Try again, or try the other format.");
    }
    setExporting(null);
  }

  return (
    <ToolPage tool="/tools/letter" minutesLeft={left} onClear={() => { clearN(); clearDraft(); }}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-5">
          <Step n={1} title="What kind of letter?">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
              {KINDS.map((k) => (
                <button key={k.v} type="button" role="radio" aria-checked={n.kind === k.v} onClick={() => set("kind", k.v)}
                  className={`rounded-2xl border-[1.5px] p-4 text-left transition ${n.kind === k.v ? "border-ink bg-ink text-white" : "border-hairline hover:border-ink"}`}>
                  <span className="block text-[16px] font-bold">{k.label}</span>
                  <span className={`block text-[13px] ${n.kind === k.v ? "text-white/70" : "text-ink-faint"}`}>{k.hint}</span>
                </button>
              ))}
            </div>
          </Step>

          <Step n={2} title="What you're applying for">
            <Field label="The opportunity">
              <input className="input" value={n.applying_for} onChange={(e) => set("applying_for", e.target.value)} maxLength={250}
                placeholder={n.kind === "motivation" ? "e.g. Sasol bursary 2027 for BSc Chemical Engineering" : "e.g. Business Administration learnership"} />
            </Field>
            <Field label="Organisation">
              <input className="input" value={n.organisation} onChange={(e) => set("organisation", e.target.value)} placeholder="e.g. Sasol, or University of Pretoria" />
            </Field>
            <Field label="Who it's addressed to (optional)" hint="Name and address from the advert. Kept on your device.">
              <textarea className="input min-h-[70px]" value={n.recipient} onChange={(e) => set("recipient", e.target.value)} placeholder={"e.g. The Bursary Committee\nSasol\nPrivate Bag X..."} />
            </Field>
          </Step>

          <Step n={3} title="About you">
            <Field label="Who you are" hint="School or studies, marks, subjects, work, responsibilities at home, what you're good at.">
              <textarea className="input min-h-[110px]" value={n.about} onChange={(e) => set("about", e.target.value)} />
            </Field>
            <Field label="Why this opportunity" hint="Why this field, why this organisation, what got you interested.">
              <textarea className="input min-h-[90px]" value={n.why} onChange={(e) => set("why", e.target.value)} />
            </Field>
            <Field label="Your goals (optional)">
              <textarea className="input min-h-[70px]" value={n.goals} onChange={(e) => set("goals", e.target.value)} placeholder="e.g. Become a process engineer and start a recycling business in my community" />
            </Field>
            <div>
              <span className="label">Tone</span>
              <div className="flex flex-wrap gap-2">
                {TONES.map((t) => (
                  <button key={t.v} type="button" className="chip" aria-pressed={n.tone === t.v} onClick={() => set("tone", t.v)}>{t.label}</button>
                ))}
              </div>
            </div>
          </Step>

          <Step n={4} title="Your details for the letter">
            <PrivateBox>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Full name"><input className="input" value={n.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></Field>
                <Field label="Phone"><input className="input" value={n.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" inputMode="tel" /></Field>
                <Field label="Email"><input className="input" value={n.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" inputMode="email" /></Field>
                <Field label="Address or area"><input className="input" value={n.address} onChange={(e) => set("address", e.target.value)} placeholder="e.g. Soshanguve, Pretoria" /></Field>
              </div>
            </PrivateBox>
          </Step>

          <div className="space-y-3">
            <button type="button" className="btn-primary h-12 w-full text-[16px]" disabled={busy || !ready} onClick={write}>
              {busy ? <Busy text="Writing your letter" /> : <><Icon name="sparkles" className="h-4 w-4" />{draft ? "Write it again" : "Write my letter"}</>}
            </button>
            {!ready && <p className="text-center text-[13px] text-ink-faint">Add the opportunity and a little about you first.</p>}
            {draft && <p className="text-center text-[13px] text-ink-faint">Writing again replaces the letter, including your edits.</p>}
            <Problem error={error} />
          </div>
        </div>

        <div id="letter-result" className="scroll-mt-24 lg:sticky lg:top-24">
          {draft ? (
            <div className="space-y-4">
              <article aria-label="Your letter, editable" className="rounded-[6px] bg-white px-6 py-8 text-[14px] leading-[1.55] text-[#1b1b20] shadow-lift sm:px-10 sm:py-10"
                style={{ fontFamily: "Helvetica, Arial, sans-serif" }}>
                <div className="ml-auto max-w-[65%] whitespace-pre-line text-right">
                  {sender ? <><b>{n.name}</b>{sender.slice(n.name.length)}</> : <span className="text-ink-faint">Your details from step 4</span>}
                  <p className="mt-2">{todayZA()}</p>
                </div>
                <p className="mt-5 max-w-[70%] whitespace-pre-line">{recipient}</p>
                <Grow aria-label="Greeting" value={draft.greeting} onChange={(v) => setDraft({ ...draft, greeting: v })} className="mt-5" />
                <Grow aria-label="Subject" value={draft.subject} onChange={(v) => setDraft({ ...draft, subject: v })} className="mt-2 font-bold" />
                <Grow aria-label="Letter body" value={draft.body} onChange={(v) => setDraft({ ...draft, body: v })} className="mt-2" />
                <Grow aria-label="Sign-off" value={draft.closing} onChange={(v) => setDraft({ ...draft, closing: v })} className="mt-4" />
                <p className="mt-6 font-bold">{n.name}</p>
              </article>
              {/\[[^\]]+\]/.test(draft.body + draft.subject) && (
                <p className="rounded-2xl bg-sun-soft px-4 py-3 text-[14px] font-semibold text-ink">Fill in the [blanks] in the letter before you send it. Tap the text to edit.</p>
              )}
              <DownloadButtons onDownload={download} busy={exporting} />
              <div className="flex justify-center"><CopyButton text={plain} label="Copy the text" /></div>
            </div>
          ) : (
            <div className="grid min-h-[420px] place-items-center rounded-[28px] border-[1.5px] border-dashed border-hairline p-8 text-center">
              <div>
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-sun"><Icon name="pen" className="h-7 w-7" /></span>
                <p className="mt-4 text-[18px] font-bold text-ink">Your letter shows up here</p>
                <p className="mt-1 max-w-xs text-[14px] text-ink-soft">Then tap any part to change it, and download it as a PDF or Word file.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </ToolPage>
  );
}
