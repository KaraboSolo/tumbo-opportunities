// What the AI features may know about a user and an opportunity.
// The candidate's name, email and phone never go to a model: prompts use tokens that are
// filled in after the model answers.
import { adminClient, HttpError } from "./http.ts";

export const clip = (s: unknown, max: number) => (typeof s === "string" ? s.slice(0, max) : null);

export interface Contact {
  full_name: string;
  email: string;
  phone: string;
  place: string;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Takes the person's name, email and phone number out of free text before a model sees it. */
export function scrub(text: string, c: Contact): string {
  let out = text;
  if (c.email) out = out.replace(new RegExp(esc(c.email), "gi"), "{{email}}");
  out = out.replace(/(\+27|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/g, "{{phone}}");
  const names = c.full_name.split(/\s+/).filter((n) => n.length >= 3).sort((a, b) => b.length - a.length);
  if (c.full_name) out = out.replace(new RegExp(esc(c.full_name), "gi"), "{{full_name}}");
  for (const n of names) out = out.replace(new RegExp(`\\b${esc(n)}\\b`, "gi"), "{{full_name}}");
  return out.replace(/\{\{full_name\}\}(\s+\{\{full_name\}\})+/g, "{{full_name}}");
}

export async function loadCandidate(userId: string) {
  const { data: p } = await adminClient().from("profiles")
    .select("full_name, contact_email, whatsapp_number, parsed_profile, preferences").eq("id", userId).maybeSingle();
  if (!p) throw new HttpError(400, "Finish setting up your profile first.");
  const pp = (p.parsed_profile ?? {}) as Record<string, unknown>;
  const prefs = (p.preferences ?? {}) as Record<string, unknown>;
  const phone = typeof p.whatsapp_number === "string" ? p.whatsapp_number.replace(/^\+27/, "0") : "";
  const contact: Contact = {
    full_name: String(p.full_name ?? pp.full_name ?? "").trim(),
    email: String(p.contact_email ?? ""),
    phone,
    place: [(pp.location as { city?: string })?.city, (pp.location as { province?: string })?.province].filter(Boolean).join(", "),
  };
  const candidate = {
    headline: pp.headline ?? null,
    location: pp.location ?? null,
    education: pp.education ?? [],
    certifications: pp.certifications ?? [],
    skills: pp.skills ?? [],
    tools: pp.tools ?? [],
    soft_skills: pp.soft_skills ?? [],
    industries: pp.industries ?? [],
    licences: pp.licences ?? [],
    languages: pp.languages ?? [],
    job_titles_held: pp.job_titles_held ?? [],
    total_years_experience: pp.total_years_experience ?? null,
    summary: typeof pp.profile_text === "string" ? scrub(pp.profile_text, contact).slice(0, 2500) : null,
    student: pp.student ?? null,
    age: prefs.age ?? (pp.student as Record<string, unknown> | undefined)?.age ?? null,
    provinces: prefs.provinces ?? [],
    interests: prefs.target_roles ?? [],
  };
  return { candidate, contact };
}

export function fillTokens(text: string, c: Contact): string {
  const parts = c.full_name.split(/\s+/).filter(Boolean);
  const map: Record<string, string> = {
    full_name: c.full_name || "[your full name]",
    first_name: parts[0] ?? "[your first name]",
    surname: parts.length > 1 ? parts[parts.length - 1] : "[your surname]",
    email: c.email || "[your email]",
    phone: c.phone || "[your phone number]",
  };
  return text.replace(/\{\{\s*(full_name|first_name|surname|email|phone)\s*\}\}/g, (_, k) => map[k]);
}

const OPP_COLUMNS =
  "id, type, title, organisation, description, requirements_text, eligibility, how_to_apply, apply_url, apply_email, " +
  "source_url, closing_date, closing_date_text, intake_year, coverage, funding_text, stipend_text, field_of_study_text, " +
  "degree_level, host_country, host_institution, work_back_obligation, location_display, contract_type, contract_time, " +
  "category_label, review_status, duplicate_of, withdrawn";

export type Opp = Record<string, unknown> & { id: number; type: string; title: string; organisation: string | null };

/** A listing the user can see, following duplicates to the kept copy. Accepts a match id too. */
export async function resolveOpportunity(userId: string, body: Record<string, unknown>): Promise<Opp> {
  const db = adminClient();
  let id = Number(body.opportunity_id);
  if (body.match_id) {
    const { data } = await db.from("matches").select("job_id").eq("id", Number(body.match_id)).eq("user_id", userId).maybeSingle();
    if (!data) throw new HttpError(404, "We could not find that match.");
    id = data.job_id;
  }
  if (!Number.isFinite(id)) throw new HttpError(400, "Choose an opportunity first.");
  for (let hop = 0; hop < 3; hop++) {
    const { data } = await db.from("opportunities").select(OPP_COLUMNS).eq("id", id).maybeSingle();
    const o = data as Opp | null;
    if (!o || !["approved", "auto_approved"].includes(String(o.review_status))) throw new HttpError(404, "This opportunity is no longer available.");
    if (o.duplicate_of) {
      id = Number(o.duplicate_of);
      continue;
    }
    return o;
  }
  throw new HttpError(404, "This opportunity is no longer available.");
}

/** The opportunity as the model sees it. Listing text is untrusted data. */
export function oppForModel(o: Opp) {
  return {
    title: o.title, organisation: o.organisation, type: o.type, location: o.location_display,
    description: clip(o.description, 4000), requirements: clip(o.requirements_text, 2000), eligibility: o.eligibility,
    how_to_apply: clip(o.how_to_apply, 1500), closes: o.closing_date, intake_year: o.intake_year, covers: o.coverage,
    funding: clip(o.funding_text, 500), stipend: clip(o.stipend_text, 300), field_of_study: o.field_of_study_text,
    degree_level: o.degree_level, host_institution: o.host_institution, work_back: o.work_back_obligation,
    contract: [o.contract_type, o.contract_time].filter(Boolean).join(", ") || null, category: o.category_label,
  };
}

/** Answers the user gave in Help me apply, when they used it for this opportunity. */
export async function packFacts(userId: string, opportunityId: number): Promise<string> {
  const { data } = await adminClient().from("application_packs").select("plan, facts")
    .eq("user_id", userId).eq("opportunity_id", opportunityId).maybeSingle();
  if (!data) return "";
  const questions = (data.plan?.questions ?? []) as { id: string; question: string }[];
  const facts = (data.facts ?? {}) as Record<string, string>;
  return questions.filter((q) => facts[q.id]).map((q) => `${q.question}\n${facts[q.id]}`).join("\n\n");
}

export async function settingOn(key: string): Promise<boolean> {
  const { data } = await adminClient().from("app_settings").select("value").eq("key", key).maybeSingle();
  return data?.value !== false;
}
