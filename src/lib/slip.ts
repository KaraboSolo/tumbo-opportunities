import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";

/** One saved opportunity on My Slip, from my_slip(). */
export interface SlipItem {
  opportunity_id: number;
  match_id: number | null;
  added_at: string;
  type: string;
  title: string;
  organisation: string | null;
  location_display: string | null;
  closing_date: string | null;
  days_left: number | null;
  status: "open" | "closing_soon" | "expired" | "unknown" | "withdrawn";
  apply_url: string | null;
  source_url: string | null;
  funding_text: string | null;
  stipend_text: string | null;
  salary_min_monthly: number | null;
  salary_max_monthly: number | null;
  stage: Stage;
  stage_updated_at: string;
  asks_for_letter: boolean;
  letter_updated_at: string | null;
  practice_count: number;
}

/** Where an application is. Kept in step with the check in migration 20261209000037. */
export type Stage = "saved" | "preparing" | "applied" | "interview" | "offer" | "unsuccessful";
export const STAGES: { id: Stage; label: string }[] = [
  { id: "saved", label: "Saved" },
  { id: "preparing", label: "Preparing" },
  { id: "applied", label: "Applied" },
  { id: "interview", label: "Interview" },
  { id: "offer", label: "Offer" },
  { id: "unsuccessful", label: "Not this time" },
];

/** A visitor's picks, kept in the browser until they join; then added to their account. */
const PENDING_KEY = "tumbo-pending-slip";
const readPending = (): number[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
  } catch {
    return [];
  }
};
const writePending = (ids: number[]) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(ids));
  } catch {
    /* storage blocked */
  }
};

// A tiny shared store so every + button and the header count stay in step.
let items: SlipItem[] | null = null;
let pending: number[] = readPending();
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let snapshot: { items: SlipItem[] | null; pending: number[] } = { items, pending };
const update = () => {
  snapshot = { items, pending };
  emit();
};

async function load(): Promise<void> {
  const { data, error } = await supabase.rpc("my_slip");
  if (!error) items = (data as SlipItem[]) ?? [];
  update();
}

/** Loads the signed-in user's slip, first adding anything they picked before joining. */
export function loadSlip(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    const queued = readPending();
    if (queued.length) {
      await Promise.all(queued.map((id) => supabase.rpc("slip_set", { p_in: true, p_opportunity_id: id })));
      pending = [];
      writePending([]);
    }
    await load();
  })();
  return loading;
}

/** Forget the signed-in slip (on sign out). */
export function resetSlip() {
  items = null;
  loading = null;
  update();
}

export const inSlip = (s: typeof snapshot, ref: { opportunityId?: number; matchId?: number }) =>
  ref.opportunityId != null
    ? !!s.items?.some((i) => i.opportunity_id === ref.opportunityId) || s.pending.includes(ref.opportunityId)
    : !!s.items?.some((i) => i.match_id === ref.matchId);

/** Adds or removes an item. Signed-in users write to their account; visitors queue it in the browser. */
export async function setInSlip(on: boolean, ref: { opportunityId?: number; matchId?: number }, signedIn: boolean) {
  if (!signedIn) {
    if (ref.opportunityId == null) return;
    pending = on ? [...new Set([...pending, ref.opportunityId])] : pending.filter((x) => x !== ref.opportunityId);
    writePending(pending);
    update();
    return;
  }
  // Optimistic remove so the UI answers at once; adds wait for the row so the details are right.
  if (!on && items) {
    items = items.filter((i) => (ref.opportunityId != null ? i.opportunity_id !== ref.opportunityId : i.match_id !== ref.matchId));
    update();
  }
  const { error } = await supabase.rpc("slip_set", {
    p_in: on,
    p_opportunity_id: ref.opportunityId ?? null,
    p_match_id: ref.matchId ?? null,
  });
  if (error) throw new Error("We couldn't update your slip. Please try again.");
  await load();
}

/** Moves an item to a new stage. Optimistic, then confirmed from the server. */
export async function setStage(opportunityId: number, stage: Stage) {
  if (items) {
    items = items.map((i) => (i.opportunity_id === opportunityId ? { ...i, stage, stage_updated_at: new Date().toISOString() } : i));
    update();
  }
  const { error } = await supabase.rpc("slip_stage", { p_opportunity_id: opportunityId, p_stage: stage });
  if (error) {
    await load();
    throw new Error("We couldn't update that. Please try again.");
  }
}

export function useSlip() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}
