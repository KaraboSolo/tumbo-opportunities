import { type FormEvent, useEffect, useMemo, useState } from "react";
import { adminRpc, fmt } from "../lib/admin";
import { Alert, Spinner } from "../components/ui";
import { AdminTitle, DailyBars, Panel, StatTile, Table } from "./ui";
import { type CostedRow, costRows, fetchRates, isoDay, type Price, rand, type Rates, usd, type UsageDay } from "./costs";

const LABELS: Record<string, string> = {
  "parse-cv": "Reading CVs",
  "save-profile": "Profile embeddings",
  "embed-jobs": "Job embeddings",
  "embed-opportunities": "Opportunity embeddings",
  "match-user": "Matching and reasons",
  "ingest-gov-circular": "Government circulars",
  crawler: "Crawler (extraction, leads, search)",
  "apply-helper": "Application helper",
};

const MODEL_LABELS: Record<string, string> = {
  "google-search-grounding": "Google Search grounding",
};

const DAY = 86_400_000;

interface Group {
  key: string;
  calls: number;
  input: number;
  output: number;
  inputZar: number;
  outputZar: number;
  zar: number;
  usd: number;
  free: number;
  unpriced: boolean;
  models: Set<string>;
  isRequests: boolean;
}

function group(rows: CostedRow[], by: (r: CostedRow) => string, prices: Price[]): Group[] {
  const out = new Map<string, Group>();
  for (const r of rows) {
    const k = by(r);
    const g = out.get(k) ?? {
      key: k, calls: 0, input: 0, output: 0, inputZar: 0, outputZar: 0, zar: 0, usd: 0, free: 0,
      unpriced: false, models: new Set<string>(), isRequests: false,
    };
    const fx = r.usd > 0 ? r.zar / r.usd : 0;
    g.calls += r.calls;
    g.input += r.input_tokens;
    g.output += r.output_tokens;
    g.inputZar += r.input_usd * fx;
    g.outputZar += r.output_usd * fx;
    g.zar += r.zar;
    g.usd += r.usd;
    g.free += r.free_requests;
    g.unpriced ||= !r.priced;
    g.models.add(r.model);
    g.isRequests ||= prices.some((p) => p.model === r.model && p.unit === "requests");
    out.set(k, g);
  }
  return [...out.values()].sort((a, b) => b.zar - a.zar || b.calls - a.calls);
}

function Share({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-black/[0.06]">
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-ink-soft">{pct < 1 && pct > 0 ? "<1" : Math.round(pct)}%</span>
    </div>
  );
}

const td = "px-5 py-2.5";
const num = `${td} tabular-nums`;

