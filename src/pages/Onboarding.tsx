import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { callFunction, supabase } from "../lib/supabase";
import {
  ALL_OPP_TYPES,
  JOB_TYPES,
  OPP_TYPES,
  type OppType,
  PROVINCES,
  SENIORITY,
  type ParsedProfile,
  type Preferences,
  type Seniority,
  type StudentProfile,
} from "../lib/types";
import { TagInput } from "../components/TagInput";
import { Icon } from "../components/Icon";
import { Alert, PageTitle, Spinner } from "../components/ui";

// Work-seeker path: upload -> review -> preferences.
// Student path (no CV needed): age (and guardian consent if under 18) -> student details -> preferences.
type Path = "cv" | "student";
type Step = "path" | "upload" | "review" | "age" | "student" | "preferences";

const MAX_BYTES = 5 * 1024 * 1024;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const WORK_TYPES: OppType[] = ["job", "learnership", "internship", "apprenticeship"];
const STUDY_TYPES: OppType[] = ["bursary", "scholarship", "learnership", "internship"];

const emptyPrefs: Preferences = {
  target_roles: [],
  provinces: [],
  cities: [],
  remote_ok: false,
  min_salary_zar: null,
  job_types: [],
  aiming_seniority: null,
  opportunity_types: WORK_TYPES,
  age: null,
  citizenship: null,
  unemployed: null,
};

const emptyStudent: StudentProfile = {
  level: null,
  subjects: [],
  average_percent: null,
  field_of_interest: null,
  institution: null,
  province: null,
  age: null,
};

export interface Guardian {
  name: string;
  contact: string;
  consent: boolean;
}

