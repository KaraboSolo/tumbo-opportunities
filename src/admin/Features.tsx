import { useEffect, useState } from "react";
import { adminAction } from "../lib/admin";
import { supabase } from "../lib/supabase";
import { Switch } from "./ui";

const FEATURES = [
  {
    key: "free_tools_enabled",
    title: "Free AI tools",
    on: "Anyone can use the CV builder, motivation letter, interview prep and email writer at /tools. Nothing is saved; 25 uses an hour per visitor.",
    off: "Off. The AI Tools page still shows, with a note that the tools are resting.",
  },
  {
    key: "mehlo_chat_enabled",
    title: "Mehlo chat (AI)",
    on: "Mehlo answers questions on the home page with Gemini, using live listings. Limited to 40 messages an hour per visitor.",
    off: "Off. Mehlo still answers simple questions from the home page's own data, without AI.",
  },
  {
    key: "mehlo_voice_enabled",
    title: "Mehlo voice",
    on: "Visitors can talk to Mehlo out loud, up to five minutes a time and six times a day each.",
    off: "Off. The mic buttons are hidden and Mehlo is text only.",
  },
  {
    key: "letter_writer_enabled",
    title: "Letter writer",
    on: "People can have Mehlo write a motivation or cover letter, then edit and download it.",
    off: "Off. The draft buttons are hidden. Letters people already wrote still open so they can edit and download them.",
  },
  {
    key: "fact_check_enabled",
    title: "Letter fact check",
    on: "Letters are checked against the person's profile and anything unsupported is flagged.",
    off: "Off. Letters are written without a check and the Fact check panel is hidden.",
  },
  {
    key: "interview_practice_enabled",
    title: "Interview practice",
    on: "People can practise a spoken interview with Mehlo and get notes afterwards.",
    off: "Off. The Practise buttons are hidden and the interview page says it's switched off.",
  },
] as const;

/** On and off switches for the AI features people use directly. */
export function FeatureSwitches() {
  const [values, setValues] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from("app_settings").select("key, value").in("key", FEATURES.map((f) => f.key))
      .then(({ data }) => setValues(Object.fromEntries(FEATURES.map((f) => [f.key, data?.find((r) => r.key === f.key)?.value !== false]))));
  }, []);

  async function set(key: string, v: boolean) {
    setBusy(key);
    setError(null);
    try {
      await adminAction("set_setting", { key, value: v });
      setValues((cur) => ({ ...cur, [key]: v }));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  if (!values) return null;
  return (
    <section className="rounded-3xl bg-white p-5 shadow-card">
      <h2 className="text-[17px] font-semibold text-ink">Features</h2>
      <p className="mt-1 text-sm text-ink-soft">Turn AI features off for everyone. Changes apply the next time someone opens a page.</p>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <ul className="mt-3 divide-y divide-hairline">
        {FEATURES.map((f) => (
          <li key={f.key} className="flex items-start justify-between gap-4 py-3.5">
            <div>
              <h3 className="font-semibold text-ink">{f.title}</h3>
              <p className="mt-0.5 max-w-2xl text-sm text-ink-soft">{values[f.key] ? f.on : f.off}</p>
            </div>
            <Switch label={f.title} checked={values[f.key]} disabled={busy === f.key} onChange={(v) => set(f.key, v)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
