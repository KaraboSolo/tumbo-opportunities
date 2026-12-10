// Blog posts. The authors are placeholder people for the prototype, not real profiles: swap in real
// writers (with their permission) before launch.
export type Block =
  | { p: string }
  | { h: string }
  | { list: string[] }
  | { tip: string };

export interface Author { name: string; title: string; company: string; handle: string; initials: string; tint: string }
export interface Post {
  slug: string;
  title: string;
  dek: string;
  date: string;
  minutes: number;
  tag: string;
  author: Author;
  /** A short vertical video shown at the top of the post. */
  video?: { src: string; poster: string; caption: string };
  body: Block[];
}

export const POSTS: Post[] = [
  {
    slug: "build-a-bursary-slip",
    title: "Don't go all-in on one bursary: how to build a slip that pays your fees",
    dek: "One application is a hope. Six good ones is a plan. Here's how to spread your chances without burning out.",
    date: "2026-12-04",
    minutes: 6,
    tag: "Bursaries",
    author: { name: "Lerato Mokoena", title: "Bursary and Funding Advisor", company: "Placeholder author", handle: "lerato-mokoena", initials: "LM", tint: "#2dc163" },
    body: [
      { p: "Every year we meet matrics who applied for exactly one bursary. Usually the big, famous one their whole class applied for. When the rejection email lands in March, there's no plan B, and most of the other deadlines have already closed." },
      { p: "Funders turn down far more people than they accept, and often for reasons that have nothing to do with you: a quota was full, they only took students from two provinces this year, the budget shrank. You can't control that. What you can control is how many good shots you take." },
      { h: "Pick a mix, like a good slip" },
      { p: "Think of your applications as a slip with a few different kinds of picks on it. Aim for six to ten, spread like this:" },
      { list: [
        "Two or three big names: the well-known corporate bursaries. Huge competition, but worth it.",
        "Three or four in your field: SETAs, professional bodies and smaller companies that fund your exact course. Fewer people find these.",
        "One or two close to home: municipalities, provincial departments and local trusts that fund learners from your area.",
        "NSFAS, always, if your household qualifies. It isn't either-or: many students hold NSFAS and a top-up bursary.",
      ] },
      { tip: "On Tumbo, add every one you're serious about to My Slip. We'll count down each closing date so nothing sneaks past you." },
      { h: "Read the small print before you pick" },
      { p: "A bursary that needs 70% for Maths when you're on 58% isn't a long shot, it's a lost shot. Check three things before you spend an evening on an application: the minimum marks, the fields it funds, and whether there's a work-back agreement (working for the funder for a year per year of funding). Work-back is often a great deal, but know what you're signing." },
      { h: "Reuse, don't copy-paste" },
      { p: "Ten applications don't mean ten letters written from scratch. Write one strong motivation letter about who you are and why you chose your field. Then, for each funder, rewrite the first and last paragraph so it speaks to them: their industry, their values, why their bursary specifically. Funders can smell a letter written for someone else." },
      { h: "Keep your documents game-ready" },
      { p: "Most last-minute panic comes from documents, not essays. Make a folder now with certified copies of your ID, your latest results, proof of household income and your parents' or guardians' IDs. Certify them at a police station, it's free. Scan them clearly. When a deadline is two days away, you'll be the calm one." },
      { p: "One application is a hope. A full slip of good, well-chosen applications is a plan. Build the plan." },
    ],
  },
  {
    slug: "learnership-or-internship",
    title: "Learnership or internship? Pick the right game before you play",
    dek: "They sound the same and both pay a stipend, but they lead to very different places. A recruiter explains which one fits you.",
    date: "2026-11-27",
    minutes: 5,
    tag: "Careers",
    author: { name: "Thabo Nkosi", title: "Talent Acquisition Specialist", company: "Placeholder author", handle: "thabo-nkosi", initials: "TN", tint: "#ffce3a" },
    video: { src: "/blog/learnership-or-internship.mp4", poster: "/blog/learnership-or-internship.jpg", caption: "Learnership or internship, in 50 seconds" },
    body: [
      { p: "Every week someone asks me which is better, a learnership or an internship. It's like asking whether football or cricket is better. Depends what you're good at, and what you want at the final whistle." },
      { h: "Learnerships: learn, work, get a qualification" },
      { p: "A learnership is a structured programme, usually registered with a SETA, that mixes classroom learning with work at a company. At the end you get a recognised qualification on the NQF. Most run for about 12 months and pay a monthly stipend." },
      { list: [
        "Great if you have matric (sometimes even Grade 10 or 11) but no post-school qualification yet.",
        "You walk away with a certificate and real work experience on your CV.",
        "Common fields: business administration, IT end-user computing, call centre, retail, engineering trades.",
      ] },
      { h: "Internships: you've got the qualification, now get the experience" },
      { p: "An internship is mostly for people who've already finished a diploma or degree and need workplace experience. No new qualification at the end, but often a clearer road to a permanent job at the same company, and sometimes a higher stipend." },
      { tip: "Graduate programmes are the premium version of an internship: rotations across teams, training and mentors. They close early, often mid-year for the following January." },
      { h: "Which one should go on your slip?" },
      { list: [
        "Only matric? Learnerships first. They're built for you.",
        "Finished a diploma or degree? Internships and graduate programmes.",
        "Studying part-time? Look for learnerships in your field: they count as experience and the stipend helps.",
      ] },
      { h: "Spot the fakes" },
      { p: "A real learnership or internship never asks you to pay a fee to apply, to be placed, or for training materials. If someone wants R350 for a “registration fee”, walk away and report it. Every listing on Tumbo links back to the official source so you can check." },
      { p: "Pick the game that suits where you are now. You can always change sports later." },
    ],
  },
  {
    slug: "closing-soon-game-plan",
    title: "Closing soon: a 7-day game plan for any application",
    dek: "Found the perfect opportunity and it closes on Friday? Don't panic. Here's what to do each day so you submit something you're proud of.",
    date: "2026-11-19",
    minutes: 4,
    tag: "Applying",
    author: { name: "Ayanda Dlamini", title: "Career Coach and Former Bursary Recipient", company: "Placeholder author", handle: "ayanda-dlamini", initials: "AD", tint: "#f1e6fb" },
    body: [
      { p: "Here's a secret: most applications are submitted in the last 48 hours, and most of the mistakes happen there too. Wrong document, blank page, email bounced. If you've got a week, you've got time to do it properly." },
      { h: "Day 1: read everything, twice" },
      { p: "Read the full advert and the official page, not just the WhatsApp screenshot. Write down every document they want, the format (PDF? one file?), where to send it and the exact closing time. 23:59 and 12:00 are not the same deadline." },
      { h: "Day 2: documents" },
      { p: "Get certified copies sorted. If a document is missing, today is when you find out, not on Thursday night." },
      { h: "Days 3 and 4: CV and letter" },
      { p: "Update your CV so the most relevant things sit at the top. Write your letter for this opportunity, not a generic one. Use specifics: a project, a mark you're proud of, why this company." },
      { tip: "Our free AI tools can draft your CV and letter in minutes. They only use the facts you give them and leave a [blank] where something's missing, so nothing is made up." },
      { h: "Day 5: get a second pair of eyes" },
      { p: "Ask a teacher, a cousin who's working, anyone who reads carefully. Read your letter out loud. If a sentence doesn't sound like you, change it." },
      { h: "Day 6: submit" },
      { p: "Yes, a day early. Websites crash on deadline day, and email attachments bounce. Submitting early is the single best move on this list." },
      { h: "Day 7: confirm and move on" },
      { p: "Check you received a confirmation. Screenshot it. Then put the next opportunity on your slip and start again. The more good applications you send, the better your odds of hearing that yes." },
    ],
  },
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);
export const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
