import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { formatSalary, homeFor, typeLabel } from "../lib/types";
import { setInSlip, useSlip } from "../lib/slip";
import { Countdown, SlipButton, flyToSlip } from "../components/Bets";
import { MehloAssistant, MehloFace } from "../components/Mehlo";
import { TypeBadge } from "../components/OppBadges";
import { OPEN_SLIP_EVENT } from "../components/Layout";

/** One listing from home_feed(): public facts only. Apply links stay behind sign-in. */
interface FeedItem {
  id: number;
  type: string;
  title: string;
  organisation: string | null;
  location_display: string | null;
  closing_date: string;
  days_left: number;
  salary_min_monthly: number | null;
  salary_max_monthly: number | null;
  stipend_text: string | null;
  funding_text: string | null;
}
interface Feed {
  by_type: Record<string, number>;
  new_today: number;
  closing_today: number;
  closing_week: number;
  funding_closing_month: number;
  funders: number;
  packs_week: number;
  closing_soon: FeedItem[];
}

const fmt = (n: number) => n.toLocaleString("en-ZA");
const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const closesLine = (d: number) => (d <= 0 ? "Closes today" : d === 1 ? "Closes tomorrow" : `Closes in ${d} days`);

const Tag = TypeBadge;

/** The short facts under a title: who, where, and the money if we know it. */
function facts(i: FeedItem): string[] {
  const money = i.type === "job"
    ? (i.salary_min_monthly || i.salary_max_monthly ? formatSalary({ ...i, salary_is_predicted: false }) : null)
    : i.type === "bursary" || i.type === "scholarship" ? i.funding_text : i.stipend_text;
  return [i.organisation, i.location_display, money].filter((x): x is string => !!x && x.length < 60);
}

const STAGES = [
  { id: "matric", label: "In matric", types: ["bursary"], what: (n: number) => (n === 1 ? "bursary open now" : "bursaries open now") },
  { id: "varsity", label: "At varsity or TVET", types: ["bursary", "scholarship"], what: () => "bursaries and scholarships" },
  { id: "graduate", label: "Just graduated", types: ["internship", "learnership", "apprenticeship"], what: () => "internships and learnerships" },
  { id: "work", label: "Looking for work", types: ["job"], what: (n: number) => (n === 1 ? "job open now" : "jobs open now") },
];

const WORDS = ["future.", "degree.", "first job.", "big break."];

export function Landing() {
  const { session, profile, loading } = useAuth();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    supabase.rpc("home_feed").then(({ data, error }) => {
      if (!live) return;
      if (error || !data) setFailed(true);
      else setFeed(data as Feed);
    });
    return () => { live = false; };
  }, []);

  if (!loading && session && profile) return <Navigate to={homeFor(profile.onboarding_status)} replace />;

  return (
    <>
      <Ticker feed={feed} />
      <Hero feed={feed} />
      <Closing feed={feed} failed={failed} />
      <How />
      <Helper />
      <PromiseStrip />
      <section className="bg-go py-24 text-center sm:py-28">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <h2 className="display mx-auto max-w-4xl text-[52px] sm:text-[clamp(56px,8.4vw,120px)]">The only bet where you can't lose.</h2>
          <p className="mt-5 text-xl">One CV. Two minutes. Every opportunity that fits you.</p>
          <Link to="/signup" className="btn-ink mt-8 h-14 px-8 text-[17px]">Join free</Link>
        </div>
      </section>
      <SlipDrawer feed={feed} />
      <MehloAssistant
        reply={(q) => answer(q, feed)}
        starters={["What's closing this week?", "Find me a bursary", "Is it really free?"]}
      />
    </>
  );
}

/* ---------------------------------------------------------------- Ticker */

