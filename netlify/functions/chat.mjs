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

    // Push is an optional side channel: the normal message write succeeds even if push is unavailable.
    const senderDevice = req.headers.get("x-chat-device") || "";
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
    if (senderDevice && publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        const subscriptions = await store.list({ prefix: `${r}/push/` });
        const payload = JSON.stringify({ title: "Новое сообщение", body: "У вас новое сообщение", url: "/" });
        await Promise.all(subscriptions.blobs.map(async (blob) => {
          try {
            const saved = JSON.parse(await store.get(blob.key, { type: "text" }));
            if (!saved || saved.deviceId === senderDevice || !saved.subscription) return;
            await webpush.sendNotification(saved.subscription, payload, { TTL: 60 * 60 });
          } catch (err) {
            if (err && (err.statusCode === 404 || err.statusCode === 410)) {
              await store.delete(blob.key).catch(() => {});
            }
          }
        }));
      } catch (err) {
        // Do not change the result of the existing chat API if push delivery fails.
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
