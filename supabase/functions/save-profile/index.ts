// Saves the user's reviewed profile and preferences, then embeds the profile.
// Body: { parsed_profile, preferences }
import { adminClient, HttpError, isAiPaused, json, requireUser, serve } from "../_shared/http.ts";
import { embedTexts, toVector } from "../_shared/gemini.ts";
import {
  type Education,
  type ParsedProfile,
  type Preferences,
  profileEmbeddingText,
  SENIORITY,
  type Seniority,
  type StudentProfile,
} from "../_shared/prompts.ts";

// Clean user-edited input: trim, dedupe, bound sizes.
const text = (v: unknown, max = 200): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

const list = (v: unknown, maxItems = 40, maxLen = 80): string[] => {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of v) {
    const s = text(item, maxLen);
    if (s && !seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase());
      out.push(s);
    }
  }
  return out.slice(0, maxItems);
};

const seniority = (v: unknown): Seniority | null =>
  (SENIORITY as readonly string[]).includes(v as string) ? (v as Seniority) : null;

const intOrNull = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.round(Number(v)) : null);

function cleanProfile(p: Record<string, unknown>): ParsedProfile {
  const loc = (p.location ?? {}) as Record<string, unknown>;
  const years = Number(p.total_years_experience);
  return {
    is_cv: true,
    full_name: text(p.full_name),
    headline: text(p.headline),
    location: { city: text(loc.city, 80), province: text(loc.province, 80) },
    total_years_experience: Number.isFinite(years) ? Math.min(Math.max(years, 0), 60) : 0,
    experience_confidence: ["high", "medium", "low"].includes(p.experience_confidence as string)
      ? (p.experience_confidence as ParsedProfile["experience_confidence"])
      : "medium",
    seniority_level: seniority(p.seniority_level) ?? "entry",
    skills: list(p.skills),
    tools: list(p.tools),
    soft_skills: list(p.soft_skills),
    job_titles_held: list(p.job_titles_held),
    industries: list(p.industries),
    education: (Array.isArray(p.education) ? p.education : []).slice(0, 15).flatMap((e: Record<string, unknown>) => {
      const qualification = text(e?.qualification);
      return qualification
        ? [{
          qualification,
          institution: text(e.institution),
          year_completed: intOrNull(e.year_completed),
          nqf_level: intOrNull(e.nqf_level),
        } satisfies Education]
        : [];
    }),
    certifications: list(p.certifications),
    licences: list(p.licences, 10),
    languages: list(p.languages, 15),
    suggested_target_roles: list(p.suggested_target_roles, 6),
    profile_text: text(p.profile_text, 1500) ?? "",
  };
}

const JOB_TYPES = ["full_time", "part_time", "permanent", "contract"];

function cleanPreferences(p: Record<string, unknown>): Preferences {
  const salary = Number(p.min_salary_zar);
  return {
    target_roles: list(p.target_roles, 10),
    provinces: list(p.provinces, 9),
    cities: list(p.cities, 10),
    remote_ok: p.remote_ok === true,
    min_salary_zar: Number.isFinite(salary) && salary > 0 ? Math.round(salary) : null,
    job_types: list(p.job_types, 4).filter((t) => JOB_TYPES.includes(t)),
    aiming_seniority: seniority(p.aiming_seniority),
    opportunity_types: (() => {
      const t = list(p.opportunity_types, 6).filter((x) => OPP_TYPES.includes(x));
      return t.length ? t : OPP_TYPES;
    })(),
    age: intOrNull(p.age),
    citizenship: ["sa_citizen", "permanent_resident", "other"].includes(p.citizenship as string)
      ? (p.citizenship as Preferences["citizenship"])
      : null,
    unemployed: typeof p.unemployed === "boolean" ? p.unemployed : null,
  };
}

const OPP_TYPES = ["job", "learnership", "internship", "apprenticeship", "bursary", "scholarship"];
const STUDENT_LEVELS = [
  "grade_11", "grade_12", "tvet", "university_1", "university_2", "university_3", "university_4", "postgraduate", "graduate",
];

