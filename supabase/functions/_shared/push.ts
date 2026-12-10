// Web push (VAPID) to members' devices. Dead subscriptions (404 or 410 from the push service) are removed.
import webpush from "npm:web-push@3.6.7";
import { adminClient } from "./http.ts";

let ready = false;
function setup() {
  if (ready) return;
  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT") ?? "https://tumbojobs.gptechsupport.co.za",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );
  ready = true;
}

export interface PushMessage { title: string; body: string; url?: string; tag?: string }
interface Sub { id: number; endpoint: string; p256dh: string; auth: string; failures: number }

/** Sends to every device the member has. Returns how many devices took it. */
export async function pushToUser(userId: string, msg: PushMessage): Promise<number> {
  setup();
  const db = adminClient();
  const { data } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth, failures").eq("user_id", userId);
  let ok = 0;
  for (const s of (data ?? []) as Sub[]) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(msg),
        { TTL: 60 * 60 * 24, urgency: "normal", topic: msg.tag?.slice(0, 32) },
      );
      ok++;
      await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), failures: 0 }).eq("id", s.id);
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410 || s.failures >= 4) await db.from("push_subscriptions").delete().eq("id", s.id);
      else await db.from("push_subscriptions").update({ failures: s.failures + 1 }).eq("id", s.id);
      console.error(`push failed (${code ?? "?"}): ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
    }
  }
  return ok;
}