export function Usage() {
  const [days, setDays] = useState(30);
  const [raw, setRaw] = useState<UsageDay[] | null>(null);
  const [prices, setPrices] = useState<Price[] | null>(null);
  const [rates, setRates] = useState<Rates | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const today = isoDay(new Date());
  const start = isoDay(new Date(Date.now() - (days - 1) * DAY));
  // Fetch from the start of the first month so the free search allowance is counted right.
  const monthStart = `${start.slice(0, 7)}-01`;

  useEffect(() => {
    setRaw(null);
    const fetchDays = Math.ceil((Date.parse(today) - Date.parse(monthStart)) / DAY) + 1;
    adminRpc<UsageDay[]>("admin_llm_usage_daily", { p_days: fetchDays })
      .then((r) => setRaw(r.map((x) => ({ ...x, calls: Number(x.calls), input_tokens: Number(x.input_tokens), output_tokens: Number(x.output_tokens) }))))
      .catch((e) => setError(e.message));
  }, [today, monthStart]);

  useEffect(() => {
    adminRpc<Price[]>("admin_llm_prices")
      .then((p) => setPrices(p.map((x) => ({ ...x, input_usd: Number(x.input_usd), output_usd: Number(x.output_usd) }))))
      .catch((e) => setError(e.message));
  }, [reload]);

  useEffect(() => {
    setRateError(null);
    // A week earlier so the first days have a rate even after a weekend or holiday.
    const from = isoDay(new Date(Date.parse(monthStart) - 7 * DAY));
    fetchRates(from, today).then(setRates).catch((e) => setRateError(e.message));
  }, [monthStart, today]);

  const costed = useMemo(
    () => (raw && prices ? costRows(raw, prices, rates ?? {}).filter((r) => r.day >= start) : null),
    [raw, prices, rates, start],
  );

  if (error) return <Alert>{error}</Alert>;

  const rateDays = rates ? Object.keys(rates).sort() : [];
  const latestRateDay = rateDays[rateDays.length - 1];
  const latestRate = latestRateDay ? rates![latestRateDay] : undefined;

  return (
    <div className="animate-rise space-y-6">
      <AdminTitle
        title="AI usage"
        subtitle="What Gemini costs, in rands. Each day is priced at that day's Google price and USD/ZAR rate."
        action={
          <div className="segmented" role="tablist" aria-label="Period">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => setDays(d)}>{d} days</button>
            ))}
          </div>
        }
      />
      {rateError && (
        <Alert>{rateError}. Rand amounts show as R0,00 until rates load; dollar amounts are still right.</Alert>
      )}
      {!costed || !prices ? <Spinner /> : <Report rows={costed} prices={prices} days={days} start={start} today={today}
        latestRate={latestRate} latestRateDay={latestRateDay} onPricesChanged={() => setReload((n) => n + 1)} />}
    </div>
  );
}