function cleanStudent(v: unknown): StudentProfile | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const pct = (x: unknown) => {
    const n = Number(x);
    return x !== null && x !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
  };
  return {
    level: STUDENT_LEVELS.includes(s.level as string) ? (s.level as string) : null,
    subjects: (Array.isArray(s.subjects) ? s.subjects : []).slice(0, 12).flatMap((x: Record<string, unknown>) => {
      const subject = text(x?.subject, 60);
      return subject ? [{ subject, percent: pct(x.percent) }] : [];
    }),
    average_percent: pct(s.average_percent),
    field_of_interest: text(s.field_of_interest, 120),
    institution: text(s.institution, 120),
    province: text(s.province, 40),
    age: intOrNull(s.age),
  };
}

// Education rank used by the hard filters (see education_rank() in SQL).
const LEVEL_RANK: Record<string, number> = {
  grade_11: 2, grade_12: 3, tvet: 5, university_1: 4, university_2: 4, university_3: 4, university_4: 4,
  graduate: 7, postgraduate: 8,
};
const STUDY_LEVEL: Record<string, string> = {
  grade_11: "first_year", grade_12: "first_year", tvet: "tvet", university_1: "undergraduate",
  university_2: "undergraduate", university_3: "undergraduate", university_4: "undergraduate",
  graduate: "postgraduate", postgraduate: "postgraduate",
};
const INCOME_BANDS: Record<string, number> = {
  under_150k: 150000, "150k_350k": 350000, "350k_600k": 600000, over_600k: 2000000,
};

function educationFromCv(p: ParsedProfile | null): number | null {
  if (!p?.education?.length) return null;
  let best: number | null = null;
  for (const e of p.education) {
    let rank = e.nqf_level && e.nqf_level >= 4 ? Math.min(e.nqf_level, 10) : null;
    const q = e.qualification.toLowerCase();
    if (!rank && /matric|grade 12|nsc|senior certificate/.test(q)) rank = 4;
    if (!rank && /diploma/.test(q)) rank = 6;
    if (!rank && /honours/.test(q)) rank = 8;
    if (!rank && /master/.test(q)) rank = 9;
    if (!rank && /doctor|phd/.test(q)) rank = 10;
    if (!rank && /degree|bachelor|b.?com|b.?sc|b.?a/.test(q)) rank = 7;
    if (rank && (best === null || rank > best)) best = rank;
  }
  return best;
}

/** Facts the SQL hard filters compare with each opportunity's eligibility. */
function matchFacts(p: ParsedProfile | null, prefs: Preferences, student: StudentProfile | null, incomeBand: string | null) {
  const cvRank = educationFromCv(p);
  const studentRank = student?.level ? LEVEL_RANK[student.level] ?? null : null;
  const marks = Object.fromEntries((student?.subjects ?? []).filter((x) => x.percent !== null).map((x) => [x.subject, x.percent]));
  return {
    age: student?.age ?? prefs.age ?? null,
    education_rank: Math.max(cvRank ?? 0, studentRank ?? 0) || null,
    aggregate_percent: student?.average_percent ?? null,
    ...(Object.keys(marks).length ? { marks } : {}),
    study_level: student?.level ? STUDY_LEVEL[student.level] ?? null : null,
    citizenship: prefs.citizenship ?? null,
    unemployed: prefs.unemployed ?? null,
    income_per_year: incomeBand ? INCOME_BANDS[incomeBand] ?? null : null,
  };
}

