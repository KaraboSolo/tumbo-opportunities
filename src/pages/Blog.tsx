import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { type Author, type Block, fmtDate, type Post, POSTS, postBySlug } from "../content/blog";

function Avatar({ a, size = 44 }: { a: Author; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-extrabold text-ink"
      style={{ width: size, height: size, background: a.tint, fontSize: size * 0.36 }} aria-hidden>
      {a.initials}
    </span>
  );
}

/** LinkedIn-style author card. Placeholder people for now, so there's no outbound link. */
function AuthorCard({ a }: { a: Author }) {
  return (
    <div className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-card">
      <Avatar a={a} size={52} />
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-bold text-ink">{a.name}</p>
        <p className="text-[14px] text-ink-soft">{a.title}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-faint">
          <span className="grid h-4 w-4 place-items-center rounded-[3px] bg-[#0a66c2] text-[10px] font-extrabold leading-none text-white">in</span>
          linkedin.com/in/{a.handle}
        </p>
      </div>
    </div>
  );
}

export function Blog() {
  const [lead, ...rest] = POSTS;
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <header className="max-w-2xl">
        <h1 className="display text-[44px] text-ink sm:text-[64px]">The Tumbo blog</h1>
        <p className="mt-3 text-[17px] text-ink-soft">Tips, tactics and straight talk on bursaries, learnerships and landing the job.</p>
      </header>

      <Link to={`/blog/${lead.slug}`} className="group mt-10 grid overflow-hidden rounded-[32px] bg-ink text-white md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="p-6 sm:p-10">
          <span className="rounded-full bg-go px-3 py-1 text-[13px] font-bold text-ink">{lead.tag}</span>
          <h2 className="display mt-5 text-[34px] leading-[1] sm:text-[48px]">{lead.title}</h2>
          <p className="mt-4 max-w-xl text-[17px] text-white/75">{lead.dek}</p>
          <div className="mt-6 flex items-center gap-3">
            <Avatar a={lead.author} />
            <div className="text-[14px]">
              <p className="font-bold">{lead.author.name}</p>
              <p className="text-white/60">{fmtDate(lead.date)}, {lead.minutes} min read</p>
            </div>
          </div>
        </div>
        <div className="relative hidden min-h-[260px] md:block" aria-hidden>
          <Ticket />
        </div>
      </Link>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {rest.map((p) => (
          <Link key={p.slug} to={`/blog/${p.slug}`} className="group flex flex-col rounded-[28px] bg-white p-6 shadow-card transition hover:shadow-lift">
            <span className="self-start rounded-full bg-lilac px-3 py-1 text-[13px] font-bold text-brand">{p.tag}</span>
            <h2 className="mt-4 text-[24px] font-extrabold leading-tight text-ink group-hover:underline">{p.title}</h2>
            <p className="mt-2 flex-1 text-[15px] text-ink-soft">{p.dek}</p>
            <div className="mt-5 flex items-center gap-3">
              <Avatar a={p.author} size={38} />
              <div className="text-[13px]">
                <p className="font-bold text-ink">{p.author.name}</p>
                <p className="text-ink-faint">{fmtDate(p.date)}, {p.minutes} min read</p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** A slip-shaped illustration for the lead post. */
function Ticket() {
  return (
    <div className="absolute inset-0 grid place-items-center bg-brand/40 p-8">
      <div className="w-full max-w-[260px] rotate-[-4deg] rounded-2xl bg-white p-5 text-ink shadow-lift">
        <p className="flex items-center gap-2 text-[15px] font-extrabold"><Icon name="slip" className="h-5 w-5" />My Slip</p>
        {["Big-name bursary", "Bursary in my field", "Municipal bursary", "NSFAS"].map((t, i) => (
          <div key={t} className="mt-3 flex items-center justify-between border-t border-dashed border-hairline pt-3 text-[14px] font-semibold">
            {t}
            <span className={`h-3 w-3 rounded-full ${i === 3 ? "bg-go" : "bg-sun"}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Body({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-5 text-[18px] leading-[1.7] text-ink-soft">
      {blocks.map((b, i) =>
        "h" in b ? <h2 key={i} className="pt-4 text-[24px] font-extrabold leading-tight text-ink">{b.h}</h2>
        : "list" in b ? (
          <ul key={i} className="space-y-2.5">
            {b.list.map((li) => (
              <li key={li} className="flex gap-3"><span className="mt-[11px] h-2 w-2 shrink-0 rounded-full bg-go" />{li}</li>
            ))}
          </ul>
        )
        : "tip" in b ? (
          <aside key={i} className="flex gap-3 rounded-3xl bg-sun-soft p-5 text-[16px] text-ink">
            <Icon name="sparkles" className="mt-0.5 h-5 w-5 shrink-0" />{b.tip}
          </aside>
        )
        : <p key={i}>{b.p}</p>,
      )}
    </div>
  );
}

export function BlogPost() {
  const { slug = "" } = useParams();
  const post = postBySlug(slug);
  if (!post) return <Navigate to="/blog" replace />;
  const others = POSTS.filter((p) => p.slug !== post.slug);
  return (
    <article className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
      <Link to="/blog" className="btn-ghost -ml-3"><Icon name="chevronLeft" className="h-4 w-4" />All posts</Link>
      <div className="mx-auto mt-4 max-w-[720px]">
        {post.video && <BlogVideo video={post.video} />}
        <span className="rounded-full bg-lilac px-3 py-1 text-[13px] font-bold text-brand">{post.tag}</span>
        <h1 className="display mt-5 text-[40px] text-ink sm:text-[58px]">{post.title}</h1>
        <p className="mt-4 text-[20px] text-ink-soft">{post.dek}</p>
        <p className="mt-4 text-[14px] text-ink-faint">{fmtDate(post.date)}, {post.minutes} min read</p>
        <div className="mt-6"><AuthorCard a={post.author} /></div>
        <div className="mt-10"><Body blocks={post.body} /></div>

        <div className="mt-12 rounded-[28px] bg-go p-6 sm:p-8">
          <h2 className="display text-[28px] text-ink sm:text-[34px]">Put it into play</h2>
          <p className="mt-1 text-[16px] text-ink">Build a CV, write a motivation letter or practise your interview, free and without signing up.</p>
          <Link to="/tools" className="btn-ink mt-4">Try the free AI tools</Link>
        </div>

        <h2 className="mt-14 text-[20px] font-extrabold text-ink">Keep reading</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {others.map((p) => (
            <Link key={p.slug} to={`/blog/${p.slug}`} className="rounded-3xl bg-white p-5 shadow-card transition hover:shadow-lift">
              <p className="text-[13px] font-bold text-brand">{p.tag}</p>
              <p className="mt-1 text-[17px] font-bold leading-snug text-ink">{p.title}</p>
              <p className="mt-2 text-[13px] text-ink-faint">{p.author.name}</p>
            </Link>
          ))}
        </div>
      </div>
    </article>
  );
}

const Speaker = ({ muted }: { muted: boolean }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
    {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
  </svg>
);

/**
 * The post's video: plays silently on a loop like a feed, with a sound button. Turning the sound on the first
 * time starts it from the beginning so nothing is missed. Pauses when scrolled away; no autoplay for people
 * who've asked for less motion.
 */
function BlogVideo({ video }: { video: NonNullable<Post["video"]> }) {
  const ref = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const heard = useRef(false);

  useEffect(() => {
    const v = ref.current, el = box.current;
    if (!v || !el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !still && (v.muted || heard.current)) v.play().catch(() => setPaused(true));
      else if (!e.isIntersecting) v.pause();
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const toggleSound = () => {
    const v = ref.current;
    if (!v) return;
    if (v.muted) {
      if (!heard.current) { v.currentTime = 0; heard.current = true; }
      v.muted = false;
      v.play().catch(() => {});
    } else {
      v.muted = true;
    }
    setMuted(v.muted);
  };
  const togglePlay = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {}); else v.pause();
  };

  return (
    <figure ref={box} className="mx-auto mb-8 w-full max-w-[380px]">
      <div className="relative overflow-hidden rounded-[28px] bg-ink shadow-lift">
        <video ref={ref} src={video.src} poster={video.poster} muted loop playsInline preload="metadata"
          aria-label={video.caption} onClick={togglePlay}
          onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
          className="block aspect-[9/16] max-h-[78vh] w-full cursor-pointer object-cover" />
        {paused && (
          <button type="button" onClick={togglePlay} aria-label="Play video"
            className="absolute inset-0 grid place-items-center bg-ink/20">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-white/90 text-ink shadow-lift">
              <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" /></svg>
            </span>
          </button>
        )}
        <button type="button" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? "Turn sound on" : "Turn sound off"}
          className={`absolute bottom-4 right-4 inline-flex h-11 items-center gap-2 rounded-full pl-3 pr-4 text-[14px] font-bold shadow-lift backdrop-blur-md transition active:scale-95 ${
            muted ? "bg-white/90 text-ink" : "bg-ink/70 text-white ring-1 ring-white/30"}`}>
          {muted && <span className="absolute inset-0 animate-ping rounded-full bg-white/40 [animation-iteration-count:3]" aria-hidden="true" />}
          <span className="relative flex items-center gap-2"><Speaker muted={muted} />{muted ? "Tap for sound" : "Sound on"}</span>
        </button>
      </div>
      <figcaption className="mt-2 text-center text-[13px] text-ink-faint">{video.caption}</figcaption>
    </figure>
  );
}