export interface Sensitive {
  income_band: string;
  disability: string;
  other: string;
  consent: boolean;
}

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Onboarding() {
  const { session, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const restart = params.get("restart") === "1";
  const startPath = params.get("path") as Path | null;

  const [path, setPath] = useState<Path | null>(null);
  const [step, setStep] = useState<Step>("path");
  const [parsed, setParsed] = useState<ParsedProfile | null>(null);
  const [student, setStudent] = useState<StudentProfile>(emptyStudent);
  const [guardian, setGuardian] = useState<Guardian | null>(null);
  const [prefs, setPrefs] = useState<Preferences>(emptyPrefs);
  const [ready, setReady] = useState(false);

  // Resume where the user left off.
  useEffect(() => {
    if (ready || !profile) return;
    if (profile.onboarding_status === "matched" && !restart) {
      navigate("/matches", { replace: true });
      return;
    }
    if (profile.awaiting_ai && !restart) {
      navigate("/matching", { replace: true });
      return;
    }
    const pp = profile.parsed_profile;
    const cv = pp && pp.is_cv ? (pp as ParsedProfile) : null;
    const existingStudent = (pp as { student?: StudentProfile | null } | null)?.student ?? null;
    if (cv) setParsed(cv);
    if (existingStudent) setStudent({ ...emptyStudent, ...existingStudent });
    setPrefs({
      ...emptyPrefs,
      ...profile.preferences,
      target_roles: profile.preferences?.target_roles?.length
        ? profile.preferences.target_roles
        : (cv?.suggested_target_roles ?? []),
    });
    if (startPath === "student") {
      setPath("student");
      setStep("age");
    } else if (startPath === "cv") {
      setPath("cv");
      setStep("upload");
    } else if (profile.onboarding_status === "profile_ready" && !restart) {
      if (cv) {
        setPath("cv");
        setStep("review");
      } else if (existingStudent) {
        setPath("student");
        setStep("student");
      }
    }
    setReady(true);
  }, [profile, ready, restart, startPath, navigate]);

  if (!ready) return <Spinner label="Loading" />;

  const steps: { key: Step; name: string }[] = path === "student"
    ? [{ key: "age", name: "About you" }, { key: "student", name: "Your studies" }, { key: "preferences", name: "What you want" }]
    : [{ key: "upload", name: "Your CV" }, { key: "review", name: "Your profile" }, { key: "preferences", name: "What you want" }];
  const current = steps.findIndex((s) => s.key === step);

  async function submit(sensitive: Sensitive | null) {
    const shareSensitive = sensitive && (sensitive.income_band || sensitive.disability.trim() || sensitive.other.trim());
    await callFunction("save-profile", {
      parsed_profile: path === "cv" ? parsed : null,
      student: path === "student" || student.level ? { ...student, age: student.age ?? prefs.age ?? null } : null,
      preferences: { ...prefs, age: prefs.age ?? student.age ?? null },
      guardian,
      sensitive: shareSensitive ? sensitive : null,
    });
    await refreshProfile();
    navigate(restart && profile?.onboarding_status === "matched" ? "/matches" : "/matching", { replace: true });
  }

  return (
    <div className="mx-auto max-w-xl">
      {step !== "path" && (
        <ol className="mb-6 flex gap-2" aria-label="Progress">
          {steps.map((s, i) => (
            <li key={s.key} className="flex-1">
              <div className={`h-1.5 rounded-full ${i <= current ? "bg-brand" : "bg-black/[0.08]"}`} />
              <span className={`mt-1 block text-xs ${i === current ? "font-semibold text-brand" : "text-ink-faint"}`}>{s.name}</span>
            </li>
          ))}
        </ol>
      )}

      {step === "path" && (
        <PathStep
          onChoose={(p) => {
            setPath(p);
            setPrefs((cur) => ({ ...cur, opportunity_types: p === "student" ? STUDY_TYPES : WORK_TYPES }));
            setStep(p === "student" ? "age" : "upload");
          }}
        />
      )}

      {step === "upload" && (
        <UploadStep
          userId={session!.user.id}
          onBack={() => setStep("path")}
          onParsed={(p) => {
            setParsed(p);
            setPrefs((cur) => ({
              ...cur,
              target_roles: cur.target_roles.length ? cur.target_roles : p.suggested_target_roles,
              provinces: cur.provinces.length || !p.location.province
                ? cur.provinces
                : PROVINCES.filter((x) => x.toLowerCase() === p.location.province!.toLowerCase()),
            }));
            setStep("review");
          }}
        />
      )}
      {step === "review" && parsed && (
        <ReviewStep profile={parsed} onChange={setParsed} onBack={() => setStep("upload")} onNext={() => setStep("preferences")} />
      )}

      {step === "age" && (
        <AgeStep
          age={student.age}
          alreadyConsented={!!profile?.guardian_consent_at}
          onBack={() => setStep("path")}
          onNext={(age, g) => {
            setStudent((s) => ({ ...s, age }));
            setPrefs((p) => ({ ...p, age }));
            setGuardian(g);
            setStep("student");
          }}
        />
      )}
      {step === "student" && (
        <StudentStep
          student={student}
          onChange={setStudent}
          onBack={() => setStep("age")}
          onNext={() => {
            setPrefs((cur) => ({
              ...cur,
              target_roles: cur.target_roles.length || !student.field_of_interest ? cur.target_roles : [student.field_of_interest],
              provinces: cur.provinces.length || !student.province ? cur.provinces : [student.province],
            }));
            setStep("preferences");
          }}
        />
      )}

      {step === "preferences" && (
        <PreferencesStep
          prefs={prefs}
          isStudent={path === "student"}
          onChange={setPrefs}
          onBack={() => setStep(path === "student" ? "student" : "review")}
          onSubmit={submit}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Choose a path
// ---------------------------------------------------------------------------

function PathStep({ onChoose }: { onChoose: (p: Path) => void }) {
  const Option = ({ p, icon, title, text }: { p: Path; icon: "briefcase" | "sparkles"; title: string; text: string }) => (
    <button
      type="button"
      onClick={() => onChoose(p)}
      className="card flex w-full items-start gap-4 text-left transition hover:-translate-y-0.5 hover:shadow-lift active:scale-[0.99]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/[0.08] text-brand">
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-sm text-ink-soft">{text}</span>
      </span>
      <Icon name="chevronRight" className="mt-3 h-5 w-5 text-ink-faint" />
    </button>
  );
  return (
    <div className="space-y-4">
      <PageTitle title="Let's get started" subtitle="Choose what fits you best. You can add the other later in Settings." />
      <Option p="cv" icon="briefcase" title="I have a CV"
        text="For jobs, learnerships, internships and apprenticeships. We'll read your CV and build your profile." />
      <Option p="student" icon="sparkles" title="I'm a student or don't have a CV yet"
        text="For bursaries, scholarships, learnerships and internships. Tell us about your studies and marks instead." />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: upload or paste
// ---------------------------------------------------------------------------

function UploadStep({ userId, onParsed, onBack }: { userId: string; onParsed: (p: ParsedProfile) => void; onBack: () => void }) {
  const [mode, setMode] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      let body: Record<string, unknown>;
      if (mode === "file") {
        if (!file) throw new Error("Please choose your CV file.");
        const ext = file.name.toLowerCase().endsWith(".pdf") ? "pdf" : file.name.toLowerCase().endsWith(".docx") ? "docx" : null;
        if (!ext) throw new Error("Please upload a PDF or Word (.docx) file.");
        if (file.size > MAX_BYTES) throw new Error("Your CV must be smaller than 5 MB.");
        setBusy("Uploading your CV...");
        const path = `${userId}/cv-${Date.now()}.${ext}`;
        const { error: upError } = await supabase.storage.from("cvs").upload(path, file, {
          contentType: ext === "pdf" ? "application/pdf" : DOCX,
          upsert: false,
        });
        if (upError) throw new Error("The upload didn't work. Please check your connection and try again.");
        body = { cv_path: path };
      } else {
        if (text.trim().length < 100) throw new Error("Please paste the full text of your CV.");
        body = { text };
      }
      setBusy("Reading your CV. This takes about 20 seconds...");
      const { parsed_profile } = await callFunction<{ parsed_profile: ParsedProfile }>("parse-cv", body);
      onParsed(parsed_profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <PageTitle title="Upload your CV" subtitle="We'll read it and build your profile. You can fix anything we get wrong." />
      {mode === "file" ? (
        <label className="block cursor-pointer rounded-3xl border-2 border-dashed border-black/15 bg-white/60 p-8 text-center transition hover:border-brand/40 hover:bg-white">
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <span className="block font-semibold text-brand">{file ? file.name : "Choose your CV"}</span>
          <span className="mt-1 block text-sm text-ink-faint">PDF or Word (.docx), up to 5 MB</span>
        </label>
      ) : (
        <div>
          <label htmlFor="cvtext" className="label">Paste your CV</label>
          <textarea id="cvtext" rows={12} className="input" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
      <button
        type="button"
        className="text-sm text-brand underline"
        onClick={() => setMode(mode === "file" ? "text" : "file")}
      >
        {mode === "file" ? "No file? Paste your CV text instead" : "Upload a file instead"}
      </button>
      {error && <Alert>{error}</Alert>}
      {busy ? (
        <Spinner label={busy} />
      ) : (
        <div className="flex gap-3">
          <button type="button" className="btn-secondary" onClick={onBack}>Back</button>
          <button type="submit" className="btn-primary flex-1">Continue</button>
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Step 2: review the parsed profile
// ---------------------------------------------------------------------------

function ReviewStep({
  profile,
  onChange,
  onBack,
  onNext,
}: {
  profile: ParsedProfile;
  onChange: (p: ParsedProfile) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const set = <K extends keyof ParsedProfile>(key: K, value: ParsedProfile[K]) => onChange({ ...profile, [key]: value });

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onNext();
      }}
    >
      <PageTitle title="Check your profile" subtitle="This is what we understood from your CV. Change anything that's wrong." />
      <div>
        <label htmlFor="headline" className="label">Headline</label>
        <input id="headline" className="input" value={profile.headline ?? ""}
          onChange={(e) => set("headline", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="years" className="label">Years of experience</label>
          <input id="years" type="number" min={0} max={60} step={0.5} className="input"
            value={profile.total_years_experience}
            onChange={(e) => set("total_years_experience", Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="level" className="label">Level</label>
          <select id="level" className="input" value={profile.seniority_level}
            onChange={(e) => set("seniority_level", e.target.value as Seniority)}>
            {SENIORITY.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="city" className="label">City</label>
          <input id="city" className="input" value={profile.location.city ?? ""}
            onChange={(e) => set("location", { ...profile.location, city: e.target.value || null })} />
        </div>
        <div>
          <label htmlFor="province" className="label">Province</label>
          <select id="province" className="input" value={profile.location.province ?? ""}
            onChange={(e) => set("location", { ...profile.location, province: e.target.value || null })}>
            <option value="">Not set</option>
            {PROVINCES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
      </div>
      <TagInput id="titles" label="Job titles you've held" values={profile.job_titles_held}
        onChange={(v) => set("job_titles_held", v)} />
      <TagInput id="skills" label="Skills" values={profile.skills} onChange={(v) => set("skills", v)}
        hint="Press Enter after each one." />
      <TagInput id="tools" label="Tools and software" values={profile.tools} onChange={(v) => set("tools", v)} />
      <TagInput id="industries" label="Industries" values={profile.industries} onChange={(v) => set("industries", v)} />
      <TagInput id="certs" label="Certifications and registrations" values={profile.certifications}
        onChange={(v) => set("certifications", v)} />
      <TagInput id="licences" label="Driver's licences" values={profile.licences} onChange={(v) => set("licences", v)}
        placeholder="e.g. Code B" />
      {profile.education.length > 0 && (
        <div>
          <span className="label">Education</span>
          <ul className="space-y-1.5">
            {profile.education.map((ed, i) => (
              <li key={`${ed.qualification}-${i}`} className="flex items-start justify-between gap-2 rounded-lg bg-black/[0.03] px-3 py-2 text-sm">
                <span>
                  {ed.qualification}
                  {ed.institution && <span className="text-ink-faint"> · {ed.institution}</span>}
                  {ed.year_completed && <span className="text-ink-faint"> · {ed.year_completed}</span>}
                </span>
                <button type="button" className="text-ink-faint hover:text-ink-soft" aria-label={`Remove ${ed.qualification}`}
                  onClick={() => set("education", profile.education.filter((_, j) => j !== i))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <label htmlFor="summary" className="label">Summary</label>
        <textarea id="summary" rows={5} className="input" value={profile.profile_text}
          onChange={(e) => set("profile_text", e.target.value)} />
        <p className="mt-1 text-xs text-ink-faint">We use this to find jobs like your experience.</p>
      </div>
      <div className="flex gap-3">
        <button type="button" className="btn-secondary" onClick={onBack}>Upload a different CV</button>
        <button type="submit" className="btn-primary flex-1">Looks good</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Student path: age first; under-18s need a parent or guardian's consent (POPIA)
// ---------------------------------------------------------------------------

function AgeStep({ age, alreadyConsented, onBack, onNext }: {
  age: number | null;
  alreadyConsented: boolean;
  onBack: () => void;
  onNext: (age: number, guardian: Guardian | null) => void;
}) {
  const [value, setValue] = useState(age ? String(age) : "");
  const [guardian, setGuardian] = useState<Guardian>({ name: "", contact: "", consent: false });
  const [error, setError] = useState<string | null>(null);
  const n = Number(value);
  const minor = value !== "" && Number.isFinite(n) && n < 18;

  function next(e: FormEvent) {
    e.preventDefault();
    if (!Number.isInteger(n) || n < 13 || n > 80) {
      setError("Please enter your age in years.");
      return;
    }
    if (minor && !alreadyConsented && (!guardian.name.trim() || !guardian.contact.trim() || !guardian.consent)) {
      setError("A parent or guardian needs to fill in their details and give consent.");
      return;
    }
    onNext(n, minor && !alreadyConsented ? guardian : null);
  }

  return (
    <form onSubmit={next} className="space-y-5">
      <PageTitle title="How old are you?" subtitle="Some programmes have age limits, so this helps us show the right ones." />
      <div className="max-w-[10rem]">
        <label htmlFor="age" className="label">Age</label>
        <input id="age" type="number" inputMode="numeric" min={13} max={80} className="input" value={value}
          onChange={(e) => setValue(e.target.value)} />
      </div>

      {minor && !alreadyConsented && (
        <section className="card space-y-4 border-l-4 border-brand">
          <div>
            <h2 className="text-[17px] font-semibold text-ink">A parent or guardian needs to agree first</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Because you're under 18, the law (POPIA) says we need your parent or guardian's consent before we keep
              your details. Please ask them to fill this in with you.
            </p>
          </div>
          <div>
            <label htmlFor="gname" className="label">Parent or guardian's full name</label>
            <input id="gname" className="input" value={guardian.name} onChange={(e) => setGuardian({ ...guardian, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="gcontact" className="label">Their phone number or email</label>
            <input id="gcontact" className="input" value={guardian.contact}
              onChange={(e) => setGuardian({ ...guardian, contact: e.target.value })} />
          </div>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand" checked={guardian.consent}
              onChange={(e) => setGuardian({ ...guardian, consent: e.target.checked })} />
            <span>
              I am this learner's parent or guardian. I agree that Tumbo may keep their study details and contact them
              about bursaries, scholarships and programmes, as set out in the{" "}
              <Link to="/privacy" target="_blank" className="text-brand underline">privacy policy</Link>.
            </span>
          </label>
        </section>
      )}

      {error && <Alert>{error}</Alert>}
      <div className="flex gap-3">
        <button type="button" className="btn-secondary" onClick={onBack}>Back</button>
        <button type="submit" className="btn-primary flex-1">Continue</button>
      </div>
    </form>
  );
}

const LEVELS = [
  { value: "grade_11", label: "Grade 11" },
  { value: "grade_12", label: "Grade 12 (matric year)" },
  { value: "tvet", label: "TVET college" },
  { value: "university_1", label: "University, 1st year" },
  { value: "university_2", label: "University, 2nd year" },
  { value: "university_3", label: "University, 3rd year" },
  { value: "university_4", label: "University, 4th year or more" },
  { value: "graduate", label: "Graduate" },
  { value: "postgraduate", label: "Postgraduate study" },
];

function StudentStep({ student, onChange, onBack, onNext }: {
  student: StudentProfile;
  onChange: (s: StudentProfile) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof StudentProfile>(k: K, v: StudentProfile[K]) => onChange({ ...student, [k]: v });
  const subjects = student.subjects.length ? student.subjects : [{ subject: "", percent: null }];
  const setSubject = (i: number, patch: Partial<{ subject: string; percent: number | null }>) =>
    set("subjects", subjects.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!student.level) return setError("Please choose your current level.");
        if (!student.field_of_interest?.trim()) return setError("Please tell us what you'd like to study or do.");
        set("subjects", subjects.filter((s) => s.subject.trim()));
        onNext();
      }}
    >
      <PageTitle title="Your studies" subtitle="This helps us match bursaries and programmes to your level and marks." />
      <div>
        <label htmlFor="level" className="label">Where are you now?</label>
        <select id="level" className="input" value={student.level ?? ""} onChange={(e) => set("level", e.target.value || null)}>
          <option value="">Choose one</option>
          {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="field" className="label">What would you like to study or do?</label>
        <input id="field" className="input" placeholder="e.g. Electrical engineering, Accounting, Nursing"
          value={student.field_of_interest ?? ""} onChange={(e) => set("field_of_interest", e.target.value || null)} />
      </div>

      <fieldset>
        <legend className="label">Subjects and marks <span className="font-normal text-ink-faint">(latest results, optional)</span></legend>
        <div className="space-y-2">
          {subjects.map((s, i) => (
            <div key={i} className="flex gap-2">
              <input aria-label={`Subject ${i + 1}`} className="input flex-1" placeholder="Subject, e.g. Mathematics" value={s.subject}
                onChange={(e) => setSubject(i, { subject: e.target.value })} />
              <div className="relative w-24">
                <input aria-label={`Mark for subject ${i + 1}`} type="number" min={0} max={100} inputMode="numeric" className="input pr-7"
                  value={s.percent ?? ""} onChange={(e) => setSubject(i, { percent: e.target.value === "" ? null : Number(e.target.value) })} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint">%</span>
              </div>
            </div>
          ))}
        </div>
        {subjects.length < 10 && (
          <button type="button" className="btn-ghost mt-1 text-sm" onClick={() => set("subjects", [...subjects, { subject: "", percent: null }])}>
            Add a subject
          </button>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="avg" className="label">Average mark (optional)</label>
          <div className="relative">
            <input id="avg" type="number" min={0} max={100} inputMode="numeric" className="input pr-7" value={student.average_percent ?? ""}
              onChange={(e) => set("average_percent", e.target.value === "" ? null : Number(e.target.value))} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint">%</span>
          </div>
        </div>
        <div>
          <label htmlFor="sprov" className="label">Province</label>
          <select id="sprov" className="input" value={student.province ?? ""} onChange={(e) => set("province", e.target.value || null)}>
            <option value="">Choose</option>
            {PROVINCES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="inst" className="label">School, college or university (optional)</label>
        <input id="inst" className="input" value={student.institution ?? ""} onChange={(e) => set("institution", e.target.value || null)} />
      </div>

      {error && <Alert>{error}</Alert>}
      <div className="flex gap-3">
        <button type="button" className="btn-secondary" onClick={onBack}>Back</button>
        <button type="submit" className="btn-primary flex-1">Continue</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Preferences (both paths)
// ---------------------------------------------------------------------------

const INCOME_BANDS = [
  { value: "under_150k", label: "Under R150 000 a year" },
  { value: "150k_350k", label: "R150 000 – R350 000 a year" },
  { value: "350k_600k", label: "R350 000 – R600 000 a year" },
  { value: "over_600k", label: "More than R600 000 a year" },
];

function PreferencesStep({ prefs, isStudent, onChange, onBack, onSubmit }: {
  prefs: Preferences;
  isStudent: boolean;
  onChange: (p: Preferences) => void;
  onBack: () => void;
  onSubmit: (sensitive: Sensitive | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSensitive, setShowSensitive] = useState(false);
  const [sensitive, setSensitive] = useState<Sensitive>({ income_band: "", disability: "", other: "", consent: false });
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => onChange({ ...prefs, [key]: value });
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const types = prefs.opportunity_types ?? ALL_OPP_TYPES;
  const wantsJobs = types.includes("job");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (types.length === 0) return setError("Please choose at least one kind of opportunity.");
    if (!isStudent && prefs.target_roles.length === 0) return setError("Please add at least one role you'd like.");
    const sharing = sensitive.income_band || sensitive.disability.trim() || sensitive.other.trim();
    if (sharing && !sensitive.consent) return setError("Please tick the consent box to share the optional details, or clear them.");
    setBusy(true);
    setError(null);
    try {
      await onSubmit(sharing ? sensitive : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <PageTitle title="What are you looking for?" subtitle="We'll only show you opportunities that fit these." />

      <fieldset>
        <legend className="label">Kinds of opportunity</legend>
        <div className="flex flex-wrap gap-2">
          {OPP_TYPES.map((t) => (
            <button key={t.value} type="button" className="chip" aria-pressed={types.includes(t.value)}
              onClick={() => set("opportunity_types", toggle(types, t.value))}>
              {t.plural}
            </button>
          ))}
        </div>
      </fieldset>

      <TagInput id="roles" label={isStudent ? "Fields or roles you're interested in" : "Roles you'd like"} values={prefs.target_roles}
        onChange={(v) => set("target_roles", v)}
        hint={isStudent ? "Optional. We'll also use your field of study." : "We've suggested some from your CV. Add or remove as you like."}
        placeholder={isStudent ? "e.g. Engineering" : "e.g. Data Analyst"} />

      <fieldset>
        <legend className="label">Provinces</legend>
        <p className="-mt-0.5 mb-1.5 text-xs text-ink-faint">Leave all unticked to search the whole country. Bursaries are shown wherever you live.</p>
        <div className="grid grid-cols-2 gap-1.5">
          {PROVINCES.map((p) => (
            <label key={p} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={prefs.provinces.includes(p)}
                onChange={() => set("provinces", toggle(prefs.provinces, p))} />
              {p}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={prefs.remote_ok} onChange={(e) => set("remote_ok", e.target.checked)} />
        I'm open to remote opportunities anywhere
      </label>

      <section className="space-y-4 rounded-3xl bg-white/60 p-4">
        <p className="text-sm text-ink-soft">Many learnerships and internships have rules. These answers help us skip ones you can't apply for.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {!isStudent && (
            <div>
              <label htmlFor="page" className="label">Age (optional)</label>
              <input id="page" type="number" min={15} max={80} inputMode="numeric" className="input" value={prefs.age ?? ""}
                onChange={(e) => set("age", e.target.value ? Number(e.target.value) : null)} />
            </div>
          )}
          <div>
            <label htmlFor="cit" className="label">Citizenship</label>
            <select id="cit" className="input" value={prefs.citizenship ?? ""}
              onChange={(e) => set("citizenship", (e.target.value || null) as Preferences["citizenship"])}>
              <option value="">Prefer not to say</option>
              <option value="sa_citizen">South African citizen</option>
              <option value="permanent_resident">Permanent resident</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label htmlFor="unemp" className="label">Currently employed?</label>
            <select id="unemp" className="input" value={prefs.unemployed === null || prefs.unemployed === undefined ? "" : prefs.unemployed ? "no" : "yes"}
              onChange={(e) => set("unemployed", e.target.value === "" ? null : e.target.value === "no")}>
              <option value="">Prefer not to say</option>
              <option value="no">No, I'm not working</option>
              <option value="yes">Yes, I'm working</option>
            </select>
          </div>
        </div>
      </section>

      {wantsJobs && (
        <>
          <div>
            <label htmlFor="salary" className="label">Minimum monthly salary for jobs (ZAR, optional)</label>
            <div className="flex items-center gap-2">
              <span className="text-ink-faint">R</span>
              <input id="salary" type="number" inputMode="numeric" min={0} step={500} className="input" value={prefs.min_salary_zar ?? ""}
                onChange={(e) => set("min_salary_zar", e.target.value ? Number(e.target.value) : null)} />
            </div>
            <p className="mt-1 text-xs text-ink-faint">Jobs that don't state a salary are still included.</p>
          </div>
          <fieldset>
            <legend className="label">Job types</legend>
            <div className="flex flex-wrap gap-3">
              {JOB_TYPES.map((t) => (
                <label key={t.value} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-brand" checked={prefs.job_types.includes(t.value)}
                    onChange={() => set("job_types", toggle(prefs.job_types, t.value))} />
                  {t.label}
                </label>
              ))}
            </div>
          </fieldset>
          {!isStudent && (
            <div>
              <label htmlFor="aim" className="label">Level you're aiming for</label>
              <select id="aim" className="input" value={prefs.aiming_seniority ?? ""}
                onChange={(e) => set("aiming_seniority", (e.target.value || null) as Seniority | null)}>
                <option value="">Same as now</option>
                {SENIORITY.map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            </div>
          )}
        </>
      )}

      <section className="rounded-3xl border border-dashed border-black/15 p-4">
        <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setShowSensitive(!showSensitive)}
          aria-expanded={showSensitive}>
          <span>
            <span className="block text-[15px] font-medium text-ink">Optional: more about you</span>
            <span className="block text-sm text-ink-soft">Some bursaries have income rules. Share only if you want to.</span>
          </span>
          <Icon name="chevronRight" className={`h-5 w-5 text-ink-faint transition ${showSensitive ? "rotate-90" : ""}`} />
        </button>
        {showSensitive && (
          <div className="mt-4 space-y-4">
            <Optional>
              <label htmlFor="income" className="label">Household income (optional)</label>
              <select id="income" className="input" value={sensitive.income_band}
                onChange={(e) => setSensitive({ ...sensitive, income_band: e.target.value })}>
                <option value="">Prefer not to say</option>
                {INCOME_BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
            </Optional>
            <Optional>
              <label htmlFor="dis" className="label">Disability (optional)</label>
              <input id="dis" className="input" value={sensitive.disability} placeholder="Only if you'd like us to know"
                onChange={(e) => setSensitive({ ...sensitive, disability: e.target.value })} />
            </Optional>
            <Optional>
              <label htmlFor="other" className="label">Anything else you'd like to share (optional)</label>
              <textarea id="other" rows={2} className="input" value={sensitive.other}
                onChange={(e) => setSensitive({ ...sensitive, other: e.target.value })} />
            </Optional>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand" checked={sensitive.consent}
                onChange={(e) => setSensitive({ ...sensitive, consent: e.target.checked })} />
              <span>
                I choose to share these details. Tumbo will use household income only to skip bursaries I don't qualify
                for. These details are never used to rank me and never sent to our AI. I can remove them in Settings.
              </span>
            </label>
          </div>
        )}
      </section>

      {error && <Alert>{error}</Alert>}
      <div className="flex gap-3">
        <button type="button" className="btn-secondary" onClick={onBack} disabled={busy}>Back</button>
        <button type="submit" className="btn-primary flex-1" disabled={busy}>{busy ? "Saving..." : "Find my matches"}</button>
      </div>
    </form>
  );
}

function Optional({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
}