serve(async (req) => {
  const userId = await requireUser(req);
  const body = await req.json().catch(() => ({}));
  const db = adminClient();

  // Settings: remove the optional sensitive details and stop using income in filters.
  if (body.remove_sensitive === true) {
    const { data: p } = await db.from("profiles").select("match_facts").eq("id", userId).single();
    const { error } = await db.from("profiles").update({
      sensitive_info: null,
      sensitive_consent_at: null,
      match_facts: { ...(p?.match_facts ?? {}), income_per_year: null },
    }).eq("id", userId);
    if (error) throw error;
    return json({ ok: true });
  }

  const hasCv = body.parsed_profile && typeof body.parsed_profile === "object" && body.parsed_profile.is_cv !== false;
  const cv = hasCv ? cleanProfile(body.parsed_profile) : null;
  const student = cleanStudent(body.student);
  if (!cv && !student) throw new HttpError(400, "Please upload your CV or fill in your student details.");

  const preferences = cleanPreferences(body.preferences ?? {});
  if (preferences.target_roles.length === 0 && !student?.field_of_interest) {
    throw new HttpError(400, "Please add at least one role or field you're interested in.");
  }

  const { data: current, error: currentError } = await db
    .from("profiles")
    .select("onboarding_status, guardian_consent_at, parsed_profile")
    .eq("id", userId)
    .single();
  if (currentError) throw currentError;

  // POPIA: under-18s need a parent or guardian's consent before we keep their details.
  const age = student?.age ?? preferences.age ?? null;
  const guardian = body.guardian && typeof body.guardian === "object" ? body.guardian : null;
  const guardianPatch: Record<string, unknown> = {};
  if (age !== null && age < 18 && !current.guardian_consent_at) {
    if (!guardian || guardian.consent !== true || !text(guardian.name) || !text(guardian.contact)) {
      throw new HttpError(400, "Because you're under 18, a parent or guardian needs to give consent first.");
    }
    guardianPatch.guardian_consent_at = new Date().toISOString();
    guardianPatch.guardian_name = text(guardian.name);
    guardianPatch.guardian_contact = text(guardian.contact);
  }

  // Optional, sensitive and clearly marked so. Kept apart and never sent to Gemini.
  const sensitive = body.sensitive && typeof body.sensitive === "object" ? body.sensitive : null;
  if (sensitive && sensitive.consent !== true) {
    throw new HttpError(400, "Please tick the consent box to share the optional details, or leave them empty.");
  }
  const incomeBand = sensitive && Object.keys(INCOME_BANDS).includes(sensitive.income_band) ? sensitive.income_band : null;
  const sensitivePatch = sensitive
    ? {
      sensitive_info: {
        income_band: incomeBand,
        disability: text(sensitive.disability, 300),
        other: text(sensitive.other, 500),
      },
      sensitive_consent_at: new Date().toISOString(),
    }
    : {};

  // Keep an existing CV profile when only student details are updated, and vice versa.
  const previous = (current.parsed_profile ?? {}) as Record<string, unknown>;
  const parsedProfile: Record<string, unknown> = cv
    ? { ...cv, ...(student ? { student } : previous.student ? { student: previous.student } : {}) }
    : previous.is_cv
    ? { ...previous, student }
    : { is_cv: false, student };
  const cvForText = parsedProfile.is_cv ? (parsedProfile as unknown as ParsedProfile) : null;
  const studentForText = (parsedProfile.student as StudentProfile | null | undefined) ?? null;

  // While AI is paused the profile is saved without an embedding and waits for resume-ai.
  const paused = await isAiPaused();
  const vector = paused ? null : (await embedTexts(
    [profileEmbeddingText(cvForText, preferences, studentForText)],
    "RETRIEVAL_QUERY",
    "save-profile",
    userId,
  ))[0];

  const { error } = await db
    .from("profiles")
    .update({
      parsed_profile: parsedProfile,
      preferences,
      ...(vector ? { embedding: toVector(vector) } : {}),
      awaiting_ai: paused,
      match_facts: matchFacts(cvForText, preferences, studentForText, incomeBand),
      ...guardianPatch,
      ...sensitivePatch,
      // Student-only users never pass through parse-cv.
      ...(["new", "cv_uploaded", "error"].includes(current.onboarding_status) ? { onboarding_status: "profile_ready" } : {}),
    })
    .eq("id", userId);
  if (error) throw error;

  return json({ ok: true, paused });
});
