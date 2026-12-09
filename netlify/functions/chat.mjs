import { getStore } from "@netlify/blobs";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req) => {
  const u = new URL(req.url);
  const r = u.searchParams.get("r") || "";
  if (!/^[a-f0-9]{64}$/.test(r)) return json({ error: "bad room" }, 400);
  const store = getStore("balabolka");

  if (req.method === "POST") {
    const body = await req.text();
    if (!body || body.length > 20000) return json({ error: "bad size" }, 413);
    const k = `${r}/${String(Date.now()).padStart(13, "0")}-${Math.random().toString(36).slice(2, 7)}`;
    await store.set(k, body);
    return json({ k });
  }

  if (req.method === "GET") {
    const after = u.searchParams.get("after") || "";
    const { blobs } = await store.list({ prefix: r + "/" });
    let keys = blobs.map((b) => b.key).sort().filter((k) => k > after);
    keys = keys.slice(-100);
    const out = [];
    for (const k of keys) {
      const v = await store.get(k, { type: "text" });
      if (v) out.push({ k, v });
    }
    return json(out);
  }
  return json({ error: "method" }, 405);
};

export const config = { path: "/api/chat" };
