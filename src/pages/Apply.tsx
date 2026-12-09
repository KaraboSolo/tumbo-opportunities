import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { callFunction, supabase } from "../lib/supabase";
import { useSetting } from "../lib/settings";
import type { FormField, FormModel } from "../lib/pdfform";
import { Icon } from "../components/Icon";
import { Alert, Spinner } from "../components/ui";

interface Opportunity {
  id: number;
  type: string;
  title: string;
  organisation: string | null;
  closing_date: string | null;
  closing_date_text: string | null;
  apply_url: string | null;
  apply_email: string | null;
  how_to_apply: string | null;
}

interface Plan {
  summary: string;
  eligibility: { requirement: string; status: "meets" | "unclear" | "not_met"; note: string }[];
  documents: string[];
  questions: { id: string; question: string; why: string }[];
  steps: string[];
  forms: { url: string; label: string }[];
  found_on_page: boolean;
}

interface Draft {
  heading: string;
  text: string;
  word_limit: number | null;
}

interface Pack {
  id: number;
  plan: Plan | null;
  facts: Record<string, string>;
  pasted_questions: string | null;
  drafts: Draft[];
  checks: string[];
  documents_done: string[];
}

const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const loadPdf = () => import("../lib/pdfform");

export function Apply() {
  const { kind, id } = useParams();
  const target = useMemo(() => (kind === "match" ? { match_id: Number(id) } : { opportunity_id: Number(id) }), [kind, id]);
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [pack, setPack] = useState<Pack | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    callFunction<{ opportunity: Opportunity; pack: Pack | null }>("apply-helper", { op: "get", ...target })
      .then((r) => {
        setOpp(r.opportunity);
        setPack(r.pack);
        setState("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setState("error");
      });
  }, [target]);

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const start = () =>
    run("start", async () => {
      const r = await callFunction<{ opportunity: Opportunity; pack: Pack }>("apply-helper", { op: "start", ...target });
      setOpp(r.opportunity);
      setPack(r.pack);
    });

  if (state === "loading") return <Spinner label="Loading" />;
  if (state === "error" || !opp) {
    return (
      <div className="py-12 text-center">
        <p className="text-ink-soft">{error ?? "This opportunity is no longer available."}</p>
        <Link to="/matches" className="btn-secondary mt-5">Back to my matches</Link>
      </div>
    );
  }

  return (
    <div className="animate-rise space-y-5 pb-10">
      <header>
        <p className="eyebrow">Application helper</p>
        <p className="mt-2 text-sm font-medium text-ink-soft">{opp.organisation ?? "Funder not stated"}</p>
        <h1 className="display text-[36px] text-ink sm:text-[44px]">{opp.title}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {opp.closing_date ? `Closes ${fmtDate(opp.closing_date)}` : opp.closing_date_text ?? "Closing date not stated, check the funder's site"}
        </p>
      </header>

      {error && <Alert>{error}</Alert>}

      {!pack?.plan ? (
        <section className="card space-y-3">
          <h2 className="text-lg font-semibold text-ink">Let's prepare your application</h2>
          <p className="text-[15px] leading-relaxed text-ink-soft">
            We'll read the funder's own page and your profile, then show you what they ask for, which documents to gather,
            draft your motivation letter and answers, and fill in their PDF form if they have one. You review everything and apply yourself.
          </p>
          <button type="button" className="btn-primary" disabled={!!busy} onClick={start}>
            <Icon name="sparkles" className="h-4 w-4" />
            {busy === "start" ? "Reading the funder's page..." : "Help me apply"}
          </button>
          <p className="text-xs text-ink-faint">This takes about 20 seconds.</p>
        </section>
      ) : (
        <PackView opp={opp} pack={pack} setPack={setPack} busy={busy} run={run} onRefresh={() =>
          run("start", async () => {
            const r = await callFunction<{ pack: Pack }>("apply-helper", { op: "start", ...target, refresh: true });
            setPack(r.pack);
          })} />
      )}
    </div>
  );
}

type Run = <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>;

function Section({ title, children, icon }: { title: string; children: ReactNode; icon?: "check" | "document" | "sparkles" | "arrowUpRight" | "calendar" }) {
  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
        {icon && <Icon name={icon} className="h-5 w-5 text-brand" />}
        {title}
      </h2>
      {children}
    </section>
  );
}

