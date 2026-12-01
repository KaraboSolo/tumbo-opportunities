// Prices AI usage in rands: each day at the Gemini price in force that day and that
// day's USD/ZAR rate (Frankfurter, the European Central Bank's reference rates).

export interface UsageDay {
  day: string; // YYYY-MM-DD, South African time
  function_name: string;
  model: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
}

export interface Price {
  id: number;
  model: string;
  effective_from: string;
  unit: "tokens" | "requests";
  input_usd: number;
  output_usd: number;
  free_per_month: number;
  note: string | null;
}

export interface CostedRow extends UsageDay {
  input_usd: number;
  output_usd: number;
  usd: number;
  zar: number;
  /** Requests covered by the monthly free allowance (request-priced models only). */
  free_requests: number;
  priced: boolean;
}

export type Rates = Record<string, number>; // day -> ZAR per USD

/** The price in force for a model on a day: the latest one that started on or before it. */
export function priceOn(prices: Price[], model: string, day: string): Price | undefined {
  let best: Price | undefined;
  for (const p of prices) {
    if (p.model === model && p.effective_from <= day && (!best || p.effective_from > best.effective_from)) best = p;
  }
  return best;
}

/** The rate for a day: the latest published on or before it (no rates on weekends and holidays). */
export function rateOn(rates: Rates, days: string[], day: string): number | undefined {
  let lo = 0, hi = days.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid] <= day) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const d = found >= 0 ? days[found] : days[0];
  return d ? rates[d] : undefined;
}

/** Costs every row. Rows must cover whole months for request allowances to be right. */
export function costRows(rows: UsageDay[], prices: Price[], rates: Rates): CostedRow[] {
  const rateDays = Object.keys(rates).sort();
  const used: Record<string, number> = {}; // model|month -> requests so far
  return [...rows].sort((a, b) => a.day.localeCompare(b.day)).map((r) => {
    const p = priceOn(prices, r.model, r.day);
    const fx = rateOn(rates, rateDays, r.day) ?? 0;
    let input_usd = 0, output_usd = 0, free_requests = 0;
    if (p?.unit === "requests") {
      const key = `${r.model}|${r.day.slice(0, 7)}`;
      const before = used[key] ?? 0;
      const after = before + r.input_tokens;
      used[key] = after;
      const billable = Math.max(0, after - p.free_per_month) - Math.max(0, before - p.free_per_month);
      free_requests = r.input_tokens - billable;
      input_usd = (billable / 1000) * p.input_usd;
    } else if (p) {
      input_usd = (r.input_tokens / 1e6) * p.input_usd;
      output_usd = (r.output_tokens / 1e6) * p.output_usd;
    }
    const usd = input_usd + output_usd;
    return { ...r, input_usd, output_usd, usd, zar: usd * fx, free_requests, priced: !!p };
  });
}

export function isoDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

/** USD to ZAR for a date range. Throws if Frankfurter can't be reached. */
export async function fetchRates(from: string, to: string): Promise<Rates> {
  const res = await fetch(`https://api.frankfurter.dev/v1/${from}..${to}?base=USD&symbols=ZAR`);
  if (!res.ok) throw new Error(`Exchange rates unavailable (${res.status})`);
  const body = (await res.json()) as { rates: Record<string, { ZAR: number }> };
  const out: Rates = {};
  for (const [day, r] of Object.entries(body.rates ?? {})) if (r?.ZAR) out[day] = r.ZAR;
  if (Object.keys(out).length === 0) throw new Error("Exchange rates unavailable");
  return out;
}

const zarFmt = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const zarSmall = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 4, maximumFractionDigits: 4 });
const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** Rands; amounts under R1 keep four decimals so small costs don't show as R0,00. */
export const rand = (n: number) => (n > 0 && n < 1 ? zarSmall : zarFmt).format(n);
export const usd = (n: number) => usdFmt.format(n);
