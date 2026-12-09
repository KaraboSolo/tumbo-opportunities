import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { Icon, type IconName } from "../../components/Icon";
import { useSetting } from "../../lib/settings";
import { callFunction } from "../../lib/supabase";
import { minutesLabel } from "../../lib/toolsStore";

export const TOOLS: { to: string; title: string; text: string; icon: IconName; bg: string; chip: string; formats: string }[] = [
  { to: "/tools/cv", title: "CV builder", text: "Type what you've done, in your own words. We turn it into a clean, professional CV.", icon: "document", bg: "bg-go", chip: "bg-ink text-white", formats: "PDF and Word" },
  { to: "/tools/letter", title: "Motivation and cover letters", text: "For bursaries, university, learnerships and jobs. Honest, specific and in your voice.", icon: "pen", bg: "bg-sun", chip: "bg-ink text-white", formats: "PDF and Word" },
  { to: "/tools/interview", title: "Interview prep", text: "Get the questions they're likely to ask, practise your answers, and get kind, specific feedback.", icon: "chat", bg: "bg-lilac", chip: "bg-brand text-white", formats: "Practice" },
  { to: "/tools/email", title: "Application emails", text: "Sending your CV, following up, saying thank you after an interview. Polite, short and done.", icon: "mail", bg: "bg-flare-soft", chip: "bg-flare-ink text-white", formats: "Copy or open in email" },
];

export async function runTool<T>(op: string, body: Record<string, unknown>): Promise<T> {
  return callFunction<T>("free-tools", { op, ...body });
}

export const todayZA = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

export function ToolPage({ tool, minutesLeft, onClear, children }: {
  tool: string; minutesLeft: number | null; onClear: () => void; children: ReactNode;
}) {
  const t = TOOLS.find((x) => x.to === tool)!;
  const enabled = useSetting("free_tools_enabled");
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
      <Link to="/tools" className="btn-ghost -ml-3"><Icon name="chevronLeft" className="h-4 w-4" />All free tools</Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${t.bg} text-ink`}><Icon name={t.icon} className="h-7 w-7" /></span>
          <div>
            <h1 className="display text-[36px] text-ink sm:text-[48px]">{t.title}</h1>
            <p className="text-[15px] text-ink-soft">Free, no sign-up. {t.formats === "Practice" ? "" : `Download as ${t.formats}.`}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[13px] text-ink-faint">
          <Icon name="shield" className="h-4 w-4" />
          <span>{minutesLabel(minutesLeft)}</span>
          {confirming ? (
            <span className="flex items-center gap-1">
              <button type="button" className="font-bold text-flare-ink underline" onClick={() => { onClear(); setConfirming(false); }}>Yes, clear it</button>
              <button type="button" className="font-semibold underline" onClick={() => setConfirming(false)}>Keep</button>
            </span>
          ) : (
            <button type="button" className="font-semibold text-brand underline" onClick={() => setConfirming(true)}>Start over</button>
          )}
        </div>
      </header>
      {enabled === false ? (
        <div className="mt-8 rounded-3xl bg-sun-soft p-6 text-[16px] text-ink">
          The free tools are resting for now. Check back soon, or <Link to="/signup" className="font-bold underline">join free</Link> to use the letter writer and interview practice in your account.
        </div>
      ) : (
        <div className="mt-8">{children}</div>
      )}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-ink-faint">{hint}</span>}
    </label>
  );
}

/** The fields that stay in the browser and never go to the AI. */
export function PrivateBox({ children }: { children: ReactNode }) {
  return (
    <fieldset className="rounded-3xl border-[1.5px] border-dashed border-go bg-go-soft/40 p-4 sm:p-5">
      <legend className="flex items-center gap-1.5 px-2 text-[14px] font-bold text-go-ink">
        <Icon name="shield" className="h-4 w-4" />Stays on your device, never sent to the AI
      </legend>
      {children}
    </fieldset>
  );
}

export function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2 className="flex items-center gap-3 text-[18px] font-extrabold text-ink">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-ink text-[15px] text-white">{n}</span>{title}
      </h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

export function Busy({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />{text}
    </span>
  );
}

export function Problem({ error }: { error: string | null }) {
  if (!error) return null;
  return <p role="alert" className="rounded-2xl bg-flare-soft px-4 py-3 text-[15px] font-semibold text-flare-ink">{error}</p>;
}

export function DownloadButtons({ onDownload, busy }: { onDownload: (f: "pdf" | "docx") => void; busy: "pdf" | "docx" | null }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary flex-1" disabled={!!busy} onClick={() => onDownload("pdf")}>
        <Icon name="download" className="h-4 w-4" />{busy === "pdf" ? "Making PDF" : "Download PDF"}
      </button>
      <button type="button" className="btn-ink flex-1" disabled={!!busy} onClick={() => onDownload("docx")}>
        <Icon name="download" className="h-4 w-4" />{busy === "docx" ? "Making Word file" : "Download Word"}
      </button>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn-secondary py-2" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* clipboard blocked */ }
    }}>
      <Icon name={done ? "check" : "copy"} className="h-4 w-4" />{done ? "Copied" : label}
    </button>
  );
}

/** A textarea that grows with its text. */
export function Grow({ value, onChange, className = "", ...rest }: {
  value: string; onChange: (v: string) => void; className?: string; placeholder?: string; "aria-label"?: string; rows?: number;
}) {
  return (
    <textarea {...rest} value={value} onChange={(e) => onChange(e.target.value)} rows={rest.rows ?? 1}
      ref={(el) => { if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } }}
      className={`block w-full resize-none overflow-hidden rounded-md bg-transparent px-1 -mx-1 outline-none transition hover:bg-canvas focus:bg-sun-soft/60 ${className}`} />
  );
}
