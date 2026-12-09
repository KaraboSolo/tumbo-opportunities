import { Link } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { MehloFace } from "../components/Mehlo";
import { useAuth } from "../lib/auth";

const STEPS: { title: string; text: string }[] = [
  { title: "Tell us about you", text: "Upload a CV or answer a few questions: what you're studying or finished, where you live, what you want to do." },
  { title: "We find what fits", text: "Every day we read bursaries, scholarships, learnerships, internships, graduate programmes, jobs and government posts, then match them to you." },
  { title: "Put it on your slip", text: "Save what you like to My Slip. We count down the closing dates and remind you before they close." },
  { title: "Apply with help", text: "Write a cover or motivation letter, check it for made-up facts, and practise the interview out loud with Mehlo." },
];

const PROMISES: { icon: IconName; title: string; text: string }[] = [
  { icon: "wallet", title: "Free for you, always", text: "No fees, no premium plan, no paying to apply. Anyone asking you to pay for a bursary or a job is a scam." },
  { icon: "shield", title: "Your details stay yours", text: "Your name, email and phone number are never sent to the AI. We never sell your data, and you can delete your account any time." },
  { icon: "check", title: "Real listings only", text: "We link to the official page for every listing and hide ones that have closed, so you don't waste time on dead ends." },
  { icon: "sparkles", title: "AI that helps, not invents", text: "Our letter writer uses only the facts you give it and leaves a [blank] instead of guessing. It never scores you." },
];

export function About() {
  const { session } = useAuth();
  return (
    <div>
      <section className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
        <div className="grid items-end gap-8 md:grid-cols-[minmax(0,1fr)_280px]">
          <div>
            <h1 className="display text-[48px] text-ink sm:text-[76px]">Bet on your future. We'll do the legwork.</h1>
            <p className="mt-5 max-w-2xl text-[18px] text-ink-soft">
              TUMBO Bets is a free South African platform that finds bursaries, learnerships, internships and jobs that
              fit you, keeps your deadlines in one slip, and helps you apply. We borrowed the slip and the countdown from
              the betting apps everyone knows. The only thing you stake is a bit of effort.
            </p>
          </div>
          <div className="hidden md:block"><MehloFace mood="happy" className="w-full" /></div>
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <div className="rounded-[32px] bg-ink p-6 text-white sm:p-10">
          <h2 className="display text-[34px] sm:text-[44px]">Why we built it</h2>
          <div className="mt-5 grid gap-6 text-[17px] text-white/80 md:grid-cols-2">
            <p>
              Opportunities in South Africa are spread across hundreds of websites, PDFs, notice boards and WhatsApp
              forwards. The learners who need them most often hear about them a week after they close.
            </p>
            <p>
              Tumbo puts them in one place, tells you which ones you actually qualify for, and nudges you before the
              deadline. No data-hungry searching, no guessing, no missing out because nobody told you.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <h2 className="display text-[34px] text-ink sm:text-[44px]">How it works</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card">
              <span className="display grid h-11 w-11 place-items-center rounded-full bg-go text-[22px] text-ink">{i + 1}</span>
              <h3 className="mt-4 text-[18px] font-bold text-ink">{s.title}</h3>
              <p className="mt-1 text-[15px] text-ink-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <h2 className="display text-[34px] text-ink sm:text-[44px]">What we promise</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {PROMISES.map((p) => (
            <div key={p.title} className="flex gap-4 rounded-3xl bg-white p-5 shadow-card">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-go-soft text-go-ink"><Icon name={p.icon} /></span>
              <div>
                <h3 className="text-[18px] font-bold text-ink">{p.title}</h3>
                <p className="mt-1 text-[15px] text-ink-soft">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <div className="grid items-center gap-6 rounded-[32px] bg-lilac p-6 sm:p-10 md:grid-cols-[120px_minmax(0,1fr)]">
          <MehloFace mood="idle" className="w-24 md:w-full" />
          <div>
            <h2 className="display text-[30px] text-ink sm:text-[38px]">Meet Mehlo</h2>
            <p className="mt-2 max-w-2xl text-[17px] text-ink-soft">
              Mehlo comes from amehlo, isiZulu for “eyes”. Mehlo keeps an eye on what's open, answers your questions on the home page,
              and plays the interviewer when you want to practise. Type or talk, whatever's easier.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-5 rounded-[32px] bg-go p-6 sm:flex-row sm:items-center sm:p-10">
          <div>
            <h2 className="display text-[30px] text-ink sm:text-[40px]">Ready to build your slip?</h2>
            <p className="mt-1 text-[17px] text-ink">It takes about two minutes, and it's free.</p>
          </div>
          <Link to={session ? "/matches" : "/signup"} className="btn-ink h-12 px-6 text-[16px]">{session ? "See my matches" : "Join free"}</Link>
        </div>
      </section>
    </div>
  );
}
