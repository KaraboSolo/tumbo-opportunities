import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { adminAction } from "../lib/admin";
import { supabase } from "../lib/supabase";
import { Icon } from "../components/Icon";
import { Switch } from "./ui";

interface PauseState {
  paused: boolean | null;
  busy: boolean;
  error: string | null;
  setPaused: (v: boolean) => Promise<void>;
}

const PauseContext = createContext<PauseState | null>(null);

/** Shares the admin "Pause AI" switch (app_settings.ai_paused) across admin pages. */
export function AiPauseProvider({ children }: { children: ReactNode }) {
  const [paused, setValue] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from("app_settings").select("value").eq("key", "ai_paused").maybeSingle()
      .then(({ data }) => setValue(data?.value === true));
  }, []);

  const setPaused = useCallback(async (v: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await adminAction("set_setting", { key: "ai_paused", value: v });
      setValue(v);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }, []);

  return <PauseContext.Provider value={{ paused, busy, error, setPaused }}>{children}</PauseContext.Provider>;
}

export const useAiPause = () => useContext(PauseContext)!;

/** Thin banner on every admin page while paused. */
export function AiPausedBanner() {
  const { paused, busy, setPaused } = useAiPause();
  if (!paused) return null;
  return (
    <div className="bg-amber-50 text-amber-950">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2">
          <Icon name="clock" className="h-4 w-4" />
          <strong>AI is paused.</strong> No crawling, syncing, embedding or matching. Browsing still works.
        </span>
        <button type="button" className="btn bg-amber-900 py-1.5 text-sm text-white hover:bg-amber-950" disabled={busy}
          onClick={() => setPaused(false)}>
          {busy ? "Resuming..." : "Resume AI"}
        </button>
      </div>
    </div>
  );
}

/** The main switch, shown at the top of the Overview. */
export function AiPauseCard() {
  const { paused, busy, error, setPaused } = useAiPause();
  if (paused === null) return null;
  return (
    <section className={`rounded-3xl p-5 shadow-card ${paused ? "bg-amber-50" : "bg-white"}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Pause AI</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">
            {paused
              ? "Paused. Nothing is spending AI tokens: the crawler, Adzuna sync, embeddings, matching and circular reading are all on hold. People can still sign in and browse. New sign-ups are saved and matched when you resume."
              : "Stops everything that spends AI tokens or runs in the background: the crawler, Adzuna sync, embeddings, matching, CV reading and circular reading. People can still sign in and browse what's already there. Turning it back on catches up automatically."}
          </p>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </div>
        <Switch label="Pause AI" checked={paused} disabled={busy} onChange={(v) => setPaused(v)} />
      </div>
    </section>
  );
}
