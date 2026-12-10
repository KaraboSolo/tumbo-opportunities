// A member's devices for push notifications.
//   subscribe   {subscription: PushSubscriptionJSON, device} -> saves it and sends a hello
//   unsubscribe {endpoint}
//   status      {endpoint?} -> {enabled, this_device, devices}
import { adminClient, HttpError, json, requireUser, serve } from "../_shared/http.ts";
import { pushToUser } from "../_shared/push.ts";

serve(async (req) => {
  const userId = await requireUser(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const db = adminClient();

  if (body.op === "subscribe") {
    const sub = body.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
    const endpoint = String(sub?.endpoint ?? "");
    if (!/^https:\/\//.test(endpoint) || !sub?.keys?.p256dh || !sub.keys.auth) throw new HttpError(400, "That device can't take notifications.");
    const { data: existing } = await db.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).maybeSingle();
    await db.from("push_subscriptions").upsert({
      user_id: userId, endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth,
      device: String(body.device ?? "").slice(0, 80) || null, failures: 0,
    }, { onConflict: "endpoint" });
    await db.from("profiles").update({ notify_push: true }).eq("id", userId);
    if (!existing || existing.user_id !== userId || body.hello) {
      await pushToUser(userId, {
        title: "You're all set",
        body: "We'll let you know here when new opportunities match you.",
        url: "/matches",
        tag: "hello",
      });
    }
    return json({ ok: true });
  }

  if (body.op === "unsubscribe") {
    await db.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", String(body.endpoint ?? ""));
    return json({ ok: true });
  }

  const { data } = await db.from("push_subscriptions").select("endpoint").eq("user_id", userId);
  return json({
    devices: data?.length ?? 0,
    this_device: !!body.endpoint && (data ?? []).some((d) => d.endpoint === body.endpoint),
  });
});
