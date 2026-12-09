import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

const json = (o, s = 200) => new Response(JSON.stringify(o), {
  status: s,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

export default async (req) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY || "";
  if (req.method === "GET") {
    if (!publicKey || !process.env.VAPID_PRIVATE_KEY) {
      return json({ error: "push_not_configured" }, 503);
    }
    return json({ publicKey });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const room = String(body.room || "");
  const deviceId = String(body.deviceId || "");
  const subscription = body.subscription;
  if (!/^[a-f0-9]{64}$/.test(room) || !/^[a-zA-Z0-9_-]{4,64}$/.test(deviceId)) {
    return json({ error: "bad_request" }, 400);
  }
  let endpoint;
  try { endpoint = new URL(subscription && subscription.endpoint); } catch {}
  if (!endpoint || endpoint.protocol !== "https:" ||
      !subscription.keys || typeof subscription.keys.p256dh !== "string" ||
      typeof subscription.keys.auth !== "string" ||
      subscription.keys.p256dh.length < 20 || subscription.keys.auth.length < 10) {
    return json({ error: "bad_subscription" }, 400);
  }
  const store = getStore({ name: "balabolka", consistency: "strong" });
  const id = createHash("sha256").update(subscription.endpoint).digest("hex");
  await store.set(`${room}/push/${id}`, JSON.stringify({ deviceId, subscription }));
  return json({ ok: true });
};

export const config = { path: "/api/push" };