function PackView({ opp, pack, setPack, busy, run, onRefresh }: {
  opp: Opportunity;
  pack: Pack;
  setPack: (p: Pack | null) => void;
  busy: string | null;
  run: Run;
  onRefresh: () => void;
}) {
  const { kind, id } = useParams();
  const letterOn = useSetting("letter_writer_enabled");
  const plan = pack.plan!;
  const [facts, setFacts] = useState<Record<string, string>>(pack.facts ?? {});
  const [pasted, setPasted] = useState(pack.pasted_questions ?? "");
  const [drafts, setDrafts] = useState<Draft[]>(pack.drafts ?? []);
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  useEffect(() => {
    setDrafts(pack.drafts ?? []);
    setDirty(false);
  }, [pack.drafts]);

  const toggleDoc = async (doc: string) => {
    const done = pack.documents_done.includes(doc) ? pack.documents_done.filter((d) => d !== doc) : [...pack.documents_done, doc];
    setPack({ ...pack, documents_done: done });
    await supabase.from("application_packs").update({ documents_done: done, updated_at: new Date().toISOString() }).eq("id", pack.id);
  };

  const draft = () =>
    run("draft", async () => {
      const r = await callFunction<{ pack: Pack }>("apply-helper", { op: "draft", pack_id: pack.id, facts, pasted_questions: pasted });
      setPack(r.pack);
    });

  const saveDrafts = () =>
    run("save", async () => {
      const { error } = await supabase.from("application_packs").update({ drafts, updated_at: new Date().toISOString() }).eq("id", pack.id);
      if (error) throw new Error("We couldn't save your edits. Please try again.");
      setPack({ ...pack, drafts });
    });

  const remove = () =>
    run("delete", async () => {
      if (!window.confirm("Delete this application's drafts and checklist? This can't be undone.")) return;
      const { error } = await supabase.from("application_packs").delete().eq("id", pack.id);
      if (error) throw new Error("We couldn't delete it. Please try again.");
      setPack(null);
    });

  const downloadDrafts = () =>
    run("pdf", async () => {
      const { draftsPdf, downloadBytes } = await loadPdf();
      downloadBytes(await draftsPdf(`${opp.title}${opp.organisation ? ` - ${opp.organisation}` : ""}`, drafts), "application-drafts.pdf");
    });

  return (
    <>
      <Section title="What this is" icon="sparkles">
        <p className="text-[15px] leading-relaxed text-ink">{plan.summary}</p>
        {!plan.found_on_page && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            We couldn't find this programme's full details on the funder's site, so some of this is general guidance.
            Check the requirements and closing date there before you apply.
          </p>
        )}
      </Section>

      {plan.eligibility.length > 0 && (
        <Section title="Do you qualify?" icon="check">
          <ul className="space-y-2.5">
            {plan.eligibility.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className={`mt-0.5 inline-flex h-6 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold ${
                  e.status === "meets" ? "bg-green-50 text-green-800" : e.status === "not_met" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"
                }`}>
                  {e.status === "meets" ? "You meet this" : e.status === "not_met" ? "Not met" : "Check this"}
                </span>
                <div>
                  <p className="text-[15px] font-medium text-ink">{e.requirement}</p>
                  {e.note && <p className="text-sm text-ink-soft">{e.note}</p>}
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-faint">Based on your profile. The funder makes the final decision.</p>
        </Section>
      )}

      <Section title="Documents to gather" icon="document">
        <ul className="space-y-2">
          {plan.documents.map((d) => (
            <li key={d}>
              <label className="flex cursor-pointer items-start gap-3 text-[15px] text-ink">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={pack.documents_done.includes(d)} onChange={() => toggleDoc(d)} />
                <span className={pack.documents_done.includes(d) ? "text-ink-faint line-through" : ""}>{d}</span>
              </label>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="About you" icon="sparkles">
        {plan.questions.length > 0 && <p className="text-sm text-ink-soft">A few details help us write a stronger, accurate application. Skip any you'd rather not answer.</p>}
        {plan.questions.map((q) => (
          <div key={q.id}>
            <label className="label" htmlFor={`q-${q.id}`}>{q.question}</label>
            <textarea id={`q-${q.id}`} className="input min-h-[64px]" value={facts[q.id] ?? ""}
              onChange={(e) => setFacts({ ...facts, [q.id]: e.target.value })} />
            <p className="mt-1 text-xs text-ink-faint">{q.why}</p>
          </div>
        ))}
        <div>
          <label className="label" htmlFor="pasted">Questions from the application form (optional)</label>
          <textarea id="pasted" className="input min-h-[96px]" placeholder={"Paste the essay or motivation questions here, one per line, with any word limits."}
            value={pasted} onChange={(e) => setPasted(e.target.value)} />
        </div>
        <button type="button" className="btn-primary" disabled={!!busy} onClick={draft}>
          <Icon name="sparkles" className="h-4 w-4" />
          {busy === "draft" ? "Drafting..." : pack.drafts.length ? "Redraft my application" : "Draft my application"}
        </button>
        {pack.drafts.length > 0 && <p className="text-xs text-ink-faint">Redrafting replaces your current drafts, including your edits.</p>}
      </Section>

      {drafts.length > 0 && (
        <Section title="Your drafts" icon="document">
          <p className="text-sm text-ink-soft">These are a starting point in your own words. Edit them until every sentence is true and sounds like you.</p>
          {letterOn && (
            <Link to={`/letter/${kind}/${id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-lilac px-4 py-3 text-[15px] font-semibold text-brand hover:bg-brand/10">
              <span>Need the motivation letter as a proper, signed-off letter? Open it in the letter writer to edit, fact check and download a PDF.</span>
              <Icon name="chevronRight" className="h-4 w-4 shrink-0" />
            </Link>
          )}
          {drafts.map((d, i) => {
            const n = words(d.text);
            const over = d.word_limit && n > d.word_limit;
            return (
              <div key={i} className="space-y-1.5">
                <div className="flex items-end justify-between gap-3">
                  <h3 className="text-[15px] font-semibold text-ink">{d.heading}</h3>
                  <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => {
                    navigator.clipboard.writeText(d.text);
                    setCopied(i);
                    setTimeout(() => setCopied(null), 1500);
                  }}>
                    <Icon name={copied === i ? "check" : "copy"} className="h-3.5 w-3.5" />{copied === i ? "Copied" : "Copy"}
                  </button>
                </div>
                <textarea className="input min-h-[220px] text-[15px] leading-relaxed" value={d.text} onChange={(e) => {
                  setDrafts(drafts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)));
                  setDirty(true);
                }} />
                <p className={`text-xs ${over ? "font-semibold text-red-700" : "text-ink-faint"}`}>
                  {n} words{d.word_limit ? ` of ${d.word_limit}` : ""}
                </p>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!dirty || !!busy} onClick={saveDrafts}>{busy === "save" ? "Saving..." : dirty ? "Save my edits" : "Saved"}</button>
            <button type="button" className="btn-secondary" disabled={!!busy} onClick={downloadDrafts}>Download as PDF</button>
          </div>
          {pack.checks.length > 0 && (
            <div className="rounded-2xl bg-amber-50/70 px-4 py-3">
              <p className="text-sm font-semibold text-amber-900">Check before you submit</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-amber-900">
                {pack.checks.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
        </Section>
      )}

      <FormFiller pack={pack} busy={busy} run={run} />

      <Section title="How to apply" icon="arrowUpRight">
        <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-ink">
          {plan.steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
        {opp.apply_url && (
          <a href={opp.apply_url} target="_blank" rel="noopener noreferrer" className="btn-primary">
            Go to the funder's site<Icon name="arrowUpRight" className="h-4 w-4" />
          </a>
        )}
        <p className="flex items-center gap-1.5 text-[11px] text-ink-faint">
          <Icon name="check" className="h-3.5 w-3.5" />Never pay to apply. Genuine bursaries and scholarships don't charge applicants.
        </p>
      </Section>

      <div className="space-y-2 px-1 text-xs text-ink-faint">
        <p>Your drafts and checklist are saved to your account so you can come back to them. Filled forms are made on your device and never stored by us.</p>
        <div className="flex flex-wrap gap-4">
          <button type="button" className="underline" disabled={!!busy} onClick={onRefresh}>{busy === "start" ? "Reading again..." : "Read the funder's page again"}</button>
          <button type="button" className="text-red-700 underline" disabled={!!busy} onClick={remove}>Delete this application</button>
        </div>
      </div>
    </>
  );
}

function FormFiller({ pack, busy, run }: { pack: Pack; busy: string | null; run: Run }) {
  const forms = pack.plan?.forms ?? [];
  const [source, setSource] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [model, setModel] = useState<FormModel | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const prepare = (name: string, bytes: ArrayBuffer) =>
    run("form", async () => {
      setModel(null);
      setPreview(null);
      const { readForm } = await loadPdf();
      const m = await readForm(bytes);
      const r = await callFunction<{ values: { id: string; value: string }[] }>("apply-helper", {
        op: "fill",
        pack_id: pack.id,
        fields: m.fields.map(({ id, label, kind, options }) => ({ id, label, kind, options })),
      });
      setSource({ name, bytes });
      setModel(m);
      setValues(Object.fromEntries(r.values.map((v) => [v.id, v.value])));
    });

  const fromFunder = (url: string) =>
    run("form", async () => {
      const blob = await callFunction<Blob>("apply-helper", { op: "pdf", pack_id: pack.id, url });
      const bytes = await blob.arrayBuffer();
      await prepare(decodeURIComponent(url.split("/").pop() ?? "form.pdf"), bytes);
    });

  const fromUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10_000_000) {
      await run("form", async () => {
        throw new Error("That file is over 10 MB. Choose a smaller PDF.");
      });
      return;
    }
    await prepare(file.name, await file.arrayBuffer());
  };

  const build = (download: boolean) =>
    run("build", async () => {
      if (!source || !model) return;
      const { fillForm, downloadBytes } = await loadPdf();
      const bytes = await fillForm(source.bytes, model, values);
      if (download) downloadBytes(bytes, source.name.replace(/\.pdf$/i, "") + " - filled.pdf");
      else {
        if (preview) URL.revokeObjectURL(preview);
        setPreview(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })));
      }
    });

  const filled = model?.fields.filter((f) => values[f.id]?.trim()).length ?? 0;
  const label = (f: FormField) => (f.label.length > 90 ? `${f.label.slice(0, 90)}...` : f.label);

  return (
    <Section title="Fill in the application form" icon="document">
      <p className="text-sm text-ink-soft">
        {forms.length > 0 ? "We found these forms on the funder's site." : "We didn't find a PDF form on the funder's site."} If you have the form already, upload it.
        {pack.drafts.length === 0 && " Draft your application first so we can use your answers."}
      </p>
      <div className="flex flex-wrap gap-2">
        {forms.map((f) => (
          <button key={f.url} type="button" className="btn-secondary" disabled={!!busy} onClick={() => fromFunder(f.url)}>
            <Icon name="document" className="h-4 w-4" />{f.label.slice(0, 60)}
          </button>
        ))}
        <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => fileRef.current?.click()}>Upload a PDF form</button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => {
          fromUpload(e.target.files?.[0]);
          e.target.value = "";
        }} />
      </div>
      {busy === "form" && <p className="text-sm text-ink-soft">Reading the form and preparing your answers...</p>}

      {model && (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">
            {model.fillable ? "This form has fillable fields." : "This is a printed form: we'll write your answers next to each label. Check the preview, as layouts vary."}{" "}
            We filled {filled} of {model.fields.length}. Anything left blank (ID number, signature, bank details) you fill in by hand.
          </p>
          <div className="max-h-[420px] space-y-2.5 overflow-y-auto rounded-2xl border border-hairline p-3">
            {model.fields.map((f) => (
              <div key={f.id}>
                <label className="text-xs font-medium text-ink-soft" htmlFor={`f-${f.id}`}>{label(f)}</label>
                {f.kind === "checkbox" ? (
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input id={`f-${f.id}`} type="checkbox" className="h-4 w-4 accent-brand" checked={values[f.id] === "yes"}
                      onChange={(e) => setValues({ ...values, [f.id]: e.target.checked ? "yes" : "" })} />
                    Tick
                  </label>
                ) : f.kind === "choice" && f.options?.length ? (
                  <select id={`f-${f.id}`} className="input" value={values[f.id] ?? ""} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}>
                    <option value="">Leave blank</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input id={`f-${f.id}`} className="input" value={values[f.id] ?? ""} placeholder="Leave blank to fill by hand"
                    onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} />
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!!busy} onClick={() => build(true)}>Download filled form</button>
            <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => build(false)}>Preview</button>
          </div>
          {preview && <iframe title="Filled form preview" src={preview} className="h-[70vh] w-full rounded-2xl border border-hairline" />}
        </div>
      )}
    </Section>
  );
}
