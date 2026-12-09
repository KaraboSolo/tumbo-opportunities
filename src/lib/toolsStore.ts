import { useEffect, useRef, useState } from "react";

// The free tools keep work only in this browser, and only for three hours. Nothing goes to our database.
export const TOOL_TTL_MS = 3 * 60 * 60 * 1000;
const PREFIX = "tumbo-tool-";

interface Stored<T> { v: T; exp: number }

export function loadTool<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored<T>;
    if (!s.exp || s.exp < Date.now()) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return s.v;
  } catch {
    return null;
  }
}

export function clearTool(key: string) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* storage blocked */ }
}

/** Sweep anything past its three hours, so nothing lingers on a shared computer. */
export function sweepTools() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) loadTool(k.slice(PREFIX.length));
    }
  } catch { /* storage blocked */ }
}

/**
 * State that survives a reload for three hours from the first change, then disappears.
 * Returns [value, set, minutesLeft, clear].
 */
export function useToolState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => loadTool<T>(key) ?? initial);
  const exp = useRef<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    sweepTools();
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw) exp.current = (JSON.parse(raw) as Stored<T>).exp;
    } catch { /* storage blocked */ }
  }, [key]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (!exp.current || exp.current < Date.now()) exp.current = Date.now() + TOOL_TTL_MS;
        localStorage.setItem(PREFIX + key, JSON.stringify({ v: value, exp: exp.current }));
      } catch { /* storage full or blocked: the tool still works, it just won't survive a reload */ }
    }, 400);
    return () => window.clearTimeout(t);
  }, [key, value]);

  useEffect(() => {
    const tick = () => setLeft(exp.current ? Math.max(0, Math.round((exp.current - Date.now()) / 60000)) : null);
    tick();
    const i = window.setInterval(tick, 30_000);
    return () => window.clearInterval(i);
  }, [value]);

  const clear = () => {
    clearTool(key);
    exp.current = null;
    setValue(initial);
  };
  return [value, setValue, left, clear] as const;
}

export function minutesLabel(m: number | null): string {
  if (m == null) return "Kept in this browser for 3 hours, then deleted";
  if (m >= 60) {
    const h = Math.floor(m / 60), r = m % 60;
    return `Deleted from this browser in ${h} h${r ? ` ${r} min` : ""}`;
  }
  return `Deleted from this browser in ${m} min`;
}
