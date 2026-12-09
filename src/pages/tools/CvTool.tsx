import { useState } from "react";
import { Icon } from "../../components/Icon";
import type { Contact, CvDoc, CvEntry } from "../../lib/docExport";
import { useToolState } from "../../lib/toolsStore";
import { Busy, DownloadButtons, Field, Grow, PrivateBox, Problem, runTool, Step, ToolPage } from "./shared";

interface NoteEntry { a: string; b: string; years: string; details: string }
interface Notes {
  contact: Contact;
  target: string;
  education: NoteEntry[];
  experience: NoteEntry[];
  skills: string;
  languages: string;
  achievements: string;
  extra: string;
  references: string;
}
interface AiCv {
  headline: string; summary: string;
  education: { qualification: string; institution: string; years: string; bullets: string[] }[];
  experience: { role: string; organisation: string; years: string; bullets: string[] }[];
  skills: string[]; languages: string[]; achievements: string[]; tips: string[];
}

const blankEntry = (): NoteEntry => ({ a: "", b: "", years: "", details: "" });
const START: Notes = {
  contact: { name: "", email: "", phone: "", location: "", link: "" },
  target: "", education: [blankEntry()], experience: [blankEntry()],
  skills: "", languages: "", achievements: "", extra: "", references: "Available on request",
};

const split = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const lines = (s: string) => s.split("\n").map((x) => x.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);

/** The CV straight from the notes, for people who'd rather not use AI (or while it's down). */
function plainCv(n: Notes): CvDoc {
  const entry = (e: NoteEntry): CvEntry => ({ title: e.a, place: e.b, years: e.years, bullets: lines(e.details) });
  return {
    contact: n.contact, headline: n.target, summary: "",
    education: n.education.map(entry), experience: n.experience.map(entry),
    skills: split(n.skills), languages: split(n.languages), achievements: lines(n.achievements), references: n.references,
  };
}