function Ticker({ feed }: { feed: Feed | null }) {
  if (!feed) return <div className="h-[38px] border-b border-hairline bg-white" aria-hidden="true" />;
  const all = Object.values(feed.by_type).reduce((a, b) => a + b, 0);
  // Zero counts read as a broken page, so they're left out.
  const bits = ([
    [all, "opportunities open"],
    [feed.new_today, "new today"],
    [feed.closing_week, "closing this week"],
    [feed.funding_closing_month, "bursaries and scholarships closing this month"],
    [feed.funders, "funders listed"],
  ] as [number, string][]).filter(([n]) => n > 0).map(([n, t]) => [fmt(n), t] as [string, string]);
  if (feed.packs_week > 0) bits.push([fmt(feed.packs_week), "applications prepared this week"]);
  if (feed.closing_today > 0) bits.push([fmt(feed.closing_today), "closing today"]);
  const row = bits.map(([n, t]) => <span key={t}><b className="font-bold text-ink">{n}</b> {t}</span>);
  return (
    <div className="border-b border-hairline bg-white">
      <div className="mx-auto flex h-[38px] max-w-6xl items-center gap-3.5 overflow-hidden px-5 text-sm text-ink-soft sm:px-6">
        <span className="shrink-0 font-bold text-ink">Right now</span>
        <div className="flex-1 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_4%,#000_96%,transparent)]">
          <div className="ticker-move inline-flex gap-10 whitespace-nowrap">
            {row}
            <span aria-hidden="true" className="inline-flex gap-10">{bits.map(([n, t]) => <span key={t}><b className="font-bold text-ink">{n}</b> {t}</span>)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Hero */

function RotatingWord() {
  const [i, setI] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  useEffect(() => {
    if (reduced()) return;
    const t = window.setInterval(() => setI((x) => { setPrev(x); return (x + 1) % WORDS.length; }), 2800);
    return () => clearInterval(t);
  }, []);
  // The outgoing word fades up; after that it is parked below without a transition.
  useEffect(() => {
    if (prev == null) return;
    const t = window.setTimeout(() => setPrev(null), 700);
    return () => clearTimeout(t);
  }, [prev]);
  return (
    <span className="relative block h-[0.98em] overflow-hidden" aria-hidden="true">
      {WORDS.map((w, n) => (
        <span key={w} className={`rot-word ${n === i ? "on" : n === prev ? "out" : "reset"}`}>{w}</span>
      ))}
    </span>
  );
}

function Hero({ feed }: { feed: Feed | null }) {
  // Three real listings of different kinds for the printed slip.
  const picks = useMemo(() => {
    const out: FeedItem[] = [];
    for (const it of feed?.closing_soon ?? []) {
      if (out.length === 3) break;
      if (!out.some((o) => o.type === it.type) && it.days_left >= 1) out.push(it);
    }
    return out;
  }, [feed]);

  return (
    <div className="overflow-hidden bg-sun pb-10 pt-10 sm:pt-16">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="grid items-center gap-11 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
          <div>
            <h1 className="display mb-6 text-[clamp(60px,9vw,128px)]">
              <span className="sr-only">Bet on your future.</span>
              <span className="block" aria-hidden="true">Bet on your</span>
              <RotatingWord />
            </h1>
            <p className="mb-8 max-w-[30em] text-xl leading-normal">
              Bursaries, scholarships, learnerships and jobs from across South Africa, matched to you every day. Then we help you apply.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/signup" className="btn-ink h-14 px-7 text-[17px]">Join free</Link>
              <a href="#closing" className="btn-secondary h-14 px-7 text-[17px]">See what's closing</a>
            </div>
          </div>

          <div className="w-[min(100%,420px)] rotate-2 justify-self-start drop-shadow-[0_22px_40px_rgba(120,80,0,0.28)] lg:justify-self-center" aria-label="A slip of real listings closing soon">
            <div className="ticket rounded-t-[18px] bg-white px-[26px] pb-10 pt-[26px]">
              <div className="flex items-center gap-2.5 border-b-2 border-dashed border-hairline pb-4">
                <MehloFace className="h-7 w-7" />
                <b className="display text-[26px]" style={{ fontStretch: "85%" }}>My Slip</b>
                <span className="ml-auto text-sm font-semibold text-ink-faint">{picks.length ? `${picks.length} picks` : ""}</span>
              </div>
              <ol>
                {(picks.length ? picks : [null, null, null]).map((p, n) => (
                  <li key={p?.id ?? n} className="ticket-pick grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-hairline py-[15px]" style={{ animationDelay: `${1.05 + n * 0.25}s` }}>
                    {p ? (
                      <>
                        <small className="text-[13px] font-semibold text-ink-faint">{typeLabel(p.type)}</small>
                        <b className="col-start-1 line-clamp-2 text-[17px] leading-snug">{p.title}</b>
                        <span className="col-start-1 text-sm text-ink-soft">{p.organisation ?? ""}</span>
                        <span className={`col-start-2 row-span-3 row-start-1 self-center whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-bold ${p.days_left <= 3 ? "bg-flare-soft text-flare-ink" : "bg-go-soft text-go-ink"}`}>
                          {p.days_left === 1 ? "1 day left" : `${p.days_left} days left`}
                        </span>
                      </>
                    ) : (
                      <span className="col-span-2 block space-y-2" aria-hidden="true">
                        <span className="block h-3 w-16 rounded bg-canvas" />
                        <span className="block h-4 w-4/5 rounded bg-canvas" />
                      </span>
                    )}
                  </li>
                ))}
              </ol>
              <div className="flex items-baseline justify-between pt-4">
                <span className="font-semibold text-ink-soft">Cost to apply</span>
                <b className="display text-[34px]" style={{ fontStretch: "85%" }}>R0.00</b>
              </div>
            </div>
          </div>
        </div>

        <Stages feed={feed} />
      </div>
    </div>
  );
}

function Stages({ feed }: { feed: Feed | null }) {
  const [stage, setStage] = useState(STAGES[0].id);
  const s = STAGES.find((x) => x.id === stage)!;
  const n = feed ? s.types.reduce((a, t) => a + (feed.by_type[t] ?? 0), 0) : null;
  const shown = useCountUp(n);
  return (
    <div className="mt-12 flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-[22px] bg-white p-2.5 shadow-[0_8px_24px_rgba(120,80,0,0.14)]" role="group" aria-label="Where are you now?">
      <p className="ml-2.5 mr-1 font-bold">Where are you now?</p>
      <div className="flex flex-wrap gap-1.5">
        {STAGES.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={x.id === stage}
            onClick={() => setStage(x.id)}
            className={`h-[42px] rounded-full px-4 text-[15px] font-semibold transition ${x.id === stage ? "bg-ink text-white" : "bg-canvas text-ink-soft hover:bg-[#ebe9f6] hover:text-ink"}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <p className="mx-2.5 text-[15px] text-ink-soft lg:ml-auto" aria-live="polite">
        <b className="display mr-1.5 text-[28px] tabular-nums text-ink" style={{ fontStretch: "85%" }}>{shown == null ? "…" : fmt(shown)}</b>
        {s.what(n ?? 0)}
      </p>
    </div>
  );
}

function useCountUp(to: number | null) {
  const [v, setV] = useState(to);
  const from = useRef(to ?? 0);
  useEffect(() => {
    if (to == null) return;
    if (reduced()) { setV(to); from.current = to; return; }
    const a = from.current, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 600);
      setV(Math.round(a + (to - a) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = to;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return v;
}

/* ---------------------------------------------------------------- Closing soon */

function Closing({ feed, failed }: { feed: Feed | null; failed: boolean }) {
  const [more, setMore] = useState(false);
  const [invite, setInvite] = useState(false);
  const all = feed ? Object.values(feed.by_type).reduce((a, b) => a + b, 0) : 0;
  const rows = (feed?.closing_soon ?? []).slice(0, more ? 40 : 8);

  return (
    <section id="closing" className="scroll-mt-20 py-20 sm:py-[88px]">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <h2 className="display text-[44px] sm:text-[64px]">Closing soon</h2>
            <p className="mt-3 max-w-[34em] text-lg text-ink-soft">Add the ones you want to your slip and we'll help you get them in on time.</p>
          </div>
          {all > 0 && <Link to="/signup" className="font-bold text-brand underline-offset-4 hover:underline">Browse all {fmt(all)}</Link>}
        </div>

        {invite && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-ink px-5 py-3.5 text-white" role="status">
            <span className="flex-1">Added to your slip. Join free to keep it and get help applying.</span>
            <Link to="/signup" className="btn-primary h-10">Join free</Link>
            <button type="button" onClick={() => setInvite(false)} className="text-white/70 hover:text-white" aria-label="Dismiss">&times;</button>
          </div>
        )}

        <div className="overflow-hidden rounded-3xl bg-white shadow-card">
          {failed ? (
            <p className="p-11 text-center text-ink-soft">We can't load the latest listings right now. Refresh the page to try again.</p>
          ) : !feed ? (
            [0, 1, 2, 3].map((n) => (
              <div key={n} className="flex items-center gap-5 border-t border-hairline px-[22px] py-[22px] first:border-t-0" aria-hidden="true">
                <span className="h-7 w-24 rounded-full bg-canvas" />
                <span className="h-5 flex-1 rounded bg-canvas" />
                <span className="hidden h-8 w-40 rounded bg-canvas sm:block" />
              </div>
            ))
          ) : rows.length === 0 ? (
            <p className="p-11 text-center text-ink-soft">Nothing closes in the next few weeks. Join free and we'll tell you when new ones open.</p>
          ) : (
            rows.map((i) => (
              <article key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-t border-hairline px-[22px] py-[18px] transition first:border-t-0 hover:bg-[#fbfaff] lg:grid-cols-[124px_minmax(0,1fr)_190px_214px] lg:gap-5">
                <div className="col-span-2 lg:col-span-1"><Tag type={i.type} /></div>
                <div>
                  <h3 className="text-lg font-bold leading-snug">{i.title}</h3>
                  <p className="mt-0.5 text-[15px] text-ink-soft">{facts(i).join(", ")}</p>
                </div>
                <div className="text-right"><Countdown closingDate={i.closing_date} /></div>
                <div className="col-span-2 flex items-center gap-2 lg:col-span-1 lg:justify-end">
                  <SlipButton opportunityId={i.id} onAdded={flyToSlip} onVisitor={() => setInvite(true)} />
                  <Link to="/signup" className={`${i.type === "bursary" || i.type === "scholarship" ? "btn-ink" : "btn-secondary"} h-[42px] px-4`}>
                    {i.type === "bursary" || i.type === "scholarship" ? "Help me apply" : "View"}
                  </Link>
                </div>
              </article>
            ))
          )}
        </div>
        {feed && !more && feed.closing_soon.length > 8 && (
          <div className="mt-6 text-center">
            <button type="button" className="btn-secondary h-12 px-6" onClick={() => setMore(true)}>Show {feed.closing_soon.length - 8} more</button>
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- How it works, helper, promise */

const STEPS = [
  ["Pick", "Upload your CV once. We match you with what you qualify for and tell you why, then you add the best ones to your slip."],
  ["Prepare", "We draft your motivation letter from your real details and fill in the form. Mehlo answers your questions along the way."],
  ["Submit", "You apply on the funder's or employer's own site. We remind you before it closes."],
];

function How() {
  return (
    <section className="pb-20 sm:pb-[88px]">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <h2 className="display mb-8 text-[44px] sm:text-[64px]">How it works</h2>
        <ol className="grid gap-10 md:grid-cols-3">
          {STEPS.map(([t, p], n) => (
            <li key={t} className="border-t-[3px] border-ink pt-[18px]">
              <span className="display mb-2.5 block text-[64px]" aria-hidden="true">{n + 1}</span>
              <h3 className="mb-2 text-[22px] font-bold">{t}</h3>
              <p className="max-w-[30em] text-ink-soft">{p}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const FIELDS: [string, string | null, string?][] = [
  ["Surname", "Mahlangu"],
  ["First names", "Nomvula Precious"],
  ["School", "Hoërskool Witbank"],
  ["Matric average", "81%"],
  ["Field of study", "BSc Mining Engineering"],
  ["ID number", null, "you fill this in"],
  ["Signature", null, "you sign this"],
];

function Helper() {
  const paper = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string[]>(() => FIELDS.map(() => ""));
  const [cursor, setCursor] = useState(-1);

  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    if (reduced()) { setTyped(FIELDS.map(([, v]) => v ?? "")); return; }
    let timers: number[] = [];
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      let t = 300;
      FIELDS.forEach(([, v], f) => {
        if (!v) return;
        timers.push(window.setTimeout(() => setCursor(f), t));
        for (let c = 1; c <= v.length; c++) {
          t += 55;
          timers.push(window.setTimeout(() => setTyped((x) => x.map((s, k) => (k === f ? v.slice(0, c) : s))), t));
        }
        t += 260;
      });
      timers.push(window.setTimeout(() => setCursor(-1), t));
    }, { threshold: 0.4 });
    io.observe(el);
    return () => { io.disconnect(); timers.forEach(clearTimeout); timers = []; };
  }, []);

  return (
    <section className="bg-lilac py-20 sm:py-[88px]">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 sm:px-6 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="display text-[44px] sm:text-[64px]">The paperwork? Handled.</h2>
          <p className="mt-3 max-w-[32em] text-lg text-ink-soft">Tap Help me apply on any bursary or scholarship. We read the funder's own page and do the heavy lifting with you.</p>
          <ul className="my-7 space-y-3">
            {["See what they ask for, and whether you qualify", "A motivation letter drafted from your real details", "Their PDF form filled in, ready for you to check"].map((t) => (
              <li key={t} className="flex gap-3 text-[17px]">
                <svg viewBox="0 0 24 24" className="mt-0.5 h-6 w-6 shrink-0 rounded-full bg-go p-1 text-ink" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                {t}
              </li>
            ))}
          </ul>
          <Link to="/signup" className="btn-ink h-14 px-7 text-[17px]">Join free</Link>
        </div>
        <div ref={paper} className="relative -rotate-[1.5deg] rounded-[22px] bg-white p-6 shadow-[0_24px_60px_rgba(74,21,117,0.18)] sm:p-[30px]" aria-hidden="true">
          <span className="absolute -right-4 -top-6 grid h-16 w-16 rotate-[8deg] place-items-center rounded-full bg-white shadow-[0_10px_24px_rgba(74,21,117,0.25)]">
            <MehloFace mood={cursor >= 0 ? "thinking" : "happy"} className="h-[46px] w-[46px]" />
          </span>
          <div className="mb-3.5 flex items-baseline justify-between gap-2.5">
            <h4 className="text-lg font-bold">Example bursary form</h4>
            <span className="text-[13px] font-semibold text-ink-faint">Page 1 of 4</span>
          </div>
          {FIELDS.map(([label, v, hand], f) => (
            <div key={label} className="grid grid-cols-[120px_minmax(0,1fr)] items-baseline gap-2.5 border-b-[1.5px] border-[#ebe8f4] py-2.5 sm:grid-cols-[136px_minmax(0,1fr)]">
              <span className="text-sm font-semibold text-ink-faint">{label}</span>
              {v ? (
                <span className="min-h-6 overflow-hidden whitespace-nowrap font-bold text-brand">
                  {typed[f]}
                  {cursor === f && <span className="ml-0.5 inline-block h-[18px] w-0.5 animate-pulse bg-face align-[-3px]" />}
                </span>
              ) : (
                <span className="font-medium italic text-[#b3b0c9]">{hand}</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PromiseStrip() {
  const items = [
    ["Free, always", "No fees and no subscriptions."],
    ["Never pay to apply", "Genuine funders never charge you."],
    ["Official sources", "Every listing links to the funder or employer."],
    ["Your data, your call", "Delete everything at any time."],
  ];
  return (
    <section className="py-20 sm:py-[88px]">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="grid grid-cols-2 gap-8 border-t border-hairline pt-7 lg:grid-cols-4">
          {items.map(([b, s]) => (
            <div key={b}><b className="mb-1 block text-[17px]">{b}</b><span className="text-[15px] text-ink-soft">{s}</span></div>
          ))}
        </div>
        <p className="mt-8 text-[15px] text-ink-faint">Tumbo Bets isn't gambling. It's free, and there's nothing to deposit.</p>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Visitor's slip */

function SlipDrawer({ feed }: { feed: Feed | null }) {
  const [open, setOpen] = useState(false);
  const { pending } = useSlip();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SLIP_EVENT, show);
    return () => window.removeEventListener(OPEN_SLIP_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  const byId = new Map((feed?.closing_soon ?? []).map((i) => [i.id, i]));
  return (
    <>
      <div className={`fixed inset-0 z-[60] bg-ink/30 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`} onClick={() => setOpen(false)} />
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label="My Slip"
        aria-hidden={!open}
        className={`fixed inset-y-0 right-0 z-[61] flex w-[min(420px,100%)] flex-col bg-white shadow-[-20px_0_60px_rgba(28,26,74,0.15)] transition-transform duration-[400ms] ease-[cubic-bezier(.2,.8,.2,1)] focus:outline-none ${open ? "translate-x-0" : "invisible translate-x-full"}`}
      >
        <header className="flex items-center justify-between border-b-2 border-dashed border-hairline px-6 py-5">
          <h3 className="display text-[28px]" style={{ fontStretch: "85%" }}>My Slip</h3>
          <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-full text-2xl hover:bg-canvas" aria-label="Close">&times;</button>
        </header>
        <ul className="flex-1 overflow-y-auto px-6 py-1">
          {pending.length === 0 ? (
            <li className="py-8 text-ink-soft">Your slip is empty. Tap + on anything closing soon to add it.</li>
          ) : (
            pending.map((id) => {
              const i = byId.get(id);
              return (
                <li key={id} className="flex gap-3 border-b border-hairline py-4">
                  <div className="flex-1">
                    <b className="block">{i?.title ?? "Saved opportunity"}</b>
                    {i && <small className="text-sm text-ink-soft">{typeLabel(i.type)}, {closesLine(i.days_left).toLowerCase()}</small>}
                  </div>
                  <button type="button" onClick={() => setInSlip(false, { opportunityId: id }, false)} className="self-start text-sm font-semibold text-ink-soft underline-offset-2 hover:text-ink hover:underline">Remove</button>
                </li>
              );
            })
          )}
        </ul>
        <div className="border-t border-hairline px-6 pb-6 pt-[18px]">
          <Link to="/signup" className="btn-primary h-12 w-full">Join free to keep your slip</Link>
          <p className="mt-2.5 text-center text-sm text-ink-faint">We'll help you with each one, starting with whatever closes first.</p>
        </div>
      </aside>
    </>
  );
}

/* ---------------------------------------------------------------- Mehlo's answers, from the live feed */

function answer(q: string, feed: Feed | null): { text: string; items?: { title: string; note: string }[]; follow: string[] } {
  const s = q.toLowerCase();
  const soon = feed?.closing_soon ?? [];
  const list = (xs: FeedItem[]) => xs.slice(0, 3).map((i) => ({ title: i.title, note: `${i.organisation ? `${i.organisation}. ` : ""}${closesLine(i.days_left)}` }));
  const of = (types: string[]) => soon.filter((i) => types.includes(i.type));
  const count = (types: string[]) => types.reduce((a, t) => a + (feed?.by_type[t] ?? 0), 0);

  if (/free|cost|pay|fee|scam|money/.test(s))
    return { text: "Tumbo is free, and it stays free. Genuine funders and employers never charge you to apply either, so if anyone asks for money, walk away.", follow: ["How does it work?", "What's closing this week?"] };
  if (/gambl|bet|odds|deposit/.test(s))
    return { text: "It's only a name. There's nothing to deposit and nothing to lose. You pick opportunities, and we help you apply for them.", follow: ["How does it work?", "Find me a bursary"] };
  if (!feed)
    return { text: "I'm still loading the latest listings. Ask me again in a moment.", follow: ["Is it really free?"] };
  if (/burs|study|fund|tuition|varsity|university|matric/.test(s)) {
    const xs = of(["bursary"]);
    return { text: `There are ${fmt(count(["bursary"]))} bursaries open right now.${xs.length ? " These close soonest:" : ""} Join free and I'll show you the ones you qualify for.`, items: list(xs), follow: ["What about scholarships?", "Can you help me apply?"] };
  }
  if (/scholar/.test(s)) {
    const xs = of(["scholarship"]);
    return { text: `There are ${fmt(count(["scholarship"]))} scholarships open right now.${xs.length ? " These close soonest:" : ""}`, items: list(xs), follow: ["Find me a bursary", "Can you help me apply?"] };
  }
  if (/learner|intern|apprentic|graduat/.test(s)) {
    const t = ["learnership", "internship", "apprenticeship"];
    return { text: `There are ${fmt(count(t))} learnerships, internships and apprenticeships open.${of(t).length ? " These close soonest:" : ""}`, items: list(of(t)), follow: ["Find me a job", "How does it work?"] };
  }
  if (/job|work|employ|vacanc/.test(s))
    return { text: `There are ${fmt(count(["job"]))} jobs open right now. Upload your CV and I'll match you with the ones that fit, with a note on why.`, items: list(of(["job"])), follow: ["How does it work?", "Is it really free?"] };
  if (/clos|deadline|today|week|soon|urgent/.test(s)) {
    const wk = soon.filter((i) => i.days_left <= 7);
    return { text: `${fmt(feed.closing_week)} close in the next seven days${feed.closing_today ? `, ${fmt(feed.closing_today)} of them today` : ""}. Here are the first few:`, items: list(wk.length ? wk : soon), follow: ["Find me a bursary", "Can you help me apply?"] };
  }
  if (/help|apply|letter|form|motivat/.test(s))
    return { text: "Tap Help me apply on any bursary or scholarship. I read the funder's page, check what they ask for, draft your motivation letter from your real details, and fill in their PDF form for you to check.", follow: ["Is it really free?", "How does it work?"] };
  if (/how|work|start|sign|join|cv/.test(s))
    return { text: "Upload your CV once. We match you with what you qualify for and say why. Add the best ones to your slip, and I'll help you prepare each application before it closes.", follow: ["What's closing this week?", "Is it really free?"] };
  if (/who|mehlo|you/.test(s))
    return { text: "I'm Mehlo, your Tumbo guide. I know what's open, what's closing, and how to apply. Ask me anything.", follow: ["What's closing this week?", "Find me a bursary"] };
  return { text: "I can tell you what's closing, find bursaries, scholarships, learnerships or jobs, and explain how applying works. What are you after?", follow: ["What's closing this week?", "Find me a bursary", "Find me a job"] };
}