function Report({ rows, prices, days, start, today, latestRate, latestRateDay, onPricesChanged }: {
  rows: CostedRow[]; prices: Price[]; days: number; start: string; today: string;
  latestRate?: number; latestRateDay?: string; onPricesChanged: () => void;
}) {
  const total = rows.reduce((t, r) => ({ zar: t.zar + r.zar, usd: t.usd + r.usd, calls: t.calls + r.calls }), { zar: 0, usd: 0, calls: 0 });
  const byModel = group(rows, (r) => r.model, prices);
  const byFeature = group(rows, (r) => r.function_name, prices);
  const unpriced = byModel.filter((g) => g.unpriced).map((g) => g.key);

  // Daily cost, every day in the period (zero days included).
  const perDay = new Map<string, number>();
  for (const r of rows) perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.zar);
  const series: { day: string; value: number }[] = [];
  for (let t = Date.parse(start); t <= Date.parse(today); t += DAY) {
    const d = new Date(t).toISOString().slice(0, 10);
    series.push({ day: d, value: perDay.get(d) ?? 0 });
  }

  // Month to date and a simple projection for the current month.
  const month = today.slice(0, 7);
  const monthZar = rows.filter((r) => r.day.startsWith(month)).reduce((n, r) => n + r.zar, 0);
  const dayOfMonth = Number(today.slice(8, 10));
  const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const monthCoversPeriod = start <= `${month}-01`;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={`Cost, last ${days} days`} value={rand(total.zar)} sub={usd(total.usd)} />
        <StatTile label="Average per day" value={rand(total.zar / days)} sub={`${fmt(total.calls)} calls`} />
        <StatTile
          label="This month so far"
          value={monthCoversPeriod ? rand(monthZar) : "—"}
          sub={monthCoversPeriod ? `On pace for ${rand((monthZar / dayOfMonth) * daysInMonth)}` : "Pick 30 or 90 days"}
        />
        <StatTile
          label="Exchange rate"
          value={latestRate ? rand(latestRate) : "—"}
          sub={latestRateDay ? `per US$1 on ${latestRateDay}, ECB via Frankfurter` : "Loading"}
        />
      </div>

      {unpriced.length > 0 && (
        <Alert>No price is set for {unpriced.join(", ")}, so these show as R0,00. Add one under Prices below.</Alert>
      )}

      <DailyBars title="Cost per day" data={series} format={rand} />

      <Panel title="By model">
        <Table head={["Model", "Calls", "Input", "Output", "Input cost", "Output cost", "Total", "Share"]} empty={byModel.length === 0}>
          {byModel.map((g) => (
            <tr key={g.key}>
              <td className={`${td} font-medium text-ink`}>
                {MODEL_LABELS[g.key] ?? <span className="font-mono text-xs">{g.key}</span>}
              </td>
              <td className={num}>{fmt(g.calls)}</td>
              <td className={num}>{fmt(g.input)} <span className="text-ink-faint">{g.isRequests ? "searches" : "tokens"}</span></td>
              <td className={num}>{g.isRequests ? "—" : fmt(g.output)}</td>
              <td className={num}>{rand(g.inputZar)}</td>
              <td className={num}>{g.isRequests ? "—" : rand(g.outputZar)}</td>
              <td className={`${num} font-medium text-ink`}>
                {g.unpriced ? <span className="text-amber-700">No price</span> : rand(g.zar)}
                {g.isRequests && g.free > 0 && <div className="text-xs font-normal text-ink-faint">{fmt(g.free)} free</div>}
              </td>
              <td className={td}><Share value={g.zar} total={total.zar} /></td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="By feature">
        <Table head={["Feature", "Models", "Calls", "Tokens", "Total", "Per call", "Share"]} empty={byFeature.length === 0}>
          {byFeature.map((g) => (
            <tr key={g.key}>
              <td className={`${td} font-medium text-ink`}>{LABELS[g.key] ?? g.key}</td>
              <td className={`${td} font-mono text-xs text-ink-soft`}>{[...g.models].map((m) => MODEL_LABELS[m] ?? m).join(", ")}</td>
              <td className={num}>{fmt(g.calls)}</td>
              <td className={num}>{fmt(g.input + g.output)}</td>
              <td className={`${num} font-medium text-ink`}>{rand(g.zar)}</td>
              <td className={`${num} text-ink-soft`}>{rand(g.zar / Math.max(1, g.calls))}</td>
              <td className={td}><Share value={g.zar} total={total.zar} /></td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Prices prices={prices} usedModels={byModel.map((g) => g.key)} latestRate={latestRate} onChanged={onPricesChanged} />

      <p className="text-xs text-ink-faint">
        Output tokens include thinking. Embedding tokens are estimates. Crawler rows include page extraction and lead triage; Google Search grounding shows as its own model once it is turned on. Rates are
        European Central Bank reference rates; weekends use the last published rate. Google bills in dollars, so your
        card's rate and fees will differ a little.
      </p>
    </>
  );
}

interface FormState { model: string; effective_from: string; unit: "tokens" | "requests"; input_usd: string; output_usd: string; free_per_month: string; note: string }
const EMPTY: FormState = { model: "", effective_from: "", unit: "tokens", input_usd: "", output_usd: "", free_per_month: "0", note: "" };

function Prices({ prices, usedModels, latestRate, onChanged }: {
  prices: Price[]; usedModels: string[]; latestRate?: number; onChanged: () => void;
}) {
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const r = latestRate ?? 0;

  const edit = (p?: Price) =>
    setForm(p
      ? { model: p.model, effective_from: p.effective_from, unit: p.unit, input_usd: String(p.input_usd), output_usd: String(p.output_usd), free_per_month: String(p.free_per_month), note: p.note ?? "" }
      : { ...EMPTY, effective_from: isoDay(new Date()) });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setErr(null);
    try {
      await adminRpc("admin_set_llm_price", {
        p_model: form.model, p_effective_from: form.effective_from, p_unit: form.unit,
        p_input_usd: Number(form.input_usd) || 0, p_output_usd: Number(form.output_usd) || 0,
        p_free_per_month: Number(form.free_per_month) || 0, p_note: form.note,
      });
      setForm(null);
      onChanged();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Price) {
    if (!confirm(`Delete the ${p.model} price from ${p.effective_from}?`)) return;
    try {
      await adminRpc("admin_delete_llm_price", { p_id: p.id });
      onChanged();
    } catch (x) {
      setErr((x as Error).message);
    }
  }

  const today = isoDay(new Date());
  const current = (p: Price) => !prices.some((q) => q.model === p.model && q.effective_from > p.effective_from && q.effective_from <= today);

  return (
    <Panel title="Prices" action={<button type="button" className="btn-ghost py-1 text-sm" onClick={() => edit()}>Add price</button>}>
      {err && <Alert>{err}</Alert>}
      <Table head={["Model", "From", "Input", "Output", "In rands today", "Note", ""]} empty={prices.length === 0}>
        {prices.map((p) => {
          const isReq = p.unit === "requests";
          const future = p.effective_from > today;
          return (
            <tr key={p.id} className={!current(p) && !future ? "opacity-50" : ""}>
              <td className={`${td} font-mono text-xs text-ink`}>
                {p.model}
                {!usedModels.includes(p.model) && <span className="ml-1 font-sans text-ink-faint">(not used)</span>}
              </td>
              <td className={num}>
                {p.effective_from}
                {future && <div className="text-xs text-amber-700">Upcoming</div>}
              </td>
              <td className={num}>{usd(p.input_usd)} <span className="text-ink-faint">{isReq ? "/ 1k searches" : "/ 1M"}</span></td>
              <td className={num}>{isReq ? "—" : <>{usd(p.output_usd)} <span className="text-ink-faint">/ 1M</span></>}</td>
              <td className={`${num} text-ink-soft`}>
                {r ? (isReq ? `${rand(p.input_usd * r)} / 1k` : `${rand(p.input_usd * r)} in, ${rand(p.output_usd * r)} out`) : "—"}
                {p.free_per_month > 0 && <div className="text-xs text-ink-faint">{fmt(p.free_per_month)} free a month</div>}
              </td>
              <td className={`${td} max-w-xs text-xs text-ink-soft`}>{p.note}</td>
              <td className={`${td} whitespace-nowrap text-right`}>
                <button type="button" className="btn-ghost py-1 text-sm" onClick={() => edit(p)}>Edit</button>
                <button type="button" className="btn-ghost py-1 text-sm text-red-700" onClick={() => remove(p)}>Delete</button>
              </td>
            </tr>
          );
        })}
      </Table>
      {form && (
        <form onSubmit={save} className="mt-4 grid gap-3 border-t border-hairline pt-4 sm:grid-cols-3">
          <label className="block"><span className="label">Model</span>
            <input className="input" required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="gemini-3.5-flash-lite" list="llm-models" />
            <datalist id="llm-models">{usedModels.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label className="block"><span className="label">Price starts</span>
            <input className="input" type="date" required value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
          </label>
          <label className="block"><span className="label">Billed per</span>
            <select className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as FormState["unit"] })}>
              <option value="tokens">Tokens (USD per 1M)</option>
              <option value="requests">Requests (USD per 1,000)</option>
            </select>
          </label>
          <label className="block"><span className="label">{form.unit === "requests" ? "USD per 1,000 requests" : "Input, USD per 1M"}</span>
            <input className="input" type="number" min="0" step="any" required value={form.input_usd} onChange={(e) => setForm({ ...form, input_usd: e.target.value })} />
          </label>
          {form.unit === "tokens" ? (
            <label className="block"><span className="label">Output, USD per 1M</span>
              <input className="input" type="number" min="0" step="any" value={form.output_usd} onChange={(e) => setForm({ ...form, output_usd: e.target.value })} />
            </label>
          ) : (
            <label className="block"><span className="label">Free requests a month</span>
              <input className="input" type="number" min="0" step="1" value={form.free_per_month} onChange={(e) => setForm({ ...form, free_per_month: e.target.value })} />
            </label>
          )}
          <label className="block"><span className="label">Note</span>
            <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </label>
          <div className="flex gap-2 sm:col-span-3">
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving" : "Save price"}</button>
            <button type="button" className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
            <span className="self-center text-xs text-ink-faint">A new start date keeps the old price for earlier days.</span>
          </div>
        </form>
      )}
    </Panel>
  );
}