export function CvTool() {
  const [notes, setNotes, left, clearNotes] = useToolState<Notes>("cv-notes", START);
  const [cv, setCv, , clearCv] = useToolState<CvDoc | null>("cv-doc", null);
  const [tips, setTips] = useToolState<string[]>("cv-tips", []);
  const [tab, setTab] = useState<"notes" | "cv">(cv ? "cv" : "notes");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof Notes>(k: K, v: Notes[K]) => setNotes({ ...notes, [k]: v });
  const setContact = (k: keyof Contact, v: string) => {
    setNotes({ ...notes, contact: { ...notes.contact, [k]: v } });
    if (cv) setCv({ ...cv, contact: { ...cv.contact, [k]: v } });
  };
  const hasSomething = notes.target.trim() || notes.education.some((e) => e.a.trim()) || notes.experience.some((e) => e.a.trim()) || notes.skills.trim();

  async function polish() {
    setBusy(true); setError(null);
    try {
      const r = await runTool<AiCv>("cv", {
        target: notes.target,
        education: notes.education.filter((e) => e.a.trim() || e.b.trim()).map((e) => ({ qualification: e.a, institution: e.b, years: e.years, details: e.details })),
        experience: notes.experience.filter((e) => e.a.trim() || e.b.trim()).map((e) => ({ role: e.a, organisation: e.b, years: e.years, details: e.details })),
        skills: notes.skills, languages: notes.languages, achievements: notes.achievements, extra: notes.extra,
      });
      setCv({
        contact: notes.contact, headline: r.headline, summary: r.summary,
        education: r.education.map((e) => ({ title: e.qualification, place: e.institution, years: e.years, bullets: e.bullets })),
        experience: r.experience.map((e) => ({ title: e.role, place: e.organisation, years: e.years, bullets: e.bullets })),
        skills: r.skills, languages: r.languages, achievements: r.achievements, references: notes.references,
      });
      setTips(r.tips ?? []);
      setTab("cv");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function download(f: "pdf" | "docx") {
    if (!cv) return;
    setExporting(f); setError(null);
    try {
      const { exportCv } = await import("../../lib/docExport");
      await exportCv(cv, f);
    } catch {
      setError("We couldn't make the file. Try again, or try the other format.");
    }
    setExporting(null);
  }

  return (
    <ToolPage tool="/tools/cv" minutesLeft={left} onClear={() => { clearNotes(); clearCv(); setTips([]); setTab("notes"); }}>
      <div className="segmented mb-6" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "notes"} onClick={() => setTab("notes")}>1. Your details</button>
        <button type="button" role="tab" aria-selected={tab === "cv"} onClick={() => cv && setTab("cv")} disabled={!cv} className="disabled:opacity-40">2. Your CV</button>
      </div>

      {tab === "notes" ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="space-y-5">
            <Step n={1} title="Your contact details">
              <PrivateBox>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Full name"><input className="input" value={notes.contact.name} onChange={(e) => setContact("name", e.target.value)} autoComplete="name" /></Field>
                  <Field label="Phone"><input className="input" value={notes.contact.phone} onChange={(e) => setContact("phone", e.target.value)} autoComplete="tel" inputMode="tel" /></Field>
                  <Field label="Email"><input className="input" value={notes.contact.email} onChange={(e) => setContact("email", e.target.value)} autoComplete="email" inputMode="email" /></Field>
                  <Field label="Where you live"><input className="input" value={notes.contact.location} onChange={(e) => setContact("location", e.target.value)} placeholder="e.g. Soshanguve, Pretoria" /></Field>
                  <div className="sm:col-span-2">
                    <Field label="LinkedIn or portfolio (optional)"><input className="input" value={notes.contact.link} onChange={(e) => setContact("link", e.target.value)} /></Field>
                  </div>
                </div>
              </PrivateBox>
            </Step>

            <Step n={2} title="What are you aiming for?">
              <Field label="The kind of opportunity or job" hint="One line is enough. This shapes the whole CV.">
                <input className="input" value={notes.target} onChange={(e) => set("target", e.target.value)} maxLength={200}
                  placeholder="e.g. An accounting bursary, or a learnership in IT support" />
              </Field>
            </Step>

            <Step n={3} title="Education">
              <Entries items={notes.education} onChange={(v) => set("education", v)} labels={["Qualification or grade", "School, college or university"]}
                placeholders={["e.g. National Senior Certificate (Matric)", "e.g. Noblehoek Secondary School"]}
                detailHint="Subjects, marks you're proud of, projects, leadership. Rough notes are fine." addLabel="Add another school or course" />
            </Step>

            <Step n={4} title="Experience">
              <p className="-mt-2 text-[14px] text-ink-soft">No formal job yet? Add part-time work, volunteering, a church or community role, tutoring, or helping in a family business. It all counts.</p>
              <Entries items={notes.experience} onChange={(v) => set("experience", v)} labels={["What you did (your role)", "Where"]}
                placeholders={["e.g. Cashier, or Volunteer tutor", "e.g. Spar Mabopane, or St Mary's Youth Club"]}
                detailHint="What you did and anything you achieved. e.g. served 100 customers a day, trained two new staff." addLabel="Add more experience" />
            </Step>

            <Step n={5} title="Skills and the rest">
              <Field label="Skills" hint="Separate with commas.">
                <textarea className="input min-h-[80px]" value={notes.skills} onChange={(e) => set("skills", e.target.value)} placeholder="e.g. MS Excel, customer service, cash handling, teamwork" />
              </Field>
              <Field label="Languages">
                <input className="input" value={notes.languages} onChange={(e) => set("languages", e.target.value)} placeholder="e.g. English, Setswana (home language), isiZulu" />
              </Field>
              <Field label="Achievements and activities" hint="One per line: awards, sport, leadership, clubs.">
                <textarea className="input min-h-[80px]" value={notes.achievements} onChange={(e) => set("achievements", e.target.value)} placeholder={"e.g. Class representative, Grade 11\nU17 soccer team captain"} />
              </Field>
              <Field label="Anything else the AI should know (optional)">
                <textarea className="input min-h-[70px]" value={notes.extra} onChange={(e) => set("extra", e.target.value)} placeholder="e.g. I have a code 10 driver's licence. I want to become a chartered accountant." />
              </Field>
              <Field label="References">
                <input className="input" value={notes.references} onChange={(e) => set("references", e.target.value)} />
              </Field>
            </Step>
          </div>

          <aside className="space-y-3 lg:sticky lg:top-24">
            <div className="rounded-3xl bg-ink p-5 text-white">
              <h2 className="text-[18px] font-extrabold">Ready when you are</h2>
              <p className="mt-1 text-[14px] text-white/75">Mehlo turns your notes into strong, honest bullet points. Takes about 15 seconds.</p>
              <button type="button" className="btn-primary mt-4 w-full" disabled={busy || !hasSomething} onClick={polish}>
                {busy ? <Busy text="Writing your CV" /> : <><Icon name="sparkles" className="h-4 w-4" />Make my CV with AI</>}
              </button>
              <button type="button" className="mt-2 w-full rounded-full py-2 text-[14px] font-semibold text-white/80 underline-offset-2 hover:underline" disabled={busy}
                onClick={() => { setCv(plainCv(notes)); setTips([]); setTab("cv"); }}>
                Skip the AI, just lay it out
              </button>
            </div>
            <Problem error={error} />
          </aside>
        </div>
      ) : cv && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <CvPaper cv={cv} onChange={setCv} />
          <aside className="space-y-4 lg:sticky lg:top-24">
            <div className="card">
              <h2 className="text-[16px] font-extrabold text-ink">Download your CV</h2>
              <p className="mt-1 text-[14px] text-ink-soft">Tap any part of the CV to change it first.</p>
              <div className="mt-3"><DownloadButtons onDownload={download} busy={exporting} /></div>
              {/\[[^\]]+\]/.test(JSON.stringify(cv)) && (
                <p className="mt-3 rounded-2xl bg-sun-soft px-3 py-2 text-[13px] font-semibold text-ink">Fill in the [blanks] before you send it.</p>
              )}
            </div>
            {tips.length > 0 && (
              <div className="rounded-3xl bg-lilac p-5">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-ink"><Icon name="sparkles" className="h-4 w-4 text-brand" />Make it even stronger</h2>
                <ul className="mt-2 space-y-2 text-[14px] text-ink-soft">
                  {tips.map((t) => <li key={t} className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />{t}</li>)}
                </ul>
              </div>
            )}
            <button type="button" className="btn-secondary w-full" onClick={() => setTab("notes")}>
              <Icon name="pen" className="h-4 w-4" />Change my details and rewrite
            </button>
            <Problem error={error} />
          </aside>
        </div>
      )}
    </ToolPage>
  );
}

