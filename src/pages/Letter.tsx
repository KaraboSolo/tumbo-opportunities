import { useCallback, useEffect, useMemo, useRef, useState, type RefObject, type TextareaHTMLAttributes } from "react";
import { Link, useParams } from "react-router-dom";
import { callFunction, supabase } from "../lib/supabase";
import { type Letter as LetterRow, letterText, today } from "../lib/letter";
import { Icon } from "../components/Icon";
import { MehloFace } from "../components/Mehlo";
import { TypeBadge } from "../components/OppBadges";
import { Alert, Spinner } from "../components/ui";

interface Opp {
  id: number;
  type: string;
  title: string;
  organisation: string | null;
  closing_date: string | null;
  apply_url: string | null;
  apply_email: string | null;
  asks_for_letter: boolean;
}

interface GetResponse {
  opportunity: Opp;
  letter: LetterRow | null;
  kind: "motivation" | "cover";
  features: { writer: boolean; checker: boolean };
}

type Editable = "sender" | "recipient" | "subject" | "greeting" | "body" | "closing";
const FIELDS: Editable[] = ["sender", "recipient", "subject", "greeting", "body", "closing"];

const loadPdf = () => import("../lib/letterPdf");
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const BLANK = /\[[^\]\n]{2,80}\]/g;
const REWRITES = ["Make it shorter", "Sound more formal", "Sound warmer", "Lead with my studies", "Lead with my work experience"];

async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d).slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A textarea that grows with its text, styled to sit on the letter like typed words. */
function Grow({ value, className = "", taRef, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  value: string; taRef?: RefObject<HTMLTextAreaElement>;
}) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = taRef ?? own;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, ref]);
  return (
    <textarea ref={ref} value={value} rows={1} spellCheck
      className={`block w-full resize-none overflow-hidden rounded-md bg-transparent px-1 -mx-1 leading-[1.55] cursor-text outline-none transition hover:bg-canvas focus:bg-sun-soft/60 ${className}`}
      {...rest} />
  );
}

