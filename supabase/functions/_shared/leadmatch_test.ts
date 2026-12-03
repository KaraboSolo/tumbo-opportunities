// deno test supabase/functions/_shared/leadmatch_test.ts
// Verification test cases from the bursaries task (section 14) plus the matching basics.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bestMatch, compareClaims, findOrg, type Org, sameOrg, titleSimilarity, trustScore } from "./leadmatch.ts";

const orgs: Org[] = [
  { id: 1, name: "Department of Basic Education", aliases: ["DBE", "Funza Lushaka"], official_domains: ["education.gov.za", "funzalushaka.doe.gov.za"], apply_domains: [], careers_urls: [] },
  { id: 2, name: "Commonwealth Scholarship Commission in the UK", aliases: ["CSC", "Commonwealth Scholarships"], official_domains: ["cscuk.fcdo.gov.uk"], apply_domains: [], careers_urls: [] },
  { id: 3, name: "Mandela Rhodes Foundation", aliases: [], official_domains: ["mandelarhodes.org"], apply_domains: [], careers_urls: [] },
];

Deno.test("Funza Lushaka: official dates win, the returning-bursar date is an explained conflict", () => {
  const official = {
    title: "Funza Lushaka Bursary", organisation: "Department of Basic Education", intake_year: 2027,
    opens_date: "2026-10-01", closing_date: "2027-01-31",
    closing_date_text: "New applicants close 31 January 2027; returning bursars must reapply by 30 November 2026.",
    apply_url: "https://www.eservices.gov.za/", official_url: "https://www.funzalushaka.doe.gov.za/",
  };
  // A third party that quotes the returning-bursar deadline as "the" closing date.
  const lead = {
    title: "Funza Lushaka Bursary Programme 2027", organisation_guess: "Department of Basic Education",
    claimed: { closing_date: "30 November 2026", closing_date_iso: "2026-11-30", intake_year: 2027 },
    official_url_candidates: ["https://www.funzalushaka.doe.gov.za/"],
  };
  assert(bestMatch({ title: lead.title, organisation: lead.organisation_guess, intake_year: 2027 }, [official], orgs));
  const c = compareClaims(lead, official);
  assertEquals(c.conflicts.closing_date, ["2026-11-30", "2027-01-31"]);
  assertEquals(c.explained, ["closing_date"]);
  // A different intake year on a third party is logged as a conflict too.
  const old = compareClaims({ ...lead, claimed: { intake_year: 2026 } }, official);
  assertEquals(old.conflicts.intake_year, [2026, 2027]);
});

Deno.test("Mandela Rhodes: an application deadline in 2027 for the 2028 cohort is not the 2027 cohort", () => {
  const cohort2028 = { title: "Mandela Rhodes Scholarship", organisation: "Mandela Rhodes Foundation", intake_year: 2028, closing_date: "2027-04-14" };
  const cohort2027 = { title: "Mandela Rhodes Scholarship", organisation: "Mandela Rhodes Foundation", intake_year: 2027, closing_date: "2026-04-14" };
  // A lead that says "2028 cohort" finds the 2028 record, never the 2027 one.
  assertEquals(bestMatch({ title: "Mandela Rhodes Scholarship 2028", organisation: "The Mandela Rhodes Foundation", intake_year: 2028 }, [cohort2027, cohort2028], orgs), cohort2028);
  // A lead that calls it "2027" (the application year) is not merged into the 2028 cohort by title alone...
  assertEquals(bestMatch({ title: "Mandela Rhodes Scholarship 2027", organisation: "Mandela Rhodes Foundation", intake_year: 2027 }, [cohort2028], orgs), null);
  // ...and when it is compared with the official 2028 record, the year shows as a conflict.
  const c = compareClaims({ claimed: { intake_year: 2027, closing_date_iso: "2027-04-14" } }, cohort2028);
  assertEquals(c.conflicts.intake_year, [2027, 2028]);
  assertEquals(c.conflicts.closing_date, undefined);
});

Deno.test("Commonwealth: Master's and Shared Scholarships stay separate", () => {
  const masters = { title: "Commonwealth Master's Scholarships", organisation: "Commonwealth Scholarship Commission in the UK", closing_date: "2026-10-20", intake_year: 2027 };
  const shared = { title: "Commonwealth Shared Scholarships", organisation: "Commonwealth Scholarship Commission in the UK", closing_date: "2026-12-08", intake_year: 2027 };
  const rows = [masters, shared];
  assertEquals(bestMatch({ title: "Commonwealth Shared Scholarships 2027", organisation: "CSC", intake_year: 2027 }, rows, orgs), shared);
  assertEquals(bestMatch({ title: "Commonwealth Master's Scholarship 2027/28", organisation: "Commonwealth Scholarship Commission", intake_year: 2027 }, rows, orgs), masters);
  // Titles that share most words still never merge across schemes.
  assertEquals(bestMatch({ title: "Commonwealth Shared Scholarships", organisation: "CSC" }, [masters], orgs), null);
  assert(titleSimilarity(masters.title, shared.title, masters.organisation, shared.organisation) < 0.5);
});

Deno.test("a generic title never confirms a named programme", () => {
  const generic = { title: "Scholarship for Students", organisation: "DAAD" };
  assertEquals(bestMatch({ title: "Helmut-Schmidt Programme", organisation: "DAAD" }, [generic], []), null);
  // Two generic titles from one funder are still the same thing.
  assert(bestMatch({ title: "Sasol Bursary 2027", organisation: "Sasol" }, [{ title: "Sasol Bursary Programme", organisation: "Sasol Limited" }], []));
});

Deno.test("organisations: aliases, acronyms and contained names", () => {
  assertEquals(findOrg("DBE", orgs)?.id, 1);
  assertEquals(findOrg("The Mandela Rhodes Foundation", orgs)?.id, 3);
  assert(sameOrg("SAWS", "South African Weather Service", orgs));
  assert(sameOrg("Sasol", "Sasol Limited", orgs));
  assert(!sameOrg("Sasol", "Eskom", orgs));
  assert(!sameOrg("DAAD", "KAAD", orgs));
  // A shared generic word, or an extra distinctive word, is a different organisation.
  assert(!sameOrg("Citrus Academy", "African Academy", []));
  assert(!sameOrg("P.E.O. International", "Rotary International", []));
  assert(!sameOrg("Mandela Rhodes Foundation", "Rhodes Trust", []));
  assert(!sameOrg("Cambridge Trust", "Gates Cambridge Trust", []));
  assert(!sameOrg("Old Mutual Imfundo Trust", "Old Mutual", []));
  assert(sameOrg("Mandela Rhodes Foundation", "The Mandela Rhodes Foundation Trust", []));
  assert(sameOrg("Allan Gray Orbis Foundation", "Allan Gray Orbis", []));
});

Deno.test("trust score", () => {
  assertEquals(trustScore({ onOfficialDomain: true, registryAgrees: false, agreeingThirdParties: 0, unexplainedConflicts: 0, scam: false }), 0.8);
  assertEquals(trustScore({ onOfficialDomain: true, registryAgrees: true, agreeingThirdParties: 2, unexplainedConflicts: 0, scam: false }), 1);
  assertEquals(trustScore({ onOfficialDomain: false, registryAgrees: false, agreeingThirdParties: 0, unexplainedConflicts: 1, scam: false }), 0.4);
});
