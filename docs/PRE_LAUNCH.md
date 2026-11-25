# Before a public launch

Everything here is fine for the proof of concept and must change, or be checked, before real users arrive.
From OPPORTUNITIES_AND_CRAWLER_SPEC.md sections 2 and 17, plus what we learned building it.

## Crawler and sources

- [ ] **Set `RESPECT_ROBOTS = true`** (GitHub variable). Until then robots.txt is only logged: the admin Crawler page shows every `robots_would_block` event, so fix those sources first.
- [ ] **Check each source's terms of use** and record it in Admin > Crawler > Sources (`terms_status`: ok, ask_permission, manual_only). All 14 start as `unchecked`.
- [ ] **Adzuna licence.** Commercial use is allowed only during a 14-day trial; a revenue-generating product needs a licence. Ask about higher API limits and direct apply links at the same time. Also confirm the Adzuna attribution format (logo, at least 116 x 23 px, linked).
- [ ] **MICT SETA** serves a bot-verification page. Ask MICT SETA for permission or a feed; do not work around it.
- [ ] **YES (yes4youth)** has no public listings (portal login only) and **SAYouth** may need a login. Partner or data-sharing agreements, not crawling.
- [ ] **merSETA, Services SETA and the Transnet bursary portal** were unreachable from a South African test connection (timeouts, TLS handshake). Check how they behave from GitHub's runners; correct URLs in the registry.
- [ ] **NYDA** links to other organisations through short links; every NYDA item goes to review. Decide whether NYDA stays a source.
- [ ] Turn `auto_approve` on per source only after its output has looked right for a few weeks.
- [ ] Watch the crawler health email (daily at 09:00 SAST if no crawl finished in 3 days). Public repos: scheduled workflows stop after 60 days without activity.

## People and data (POPIA)

- [ ] **Legal review of the under-18 flow.** Students under 18 must have a parent or guardian's consent before their details are kept (onboarding asks age first, then guardian name, contact and consent). Get advice on whether the guardian must be verified.
- [ ] **Sensitive-data consent text** (household income, disability, other). Shown in onboarding and stored with `sensitive_consent_at`. Have it reviewed. Disability is never used to filter or rank and never sent to Gemini.
- [ ] **Privacy policy**: the current page is placeholder wording. Add the crawler sources, Gemini as a processor, guardian consent, and how to delete data.
- [ ] **Unconfirmed emails get job alerts** (changed 2026-11-21 for the prototype). Because signup has no email confirmation, anyone could enter someone else's address and that person would receive digests. Before launch, decide whether to require confirmation again (one line in `send-notifications`), and watch bounce and spam-complaint rates in Zoho CPaaS, which affect deliverability. Every digest keeps its one-click pause link.
- [ ] WhatsApp number verification before any WhatsApp message (phase 2).

## AI

- [ ] **Gemini billing**: use a paid-tier key (free-tier terms may allow Google to use submitted content). The prototype key ran out of prepaid credit on 2026-11-10.
- [ ] Run the eval set (`evals/run.ts`) for both candidate models and pick on the results; re-run after every prompt or model change.
- [ ] Confirm the thinking setting per model (`GEMINI_THINKING_LEVEL` / `GEMINI_THINKING_BUDGET`).

## Platform

- [ ] Supabase: production project, backups, email confirmation decision, CAPTCHA (Turnstile) on signup.
- [ ] Netlify: production `SITE_URL` in Supabase Auth and the function secrets.
- [ ] Rotate `CRON_SECRET`, `CRAWLER_SECRET` and `UNSUBSCRIBE_SECRET` for production.
