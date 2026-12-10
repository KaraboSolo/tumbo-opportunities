// Emails a digest of new (daily) matches to each user who wants them.
// Digests go to the contact email whether or not it has been confirmed (owner's decision,
// 2026-11-21; see docs/PRE_LAUNCH.md). notified_at is set only on success.
// Expired or closed opportunities are never emailed (addendum section 7).
// Body: { retry?: true } - hourly retry: only users whose last attempt today failed (max 3 tries).
// Members who allowed notifications on a device also get one web push per daily run. WhatsApp is phase 2.
import { adminClient, json, requireCron, serve } from "../_shared/http.ts";
import { digestEmail, firstName, formatSalary, sendEmail } from "../_shared/email.ts";
import { pushToUser } from "../_shared/push.ts";
import { settingOn } from "../_shared/candidate.ts";

const TYPE_LABEL: Record<string, string> = {
  bursary: "bursary", scholarship: "scholarship", learnership: "learnership", internship: "internship",
  apprenticeship: "apprenticeship", graduate_programme: "graduate programme", job: "job",
};

/** One short notification for the whole batch: the best match by name, and a count of the rest. */
function pushFor(rows: Row[]) {
  const top = rows[0].opportunities;
  const more = rows.length - 1;
  const closes = top.closing_date
    ? `, closes ${new Date(`${top.closing_date}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}`
    : "";
  return {
    title: rows.length === 1 ? `New ${TYPE_LABEL[top.type] ?? "match"} for you` : `${rows.length} new matches for you`,
    body: `${top.title}${top.organisation ? `, ${top.organisation}` : ""}${closes}${more > 0 ? `. Plus ${more} more.` : "."}`,
    url: "/matches",
    tag: "matches",
  };
}

const MAX_JOBS = 5;
const MAX_ATTEMPTS = 3;

interface Row {
  id: number;
  user_id: string;
  score: number;
  reason: string;
  closed: boolean;
  opportunities: {
    type: string;
    title: string;
    organisation: string | null;
    location_display: string | null;
    salary_min: number | null;
    salary_max: number | null;
    salary_is_predicted: boolean;
    stipend_text: string | null;
    funding_text: string | null;
    closing_date: string | null;
    withdrawn: boolean;
    verification_status: string | null;
    apply_url: string | null;
    source_url: string | null;
    source_name: string | null;
  };
}

function money(o: Row["opportunities"]): string | null {
  if (o.type === "job") return formatSalary(o.salary_min, o.salary_max, o.salary_is_predicted);
  if (o.type === "bursary" || o.type === "scholarship") return o.funding_text;
  return o.stipend_text;
}

const closingLine = (date: string | null) =>
  date ? `Closes ${new Date(`${date}T00:00:00`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}` : null;

serve(async (req) => {
  requireCron(req);
  const body = await req.json().catch(() => ({}));
  const db = adminClient();
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const today = new Date().toISOString().slice(0, 10);

  const { data: pending, error } = await db
    .from("matches")
    .select(
      "id, user_id, score, reason, closed, opportunities(type, title, organisation, location_display, salary_min, salary_max, salary_is_predicted, stipend_text, funding_text, closing_date, withdrawn, verification_status, apply_url, source_url, source_name)",
    )
    .is("notified_at", null)
    .eq("source", "daily")
    .gte("created_at", since)
    .order("score", { ascending: false })
    .limit(5000);
  if (error) throw error;

  // Anything that has closed or been withdrawn since it was matched is never sent, and neither is
  // anything not yet confirmed on an official page (its verified record is matched and sent later).
  const rows = (pending ?? []) as unknown as Row[];
  const stale = rows.filter((r) => r.closed || r.opportunities.withdrawn || r.opportunities.verification_status === "unverified" ||
    (r.opportunities.closing_date && r.opportunities.closing_date < today));
  if (stale.length > 0) {
    await db.from("matches").update({ notified_at: new Date().toISOString() }).in("id", stale.map((r) => r.id));
  }

  const byUser = new Map<string, Row[]>();
  for (const row of rows.filter((r) => !stale.includes(r))) {
    byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]);
  }
  if (byUser.size === 0) return json({ sent: 0, failed: 0, skipped: 0, closed_skipped: stale.length });

  const { data: profiles, error: pError } = await db
    .from("profiles")
    .select("id, full_name, contact_email, notify_email, notify_push, notifications_paused")
    .in("id", [...byUser.keys()]);
  if (pError) throw pError;

  const { data: logs } = await db
    .from("notification_log")
    .select("user_id, status")
    .eq("channel", "email")
    .eq("kind", "digest")
    .gte("created_at", today)
    .in("user_id", [...byUser.keys()]);
  const attempts = new Map<string, { failed: number; sent: boolean }>();
  for (const l of logs ?? []) {
    const a = attempts.get(l.user_id) ?? { failed: 0, sent: false };
    if (l.status === "failed") a.failed++;
    if (l.status === "sent") a.sent = true;
    attempts.set(l.user_id, a);
  }

  // Push goes once per daily run (not on email retries), to members who've allowed it on a device.
  const pushOn = !body.retry && await settingOn("push_enabled");
  const { data: pushedToday } = pushOn
    ? await db.from("notification_log").select("user_id").eq("channel", "push").eq("status", "sent")
      .gte("created_at", today).in("user_id", [...byUser.keys()])
    : { data: [] };
  const alreadyPushed = new Set((pushedToday ?? []).map((r) => r.user_id));

  let sent = 0, failed = 0, skipped = 0, pushed = 0;
  for (const p of profiles ?? []) {
    const userRows = byUser.get(p.id)!;
    const a = attempts.get(p.id) ?? { failed: 0, sent: false };
    const wantsEmail = p.notify_email && !p.notifications_paused && p.contact_email;

    let pushedNow = false;
    if (pushOn && p.notify_push && !p.notifications_paused && !alreadyPushed.has(p.id)) {
      try {
        const n = await pushToUser(p.id, pushFor(userRows));
        if (n > 0) {
          pushedNow = true;
          pushed++;
          await db.from("notification_log").insert({ user_id: p.id, channel: "push", kind: "digest", status: "sent" });
        }
      } catch (err) {
        console.error(`push for a user failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    // Email off but the push arrived: these matches have been announced.
    if (!wantsEmail && pushedNow) {
      await db.from("matches").update({ notified_at: new Date().toISOString() }).in("id", userRows.map((r) => r.id));
    }

    if (!wantsEmail || a.failed >= MAX_ATTEMPTS || (body.retry && a.failed === 0)) {
      skipped++;
      continue;
    }

    const items = userRows.slice(0, MAX_JOBS).map((r) => ({
      type: r.opportunities.type,
      title: r.opportunities.title,
      organisation: r.opportunities.organisation,
      location_display: r.opportunities.location_display,
      money: money(r.opportunities),
      closing: closingLine(r.opportunities.closing_date),
      reason: r.reason,
      apply_url: r.opportunities.apply_url ?? r.opportunities.source_url ?? "",
      source_name: r.opportunities.source_name,
    }));
    const email = await digestEmail(p.id, firstName(p.full_name), items);

    try {
      const messageId = await sendEmail(p.contact_email, email.subject, email.html, email.text);
      // The digest links to "See all my matches", so every pending match counts as notified.
      await db.from("matches").update({ notified_at: new Date().toISOString() }).in("id", userRows.map((r) => r.id));
      await db.from("notification_log").insert({
        user_id: p.id, channel: "email", kind: "digest", status: "sent", provider_message_id: messageId,
      });
      sent++;
    } catch (err) {
      await db.from("notification_log").insert({
        user_id: p.id, channel: "email", kind: "digest", status: "failed",
        error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      });
      failed++;
    }
  }

  return json({ sent, failed, skipped, pushed, closed_skipped: stale.length });
});
