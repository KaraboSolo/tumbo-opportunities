import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { MehloFace } from "../components/Mehlo";

const EXCUSES = [
  "Our events team is still warming up on the bench.",
  "The calendar is so empty, Mehlo can hear an echo.",
  "We booked a venue. Then we remembered we hadn't planned an event.",
  "Somebody said “let's circle back” and we're still circling.",
  "The snacks are ready. Everything else is loading.",
];

export function Events() {
  const [i, setI] = useState(0);
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <header className="max-w-2xl">
        <h1 className="display text-[44px] text-ink sm:text-[64px]">Events and news</h1>
        <p className="mt-3 text-[17px] text-ink-soft">
          Open days, career expos, bursary info sessions and Tumbo news, all in one place.
        </p>
      </header>

      <section className="relative mt-10 overflow-hidden rounded-[32px] bg-ink px-6 py-12 text-white sm:px-12 sm:py-16">
        {/* An empty fixtures board */}
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: "repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 56px)" }} />
        <div className="relative grid items-center gap-10 md:grid-cols-[minmax(0,1fr)_260px]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[14px] font-semibold">
              <span className="h-2 w-2 rounded-full bg-white/40" />Nothing live right now
            </p>
            <h2 className="display mt-5 text-[40px] sm:text-[56px]">Oops, no upcoming events yet.</h2>
            <p key={i} className="mt-4 max-w-lg animate-rise text-[18px] text-white/80">{EXCUSES[i]}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" className="btn bg-white text-ink hover:bg-white/90" onClick={() => setI((n) => (n + 1) % EXCUSES.length)}>
                <Icon name="refresh" className="h-4 w-4" />Give me another excuse
              </button>
              <Link to="/tools" className="btn-primary">Use the free AI tools instead</Link>
            </div>
          </div>
          <div className="mx-auto w-[200px] md:w-full">
            <MehloFace mood="thinking" className="w-full" />
          </div>
        </div>
      </section>

      <section className="mt-12 grid gap-4 md:grid-cols-3">
        {[
          { icon: "calendar" as const, title: "Open days and expos", text: "University open days, career expos and info sessions near you, with dates you can add to your calendar." },
          { icon: "sparkles" as const, title: "Tumbo news", text: "New features, new funders on board and the occasional update from Mehlo." },
          { icon: "users" as const, title: "Run an event?", text: "If you host something for matrics, students or job seekers, we'd love to list it here for free." },
        ].map((c) => (
          <div key={c.title} className="card">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-lilac text-brand"><Icon name={c.icon} /></span>
            <h3 className="mt-4 text-[18px] font-bold text-ink">{c.title}</h3>
            <p className="mt-1 text-[15px] text-ink-soft">{c.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