export function Letter() {
  const { kind: refKind, id } = useParams();
  const target = useMemo(() => (refKind === "match" ? { match_id: Number(id) } : { opportunity_id: Number(id) }), [refKind, id]);
  const [data, setData] = useState<GetResponse | null>(null);
  const [letter, setLetter] = useState<LetterRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "write" | "check" | "pdf">(null);
  const [saved, setSaved] = useState<"saved" | "saving" | "unsaved">("saved");
  const [notes, setNotes] = useState("");
  const [hash, setHash] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [custom, setCustom] = useState("");
  const [warnBlanks, setWarnBlanks] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number>();

  useEffect(() => {
    callFunction<GetResponse>("letter-writer", { op: "get", ...target })
      .then((r) => {
        setData(r);
        setLetter(r.letter);
        setNotes(r.letter?.notes ?? "");
      })
      .catch((e: Error) => setError(e.message));
  }, [target]);

  // Is the last fact check about these exact words?
  useEffect(() => {
    if (letter) sha([letter.subject, letter.body].join("\n\n")).then(setHash);
  }, [letter?.subject, letter?.body]); // eslint-disable-line react-hooks/exhaustive-deps

  // The words as last saved, so edits can be undone and we know when there's something to save.
  const savedCopy = useRef<LetterRow | null>(null);
  const backupKey = (id: number) => `tumbo-letter-draft-${id}`;
  const [restore, setRestore] = useState<LetterRow | null>(null);

  useEffect(() => {
    if (!data?.letter) return;
    savedCopy.current = data.letter;
    // Unsaved edits from an earlier visit (closed tab, dead battery) are kept on this device.
    try {
      const raw = localStorage.getItem(backupKey(data.letter.id));
      const b = raw ? (JSON.parse(raw) as LetterRow) : null;
      if (b && FIELDS.some((f) => b[f] !== data.letter![f])) setRestore(b);
    } catch { /* storage blocked */ }
  }, [data]);

  const persist = useCallback(async (l: LetterRow) => {
    setSaved("saving");
    const { error: e } = await supabase.from("letters").update({
      sender: l.sender, recipient: l.recipient, subject: l.subject, greeting: l.greeting, body: l.body, closing: l.closing,
      updated_at: new Date().toISOString(),
    }).eq("id", l.id);
    if (e) {
      setSaved("unsaved");
      setError("We couldn't save your draft. Check your connection and tap Save again. Your edits are still here.");
      return false;
    }
    savedCopy.current = l;
    try { localStorage.removeItem(backupKey(l.id)); } catch { /* storage blocked */ }
    setSaved("saved");
    setError(null);
    return true;
  }, []);

  const edit = (field: Editable, value: string) => {
    if (!letter) return;
    const next = { ...letter, [field]: value };
    setLetter(next);
    const dirty = !!savedCopy.current && FIELDS.some((f) => next[f] !== savedCopy.current![f]);
    setSaved(dirty ? "unsaved" : "saved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        if (dirty) localStorage.setItem(backupKey(next.id), JSON.stringify(next));
        else localStorage.removeItem(backupKey(next.id));
      } catch { /* storage blocked */ }
    }, 400);
  };

  const save = useCallback(() => { if (letter && saved === "unsaved") persist(letter); }, [letter, saved, persist]);

  function undoEdits() {
    if (!savedCopy.current) return;
    setLetter({ ...savedCopy.current, fact_check: letter?.fact_check ?? savedCopy.current.fact_check });
    setSaved("saved");
    try { localStorage.removeItem(backupKey(savedCopy.current.id)); } catch { /* storage blocked */ }
  }

  // Ctrl+S or Cmd+S saves; leaving with unsaved edits asks first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
    };
    const onLeave = (e: BeforeUnloadEvent) => { if (saved === "unsaved") { e.preventDefault(); e.returnValue = ""; } };
    addEventListener("keydown", onKey);
    addEventListener("beforeunload", onLeave);
    return () => { removeEventListener("keydown", onKey); removeEventListener("beforeunload", onLeave); };
  }, [save, saved]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function write(instruction?: string) {
    setBusy("write");
    setError(null);
    try {
      const r = await callFunction<{ letter: LetterRow }>("letter-writer", { op: "write", ...target, notes, instruction });
      setLetter(r.letter);
      savedCopy.current = r.letter;
      setSaved("saved");
      setRestore(null);
      try { localStorage.removeItem(backupKey(r.letter.id)); } catch { /* storage blocked */ }
      setCustom("");
      setBusy(null);
      if (data?.features.checker) await check(r.letter);
      return;
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  async function check(fresh?: LetterRow) {
    const l = fresh ?? letter;
    if (!l) return;
    setBusy("check");
    setError(null);
    try {
      window.clearTimeout(timer.current);
      if (!fresh && saved === "unsaved" && !(await persist(l))) { setBusy(null); return; }
      const r = await callFunction<{ letter: LetterRow }>("letter-writer", { op: "check", letter_id: l.id });
      setLetter((cur) => (cur ? { ...cur, fact_check: r.letter.fact_check } : r.letter));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  async function pdf(anyway = false) {
    if (!letter) return;
    if (!anyway && BLANK.test(letter.body + letter.subject + letter.sender)) {
      BLANK.lastIndex = 0;
      setWarnBlanks(true);
      return;
    }
    BLANK.lastIndex = 0;
    setWarnBlanks(false);
    setBusy("pdf");
    try {
      const { letterPdf, download } = await loadPdf();
      const name = (letter.sender.split("\n")[0] || "letter").trim().replace(/\s+/g, "-");
      download(await letterPdf(letter), `${name}-${letter.kind === "cover" ? "cover" : "motivation"}-letter.pdf`);
    } catch {
      setError("We couldn't make the PDF. Try again, or copy the text instead.");
    }
    setBusy(null);
  }

  async function copy() {
    if (!letter) return;
    await navigator.clipboard.writeText(letterText(letter));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  // Put the cursor on a quote or blank in the body so they can fix it.
  function jumpTo(text: string) {
    const el = bodyRef.current;
    if (!el || !letter) return;
    const at = letter.body.indexOf(text);
    if (at < 0) return;
    el.focus();
    el.setSelectionRange(at, at + text.length);
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-xl">
        <Alert>{error}</Alert>
        <Link to="/slip" className="btn-secondary mt-4">Back to My Slip</Link>
      </div>
    );
  }
  if (!data) return <Spinner label="Opening your letter" />;

  const { opportunity: o, kind, features } = data;
  const label = kind === "cover" ? "cover letter" : "motivation letter";
  const blanks = letter ? [...letter.body.matchAll(BLANK), ...letter.subject.matchAll(BLANK)].map((m) => m[0]) : [];
  const fc = letter?.fact_check ?? null;
  const fcFresh = !!fc && fc.body_hash === hash;
  const words = letter ? wordCount(letter.body) : 0;

  return (
    <div className="pb-28 lg:pb-0">
      <Link to="/slip" className="btn-ghost -ml-3 mb-2"
        onClick={(e) => { if (saved === "unsaved" && !window.confirm("You have edits that aren't saved. Leave without saving?")) e.preventDefault(); }}>
        <Icon name="chevronLeft" className="h-4 w-4" />My Slip
      </Link>
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={o.type} />
          {o.asks_for_letter && <span className="rounded-full bg-sun px-2.5 py-1 text-[13px] font-bold text-ink">The listing asks for a {label}</span>}
        </div>
        <h1 className="display mt-3 text-[34px] text-ink sm:text-[44px]">Your {label}</h1>
        <p className="mt-1 text-[16px] text-ink-soft">{o.title}{o.organisation ? `, ${o.organisation}` : ""}</p>
      </header>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {warnBlanks && letter && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-sun-soft px-5 py-4" role="alert">
          <p className="text-[15px] font-semibold text-ink">Your letter still has [blanks] in it. Fill them in first, or download it as it is.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary py-2" onClick={() => setWarnBlanks(false)}>Fill them in</button>
            <button type="button" className="btn-ink py-2" onClick={() => pdf(true)}>Download anyway</button>
          </div>
        </div>
      )}

      {restore && letter && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-lilac px-5 py-4" role="alert">
          <p className="text-[15px] font-semibold text-ink">You have edits from last time that weren't saved.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary py-2" onClick={() => { setRestore(null); try { localStorage.removeItem(backupKey(restore.id)); } catch { /* storage blocked */ } }}>Discard them</button>
            <button type="button" className="btn-ink py-2" onClick={() => { setLetter({ ...restore, fact_check: letter.fact_check }); setSaved("unsaved"); setRestore(null); }}>Bring them back</button>
          </div>
        </div>
      )}

      {!letter && busy !== "write" && (
        <BeforeWriting kind={kind} notes={notes} setNotes={setNotes} enabled={features.writer} onWrite={() => write()} />
      )}

      {busy === "write" && <Writing again={!!letter} />}

      {letter && busy !== "write" && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          {/* The page, with a bar that says it's editable and saves it */}
          <div>
          <div className="sticky top-16 z-20 -mx-1 mb-3 flex items-center gap-3 rounded-2xl bg-white/95 px-4 py-2.5 shadow-card backdrop-blur">
            <Icon name="pen" className="h-4 w-4 shrink-0 text-brand" />
            <p className="min-w-0 flex-1 text-[14px] leading-snug text-ink-soft" aria-live="polite">
              {saved === "unsaved" ? <><b className="text-ink">Unsaved edits.</b> Save when you're done.</>
                : saved === "saving" ? "Saving your draft"
                : <><span className="hidden sm:inline">Tap any part of the letter to change it. </span>All changes saved.</>}
            </p>
            {saved === "unsaved" && (
              <button type="button" onClick={undoEdits} className="btn-ghost hidden h-9 px-3 text-[14px] text-ink-soft sm:inline-flex">Undo changes</button>
            )}
            <button type="button" onClick={save} disabled={saved !== "unsaved"}
              className={`btn hidden h-9 px-4 text-[14px] lg:inline-flex ${saved === "unsaved" ? "bg-ink text-white hover:bg-[#2c2970]" : "bg-go-soft text-go-ink disabled:opacity-100"}`}>
              {saved === "unsaved" ? "Save draft" : saved === "saving" ? "Saving" : <><Icon name="check" className="h-4 w-4" />Saved</>}
            </button>
          </div>
          <article aria-label={`Your ${label}, editable`}
            className="relative rounded-[6px] bg-white px-6 py-8 text-[15px] text-[#1b1b20] shadow-lift sm:px-14 sm:py-14"
            style={{ fontFamily: "Helvetica, Arial, sans-serif" }}>
            <div className="ml-auto max-w-[60%] text-right">
              <Grow aria-label="Your name and contact details" value={letter.sender} onChange={(e) => edit("sender", e.target.value)}
                className="text-right [&::first-line]:font-bold" />
              <p className="mt-3 px-1">{today()}</p>
            </div>
            <div className="mt-6 max-w-[70%]">
              <Grow aria-label="Who it's addressed to" value={letter.recipient} onChange={(e) => edit("recipient", e.target.value)} />
            </div>
            <div className="mt-6">
              <Grow aria-label="Greeting" value={letter.greeting} onChange={(e) => edit("greeting", e.target.value)} />
            </div>
            <div className="mt-2.5">
              <Grow aria-label="Subject line" value={letter.subject} onChange={(e) => edit("subject", e.target.value)} className="font-bold" />
            </div>
            <div className="mt-2.5">
              <Grow taRef={bodyRef} aria-label="Letter body" value={letter.body} onChange={(e) => edit("body", e.target.value)} />
            </div>
            <div className="mt-4">
              <Grow aria-label="Sign-off" value={letter.closing} onChange={(e) => edit("closing", e.target.value)} />
            </div>
            <p className="absolute bottom-3 right-5 text-[12px] text-ink-faint" style={{ fontFamily: "Figtree, sans-serif" }}>
              {words} words
            </p>
          </article>
          </div>

          {/* Tools */}
          <aside className="space-y-4 lg:sticky lg:top-24">
            <div className="hidden gap-2 lg:flex">
              <button type="button" className="btn-primary flex-1" onClick={() => pdf()} disabled={busy === "pdf"}>
                <Icon name="download" className="h-4 w-4" />{busy === "pdf" ? "Making PDF" : "Download PDF"}
              </button>
              <button type="button" className="btn-secondary" onClick={copy}>
                <Icon name={copied ? "check" : "copy"} className="h-4 w-4" />{copied ? "Copied" : "Copy"}
              </button>
            </div>

            {blanks.length > 0 && (
              <section className="rounded-3xl bg-sun-soft p-5">
                <h2 className="text-[16px] font-bold text-ink">{blanks.length === 1 ? "One blank to fill in" : `${blanks.length} blanks to fill in`}</h2>
                <p className="mt-1 text-sm text-ink-soft">We didn't have these facts, so we left a gap instead of guessing.</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {blanks.map((b, i) => (
                    <li key={`${b}${i}`}>
                      <button type="button" onClick={() => jumpTo(b)} className="rounded-full bg-white px-3 py-1.5 text-left text-[13px] font-semibold text-ink shadow-sm hover:bg-white/70">
                        {b.slice(1, -1)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {features.checker && (
              <FactCheck fc={fc} fresh={fcFresh} busy={busy === "check"} onCheck={() => check()} onJump={jumpTo} />
            )}

            {features.writer && (
              <section className="card">
                <h2 className="text-[16px] font-bold text-ink">Rewrite it</h2>
                <p className="mt-1 text-sm text-ink-soft">This replaces the whole letter, including your saved and unsaved edits.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {REWRITES.filter((r) => kind === "cover" || r !== "Lead with my work experience").map((r) => (
                    <button key={r} type="button" disabled={!!busy} onClick={() => write(r)}
                      className="rounded-full bg-lilac px-3 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-brand hover:text-white disabled:opacity-50">
                      {r}
                    </button>
                  ))}
                </div>
                <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) write(custom.trim()); }}>
                  <input className="input py-2 text-[15px]" placeholder="Or say how, e.g. mention my tutoring" value={custom}
                    onChange={(e) => setCustom(e.target.value)} maxLength={300} aria-label="How should we rewrite it?" />
                  <button type="submit" className="btn-ink px-4" disabled={!custom.trim() || !!busy} aria-label="Rewrite">
                    <Icon name="refresh" className="h-4 w-4" />
                  </button>
                </form>
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-brand">What we told the writer about you</summary>
                  <textarea className="input mt-2 min-h-[96px] text-[15px]" value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 1500))}
                    placeholder="Anything to mention: a project, a mark, why this field." />
                  <p className="mt-1 text-ink-faint">Used next time you rewrite.</p>
                </details>
              </section>
            )}

            <p className="px-1 text-[13px] text-ink-faint">
              Read it out loud before you send it. If a sentence doesn't sound like you, change it, then tap Save draft. Your draft stays in My Slip.
            </p>
          </aside>
        </div>
      )}

      {/* Phone: the two things people do most, always in reach. */}
      {letter && busy !== "write" && (
        <div className="fixed inset-x-0 bottom-[68px] z-30 border-t border-hairline bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl gap-2">
            {saved !== "saved" ? (
              <button type="button" className="btn-ink flex-1" onClick={save} disabled={saved === "saving"}>
                {saved === "saving" ? "Saving" : "Save draft"}
              </button>
            ) : (
              <button type="button" className="btn-primary flex-1" onClick={() => pdf()} disabled={busy === "pdf"}>
                <Icon name="download" className="h-4 w-4" />{busy === "pdf" ? "Making PDF" : "Download PDF"}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={copy}>
              <Icon name={copied ? "check" : "copy"} className="h-4 w-4" />{copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BeforeWriting({ kind, notes, setNotes, enabled, onWrite }: {
  kind: "motivation" | "cover"; notes: string; setNotes: (s: string) => void; enabled: boolean; onWrite: () => void;
}) {
  const label = kind === "cover" ? "cover letter" : "motivation letter";
  if (!enabled) {
    return (
      <div className="card max-w-2xl">
        <p className="text-[17px] text-ink">The letter writer is switched off for now.</p>
        <p className="mt-1 text-ink-soft">Your saved letters still open here. Check back later to write a new one.</p>
      </div>
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form className="card sm:p-8" onSubmit={(e) => { e.preventDefault(); onWrite(); }}>
        <h2 className="text-[20px] font-bold text-ink">Anything I should mention?</h2>
        <p className="mt-1 text-ink-soft">
          I'll use your profile and the listing. A real detail or two from you makes the letter sound like you. Leave it empty if you like.
        </p>
        <textarea className="input mt-4 min-h-[140px]" value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 1500))}
          placeholder={kind === "cover"
            ? "For example: I ran the stockroom at my uncle's shop for two years. I can start in January."
            : "For example: I got 78% for Maths. I tutor Grade 10s at my school on Saturdays. I want to build bridges in rural areas."} />
        <button type="submit" className="btn-primary mt-4 w-full sm:w-auto">
          <Icon name="pen" className="h-4 w-4" />Write my {label}
        </button>
      </form>
      <aside className="rounded-3xl bg-lilac p-6 text-[15px] text-ink">
        <h3 className="font-bold">How this works</h3>
        <ul className="mt-3 space-y-3 text-ink-soft">
          <li className="flex gap-2.5"><Icon name="pen" className="mt-0.5 h-4 w-4 shrink-0 text-brand" />I write a first draft in plain South African English, about one page.</li>
          <li className="flex gap-2.5"><Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-brand" />I only use facts you've given. Where I'm missing one, I leave a [blank] for you.</li>
          <li className="flex gap-2.5"><Icon name="document" className="mt-0.5 h-4 w-4 shrink-0 text-brand" />You edit it right on the page, then download a PDF or copy it.</li>
        </ul>
      </aside>
    </div>
  );
}

function Writing({ again }: { again: boolean }) {
  const lines = ["Reading the listing", "Going through your profile", "Choosing what to lead with", "Writing it in your voice"];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setN((x) => Math.min(x + 1, lines.length - 1)), 2600);
    return () => window.clearInterval(t);
  }, [lines.length]);
  return (
    <div className="card flex flex-col items-center py-12 text-center" role="status" aria-live="polite">
      <MehloFace mood="thinking" className="h-28 w-28" />
      <p className="mt-5 text-[19px] font-bold text-ink">{again ? "Rewriting your letter" : "Writing your letter"}</p>
      <p className="mt-1 text-ink-soft">{lines[n]}...</p>
      <p className="mt-4 text-sm text-ink-faint">This takes about half a minute.</p>
    </div>
  );
}

