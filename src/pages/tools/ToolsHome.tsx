import { Link } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { useAuth } from "../../lib/auth";
import { TOOLS } from "./shared";

export function ToolsHome() {
  const { session } = useAuth();
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <header className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full bg-sun px-3 py-1.5 text-[14px] font-bold text-ink">
            <Icon name="sparkles" className="h-4 w-4" />Free for everyone, no sign-up
          </p>
          <h1 className="display mt-5 text-[48px] text-ink sm:text-[76px]">Free AI tools to get your application game-ready.</h1>
          <p className="mt-4 max-w-2xl text-[18px] text-ink-soft">
            Build a CV, write a motivation letter, prepare for the interview and send the email. Every tool uses only
            what you tell it and leaves a [blank] where a fact is missing, so nothing is made up.
          </p>
        </div>
      </header>

      <div className="mt-10 grid gap-5 md:grid-cols-2">
        {TOOLS.map((t) => (
          <Link key={t.to} to={t.to}
            className={`group relative flex min-h-[230px] flex-col overflow-hidden rounded-[32px] ${t.bg} p-6 text-ink transition hover:-translate-y-0.5 hover:shadow-lift sm:p-8`}>
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/70"><Icon name={t.icon} className="h-7 w-7" /></span>
            <h2 className="display mt-6 text-[32px] sm:text-[38px]">{t.title}</h2>
            <p className="mt-2 max-w-md flex-1 text-[16px] text-ink/80">{t.text}</p>
            <div className="mt-6 flex items-center justify-between gap-3">
              <span className={`rounded-full px-3 py-1 text-[13px] font-bold ${t.chip}`}>{t.formats}</span>
              <span className="inline-flex items-center gap-1 text-[15px] font-bold">
                Start<Icon name="chevronRight" className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      <section className="mt-10 grid gap-4 md:grid-cols-3">
        {[
          { icon: "shield" as const, title: "Your name stays with you", text: "Your name, email and phone number are added on your device. They're never sent to the AI." },
          { icon: "clock" as const, title: "Gone after 3 hours", text: "We don't save anything you make here. It's kept in this browser for 3 hours so a reload doesn't lose it, then deleted." },
          { icon: "check" as const, title: "Check before you send", text: "AI can get things wrong. Read every word, fill in the [blanks] and make it sound like you." },
        ].map((c) => (
          <div key={c.title} className="flex gap-3 rounded-3xl bg-white p-5 shadow-card">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-canvas text-ink"><Icon name={c.icon} /></span>
            <div>
              <h3 className="text-[16px] font-bold text-ink">{c.title}</h3>
              <p className="mt-0.5 text-[14px] text-ink-soft">{c.text}</p>
            </div>
          </div>
        ))}
      </section>

      {!session && (
        <section className="mt-10 flex flex-col items-start justify-between gap-4 rounded-[32px] bg-ink p-6 text-white sm:flex-row sm:items-center sm:p-8">
          <div>
            <h2 className="display text-[28px] sm:text-[34px]">Want it saved, and matched to real opportunities?</h2>
            <p className="mt-1 text-white/75">Join free to keep your letters, track deadlines on My Slip and practise interviews out loud with Mehlo.</p>
          </div>
          <Link to="/signup" className="btn-primary h-12 px-6">Join free</Link>
        </section>
      )}
    </div>
  );
}
