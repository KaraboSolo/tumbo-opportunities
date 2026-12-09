// Letters from the letter writer. The PDF builder is in letterPdf.ts and loads only when needed.

/** A letter as stored in public.letters. */
export interface Letter {
  id: number;
  opportunity_id: number;
  kind: "motivation" | "cover";
  sender: string;
  recipient: string;
  subject: string;
  greeting: string;
  body: string;
  closing: string;
  notes: string | null;
  fact_check: { checked_at: string; body_hash: string; issues: { quote: string; problem: string; fix: string }[] } | null;
  updated_at: string;
}

export const today = () => new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

/** The letter as plain text, for copying into an email or online form. */
export const letterText = (l: Letter, date = today()) =>
  [l.sender, date, l.recipient, l.greeting, l.subject, l.body, l.closing].map((s) => s.trim()).filter(Boolean).join("\n\n");
