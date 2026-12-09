import { getStore } from "@netlify/blobs";
import webpush from "web-push";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;
const dayOf = (ts) => new Date(ts).toISOString().slice(0, 10).replace(/-/g, "");

// Сообщения лежат по дням: room/YYYYMMDD/ts-rand. Опрос смотрит только свежие дни, а не всю историю.
async function fresh(store, r, after) {
  const parts = after.split("/");
  const afterTs = parts.length === 3 ? parseInt(parts[2], 10) : 0;
  const from = afterTs > 0 ? afterTs : Date.now() - 6 * DAY;
  const days = [];
  for (let t = from; dayOf(t) <= dayOf(Date.now()); t += DAY) days.push(dayOf(t));
  if (!days.includes(dayOf(Date.now()))) days.push(dayOf(Date.now()));
  const lists = await Promise.all([...new Set(days)].map((d) => store.list({ prefix: `${r}/${d}/` })));
  return lists.flatMap((l) => l.blobs.map((b) => b.key)).sort().filter((k) => k > after).slice(-100);
}

export default async (req) => {
  const u = new URL(req.url);
  const r = u.searchParams.get("r") || "";
  if (!/^[a-f0-9]{64}$/.test(r)) return json({ error: "bad room" }, 400);
  const store = getStore({ name: "balabolka", consistency: "strong" });

  if (req.method === "POST") {
    const body = await req.text();
    if (!body || body.length > 15 * 1024 * 1024) return json({ error: "bad size" }, 413);
    const now = Date.now();
    const k = `${r}/${dayOf(now)}/${String(now).padStart(13, "0")}-${Math.random().toString(36).slice(2, 7)}`;
    await store.set(k, body);

    // Push is a best-effort side channel. The encrypted chat message is stored first.
    const senderDevice = req.headers.get("x-chat-device") || "";
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
    if (senderDevice && publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        const subscriptions = await store.list({ prefix: `${r}/push/` });
        const payload = JSON.stringify({
          title: "Новое сообщение",
          body: "У вас новое сообщение",
          url: "/",
          sentAt: now
        });
        await Promise.all(subscriptions.blobs.map(async (blob) => {
          let saved;
          try {
            saved = JSON.parse(await store.get(blob.key, { type: "text" }));
            if (!saved || saved.deviceId === senderDevice || !saved.subscription) return;
            // Retry transient push-service failures once; expired endpoints are removed.
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await webpush.sendNotification(saved.subscription, payload, {
                  TTL: 60 * 60,
                  urgency: "high"
                });
                return;
              } catch (err) {
                const status = Number(err && err.statusCode);
                if (status === 404 || status === 410) {
                  await store.delete(blob.key).catch(() => {});
                  return;
                }
                if (attempt === 0 && (!status || status === 429 || status >= 500)) {
                  await new Promise((resolve) => setTimeout(resolve, 300));
                  continue;
                }
                console.error("Web Push delivery failed:", status || (err && err.message) || "unknown error");
                return;
              }
            }
          } catch (err) {
            console.error("Web Push subscription processing failed:", (err && err.message) || "unknown error");
            // A damaged subscription must not affect delivery to other devices or chat.
          }
        }));
      } catch (err) {
        // Push configuration/provider errors must not change the existing chat API result.
      }
    }
    return json({ k });
  }

  if (req.method === "GET") {
    const after = u.searchParams.get("after") || "";
    const wait = u.searchParams.get("wait") === "1";
    const deadline = Date.now() + (wait ? 5000 : 0);
    let keys = [];
    for (;;) {
      keys = await fresh(store, r, after);
      if (keys.length || Date.now() >= deadline) break;
      await sleep(600);
    }
    const out = await Promise.all(keys.map(async (k) => ({ k, v: await store.get(k, { type: "text" }) })));
    return json(out.filter((x) => x.v));
  }
  return json({ error: "method" }, 405);
};

export const config = { path: "/api/chat" };