function FactCheck({ fc, fresh, busy, onCheck, onJump }: {
  fc: LetterRow["fact_check"]; fresh: boolean; busy: boolean; onCheck: () => void; onJump: (q: string) => void;
}) {
  const issues = fc?.issues ?? [];
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-bold text-ink"><Icon name="shield" className="h-4 w-4 text-brand" />Fact check</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {busy ? "Checking every claim against your profile..."
              : !fc ? "See if anything in the letter isn't backed up by your profile."
              : !fresh ? "You've edited since the last check."
              : issues.length === 0 ? "Everything in the letter matches your profile."
              : `${issues.length === 1 ? "One thing" : `${issues.length} things`} to check before you send it.`}
          </p>
        </div>
        {(!fc || !fresh) && (
          <button type="button" className="btn-ink shrink-0 px-4 py-2 text-sm" onClick={onCheck} disabled={busy}>
            {busy ? "Checking" : fc ? "Check again" : "Check"}
          </button>
        )}
      </div>
      {fc && issues.length > 0 && (
        <ul className={`mt-4 space-y-3 ${fresh ? "" : "opacity-60"}`}>
          {issues.map((i, n) => (
            <li key={n} className="rounded-2xl bg-flare-soft p-3.5">
              <button type="button" onClick={() => onJump(i.quote)} className="text-left text-[14px] font-semibold text-flare-ink underline decoration-flare/40 underline-offset-2 hover:decoration-flare">
                "{i.quote}"
              </button>
              <p className="mt-1 text-[14px] text-ink">{i.problem}</p>
              <p className="mt-0.5 text-[13px] text-ink-soft">{i.fix}</p>
            </li>
          ))}
        </ul>
      )}
      {fc && fresh && issues.length === 0 && !busy && (
        <p className="mt-3 flex items-center gap-2 rounded-2xl bg-go-soft px-3.5 py-2.5 text-[14px] font-semibold text-go-ink">
          <Icon name="check" className="h-4 w-4" />Nothing to flag
        </p>
      )}
    </section>
  );
}
