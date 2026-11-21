// Daily (pg_cron): alert by email when no crawl has finished in the last 3 days
// (addendum section 11). Scheduled GitHub workflows can be delayed, skipped or disabled.
import { adminClient, env, isAiPaused, json, requireCron, serve } from "../_shared/http.ts";
import { sendEmail } from "../_shared/email.ts";

const STALE_DAYS = 3;

serve(async (req) => {
  requireCron(req);
  // No crawls are expected while an admin has paused AI processing.
  if (await isAiPaused()) return json({ paused: true, skipped: "health-check" });
  const db = adminClient();
  const since = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString();

  const { data: recent } = await db
    .from("crawl_runs")
    .select("id, finished_at")
    .not("finished_at", "is", null)
    .gte("finished_at", since)
    .limit(1);
  if (recent && recent.length > 0) return json({ healthy: true });

  const { data: last } = await db
    .from("crawl_runs")
    .select("started_at, finished_at, errors")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Admin emails, plus the company contact address.
  const { data: admins } = await db.from("admins").select("user_id");
  const emails = new Set<string>();
  for (const a of admins ?? []) {
    const { data } = await db.auth.admin.getUserById(a.user_id);
    if (data.user?.email) emails.add(data.user.email);
  }
  const contact = env("COMPANY_CONTACT", "").match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0];
  if (contact) emails.add(contact);

  const lastLine = last
    ? `The last crawl started ${last.started_at}${last.finished_at ? ` and finished ${last.finished_at}` : " and never finished"}.`
    : "No crawl has ever run.";
  const text = [
    `No crawl has finished in the last ${STALE_DAYS} days.`,
    lastLine,
    "",
    "Check the Crawl workflow in GitHub Actions (scheduled workflows can be delayed, skipped, or disabled after 60 days without repository activity), then run it by hand from the Actions tab.",
    `Admin: ${env("SITE_URL")}/admin/crawler`,
  ].join("\n");

  const sent: string[] = [];
  for (const to of emails) {
    try {
      await sendEmail(to, "Crawler alert: no successful crawl in 3 days", `<pre style="font-family:inherit">${text}</pre>`, text);
      sent.push(to);
    } catch (err) {
      console.error(`health alert failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await db.from("notification_log").insert({ channel: "email", kind: "crawler_alert", status: sent.length ? "sent" : "failed" });
  return json({ healthy: false, alerted: sent.length });
});
