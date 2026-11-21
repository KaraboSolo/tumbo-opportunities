export type Seniority = "entry" | "junior" | "mid" | "senior" | "lead" | "executive";
export const SENIORITY: Seniority[] = ["entry", "junior", "mid", "senior", "lead", "executive"];

export type OnboardingStatus = "new" | "cv_uploaded" | "profile_ready" | "matching" | "matched" | "error";

export interface Education {
  qualification: string;
  institution: string | null;
  year_completed: number | null;
  nqf_level: number | null;
}

export interface ParsedProfile {
  is_cv: boolean;
  full_name: string | null;
  headline: string | null;
  location: { city: string | null; province: string | null };
  total_years_experience: number;
  experience_confidence: "high" | "medium" | "low";
  seniority_level: Seniority;
  skills: string[];
  tools: string[];
  soft_skills: string[];
  job_titles_held: string[];
  industries: string[];
  education: Education[];
  certifications: string[];
  licences: string[];
  languages: string[];
  suggested_target_roles: string[];
  profile_text: string;
}

export interface Preferences {
  target_roles: string[];
  provinces: string[];
  cities: string[];
  remote_ok: boolean;
  min_salary_zar: number | null;
  job_types: string[];
  aiming_seniority: Seniority | null;
  opportunity_types?: OppType[];
  age?: number | null;
  citizenship?: "sa_citizen" | "permanent_resident" | "other" | null;
  unemployed?: boolean | null;
}

export interface StudentProfile {
  level: string | null;
  subjects: { subject: string; percent: number | null }[];
  average_percent: number | null;
  field_of_interest: string | null;
  institution: string | null;
  province: string | null;
  age: number | null;
}

export interface Profile {
  id: string;
  full_name: string | null;
  contact_email: string | null;
  contact_email_verified_at: string | null;
  whatsapp_number: string | null;
  notify_email: boolean;
  notify_whatsapp: boolean;
  cv_path: string | null;
  parsed_profile: (ParsedProfile & { student?: StudentProfile | null }) | { is_cv: false; student: StudentProfile } | null;
  preferences: Partial<Preferences>;
  onboarding_status: OnboardingStatus;
  last_matched_at: string | null;
  notifications_paused: boolean;
  guardian_consent_at: string | null;
  sensitive_consent_at: string | null;
  awaiting_ai: boolean;
}

/** A row of the my_matches view. There is deliberately no score. */
export interface Match {
  id: number;
  reason: string;
  viewed_at: string | null;
  created_at: string;
  type: OppType;
  title: string;
  organisation: string | null;
  location_display: string | null;
  salary_min_monthly: number | null;
  salary_max_monthly: number | null;
  salary_is_predicted: boolean;
  stipend_text: string | null;
  funding_text: string | null;
  work_back_obligation: string | null;
  contract_type: string | null;
  contract_time: string | null;
  apply_url: string | null;
  apply_email: string | null;
  how_to_apply: string | null;
  source_url: string | null;
  source_name: string | null;
  last_checked_at: string | null;
  closing_date: string | null;
  closing_date_text: string | null;
  intake_year: number | null;
  posted_at: string | null;
  status: OppStatus;
  days_left: number | null;
}

// ---------------------------------------------------------------------------
// Opportunity types and status (addendum sections 1 and 7)
// ---------------------------------------------------------------------------

export type OppType = "job" | "learnership" | "internship" | "apprenticeship" | "bursary" | "scholarship";
export type OppStatus = "open" | "closing_soon" | "expired" | "unknown" | "withdrawn";

export const OPP_TYPES: { value: OppType; label: string; plural: string }[] = [
  { value: "job", label: "Job", plural: "Jobs" },
  { value: "learnership", label: "Learnership", plural: "Learnerships" },
  { value: "internship", label: "Internship", plural: "Internships" },
  { value: "apprenticeship", label: "Apprenticeship", plural: "Apprenticeships" },
  { value: "bursary", label: "Bursary", plural: "Bursaries" },
  { value: "scholarship", label: "Scholarship", plural: "Scholarships" },
];
export const ALL_OPP_TYPES = OPP_TYPES.map((t) => t.value);
export const typeLabel = (t: string) => OPP_TYPES.find((x) => x.value === t)?.label ?? "Opportunity";

/** Programmes that usually come back each year. */
export const RECURRING_TYPES: OppType[] = ["bursary", "scholarship", "learnership", "apprenticeship"];

/** Open and closing soon first (soonest first), then unknown, then expired (most recently closed first). */
export function byStatus<T extends { status: OppStatus; closing_date: string | null }>(a: T, b: T): number {
  const rank = (s: OppStatus) => (s === "open" || s === "closing_soon" ? 0 : s === "unknown" ? 1 : 2);
  const r = rank(a.status) - rank(b.status);
  if (r !== 0) return r;
  if (rank(a.status) === 0) return (a.closing_date ?? "").localeCompare(b.closing_date ?? "");
  if (rank(a.status) === 2) return (b.closing_date ?? "").localeCompare(a.closing_date ?? "");
  return 0;
}

/** Salary for jobs, stipend for programmes, cover for funding. */
export function moneyLine(m: Pick<Match, "type" | "salary_min_monthly" | "salary_max_monthly" | "salary_is_predicted" | "stipend_text" | "funding_text">) {
  if (m.type === "job") return formatSalary(m);
  if (m.type === "bursary" || m.type === "scholarship") return m.funding_text;
  return m.stipend_text;
}

export const PROVINCES = [
  "Eastern Cape",
  "Free State",
  "Gauteng",
  "KwaZulu-Natal",
  "Limpopo",
  "Mpumalanga",
  "North West",
  "Northern Cape",
  "Western Cape",
];

export const JOB_TYPES = [
  { value: "full_time", label: "Full time" },
  { value: "part_time", label: "Part time" },
  { value: "permanent", label: "Permanent" },
  { value: "contract", label: "Contract" },
];

export const PROFILE_FIELDS =
  "id, full_name, contact_email, contact_email_verified_at, whatsapp_number, notify_email, notify_whatsapp, cv_path, parsed_profile, preferences, onboarding_status, last_matched_at, notifications_paused, guardian_consent_at, sensitive_consent_at, awaiting_ai";

/** Where a signed-in user belongs, based on onboarding progress. */
export function homeFor(status: OnboardingStatus | undefined): string {
  switch (status) {
    case "matched":
      return "/matches";
    case "matching":
    case "error":
      return "/matching";
    default:
      return "/onboarding";
  }
}

export const isValidWhatsApp = (n: string) => /^\+[1-9][0-9]{7,14}$/.test(n);

/** Accepts 082 123 4567 or +27 82 123 4567 and returns +27821234567. */
export function normaliseSaNumber(input: string): string {
  const digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("0") && digits.length === 10) return `+27${digits.slice(1)}`;
  if (digits.startsWith("27") && digits.length === 11) return `+${digits}`;
  return digits;
}

export function formatSalary(m: Pick<Match, "salary_min_monthly" | "salary_max_monthly" | "salary_is_predicted">) {
  const fmt = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;
  const { salary_min_monthly: lo, salary_max_monthly: hi } = m;
  if (!lo && !hi) return null;
  const range = lo && hi && lo !== hi ? `${fmt(lo)} – ${fmt(hi)}` : fmt((lo ?? hi)!);
  return `${range} per month${m.salary_is_predicted ? " (estimate)" : ""}`;
}