function Entries({ items, onChange, labels, placeholders, detailHint, addLabel }: {
  items: NoteEntry[]; onChange: (v: NoteEntry[]) => void; labels: [string, string]; placeholders: [string, string]; detailHint: string; addLabel: string;
}) {
  const upd = (i: number, k: keyof NoteEntry, v: string) => onChange(items.map((e, j) => (j === i ? { ...e, [k]: v } : e)));
  return (
    <>
      {items.map((e, i) => (
        <div key={i} className={`grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px] ${i ? "border-t border-hairline pt-4" : ""}`}>
          <Field label={labels[0]}><input className="input" value={e.a} onChange={(ev) => upd(i, "a", ev.target.value)} placeholder={placeholders[0]} /></Field>
          <Field label={labels[1]}><input className="input" value={e.b} onChange={(ev) => upd(i, "b", ev.target.value)} placeholder={placeholders[1]} /></Field>
          <Field label="When"><input className="input" value={e.years} onChange={(ev) => upd(i, "years", ev.target.value)} placeholder="e.g. 2022 to 2024" /></Field>
          <div className="sm:col-span-3">
            <Field label="Details" hint={detailHint}>
              <textarea className="input min-h-[80px]" value={e.details} onChange={(ev) => upd(i, "details", ev.target.value)} />
            </Field>
          </div>
          {items.length > 1 && (
            <button type="button" className="btn-ghost justify-self-start text-flare-ink sm:col-span-3" onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Icon name="trash" className="h-4 w-4" />Remove
            </button>
          )}
        </div>
      ))}
      {items.length < 6 && (
        <button type="button" className="btn-secondary py-2" onClick={() => onChange([...items, blankEntry()])}>
          <Icon name="plus" className="h-4 w-4" />{addLabel}
        </button>
      )}
    </>
  );
}

/** The CV laid out like the PDF, every part editable. */
function CvPaper({ cv, onChange }: { cv: CvDoc; onChange: (c: CvDoc) => void }) {
  const set = <K extends keyof CvDoc>(k: K, v: CvDoc[K]) => onChange({ ...cv, [k]: v });
  const setEntry = (k: "education" | "experience", i: number, e: CvEntry) => set(k, cv[k].map((x, j) => (j === i ? e : x)));
  const H = ({ children }: { children: string }) => (
    <h3 className="mb-2 mt-6 border-b border-[#d9d6ea] pb-1 text-[15px] font-bold text-brand">{children}</h3>
  );
  const entries = (k: "education" | "experience") => cv[k].map((e, i) => (
    <div key={i} className="mb-3">
      <div className="flex items-start gap-3">
        <Grow aria-label="Title" value={e.title} onChange={(v) => setEntry(k, i, { ...e, title: v })} className="flex-1 font-bold" />
        <input aria-label="Years" value={e.years} onChange={(ev) => setEntry(k, i, { ...e, years: ev.target.value })}
          className="w-28 rounded-md bg-transparent px-1 text-right text-[13px] text-ink-soft outline-none hover:bg-canvas focus:bg-sun-soft/60" />
      </div>
      <Grow aria-label="Where" value={e.place} onChange={(v) => setEntry(k, i, { ...e, place: v })} className="text-ink-soft" />
      <Grow aria-label="Bullet points, one per line" value={e.bullets.map((b) => `• ${b}`).join("\n")}
        onChange={(v) => setEntry(k, i, { ...e, bullets: v.split("\n").map((b) => b.replace(/^•\s?/, "")) })} />
    </div>
  ));
  return (
    <article aria-label="Your CV, editable" className="rounded-[6px] bg-white px-6 py-8 text-[14px] leading-[1.5] text-[#1c1a4a] shadow-lift sm:px-12 sm:py-12"
      style={{ fontFamily: "Helvetica, Arial, sans-serif" }}>
      <input aria-label="Your name" value={cv.contact.name} placeholder="Your name"
        onChange={(e) => set("contact", { ...cv.contact, name: e.target.value })}
        className="-mx-1 w-full rounded-md bg-transparent px-1 text-[28px] font-bold outline-none hover:bg-canvas focus:bg-sun-soft/60" />
      <Grow aria-label="Headline" value={cv.headline} onChange={(v) => set("headline", v)} className="text-[15px] text-brand" />
      <p className="mt-1 text-[12px] text-ink-soft">
        {[cv.contact.phone, cv.contact.email, cv.contact.location, cv.contact.link].filter((s) => s.trim()).join("   |   ") || "Add your contact details in step 1"}
      </p>
      <div className="mt-3 h-[2px] bg-[#1c1a4a]" />

      <H>Profile</H>
      <Grow aria-label="Profile" value={cv.summary} onChange={(v) => set("summary", v)} placeholder="A few lines about you" />
      {cv.experience.length > 0 && <><H>Experience</H>{entries("experience")}</>}
      {cv.education.length > 0 && <><H>Education</H>{entries("education")}</>}
      <H>Skills</H>
      <Grow aria-label="Skills, separated by commas" value={cv.skills.join(", ")} onChange={(v) => set("skills", v.split(",").map((s) => s.trimStart()))} />
      <H>Languages</H>
      <Grow aria-label="Languages, separated by commas" value={cv.languages.join(", ")} onChange={(v) => set("languages", v.split(",").map((s) => s.trimStart()))} />
      {(cv.achievements.length > 0) && <>
        <H>Achievements and activities</H>
        <Grow aria-label="Achievements, one per line" value={cv.achievements.map((b) => `• ${b}`).join("\n")}
          onChange={(v) => set("achievements", v.split("\n").map((b) => b.replace(/^•\s?/, "")))} />
      </>}
      <H>References</H>
      <Grow aria-label="References" value={cv.references} onChange={(v) => set("references", v)} />
    </article>
  );
}
