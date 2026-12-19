// Streamora Proxy — Vercel v2 (قطع محدودة الحجم لتفادي قطع الـ timeout)
import { Readable } from "stream";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const CHUNK = 33554431; // 32MB لكل طلب

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }

  const q = new URL(req.url, "http://localhost");
  const target = q.searchParams.get("url");
  if (!target) { res.status(200).send("Streamora Proxy OK"); return; }

  let t = target.trim();
  if (!/^https?:\/\//i.test(t)) t = "http://" + t;
  const isManifestUrl = /\.m3u8(\?|$)/i.test(t);

  try {
    const headers = {
      "User-Agent": req.headers["user-agent"] || BROWSER_UA,
      "Accept": req.headers["accept"] || "*/*",
      "Accept-Language": req.headers["accept-language"] || "en-US,en;q=0.9,ar;q=0.8"
    };
    let rangeHeader = req.headers["range"] || "";
    if (rangeHeader) headers["Range"] = rangeHeader;
    else if (!isManifestUrl) headers["Range"] = "bytes=0-" + CHUNK;
    if (!rangeHeader && /^bytes=0-$/.test(rangeHeader)) headers["Range"] = "bytes=0-" + CHUNK;
    if (!isManifestUrl && /^bytes=0-$/.test(rangeHeader)) headers["Range"] = "bytes=0-" + CHUNK;

    const r = await fetch(t, { method: req.method === "HEAD" ? "HEAD" : "GET", headers, redirect: "follow" });
    const ctRaw = r.headers.get("content-type") || "application/octet-stream";
    res.setHeader("Content-Type", ctRaw);
    if (r.headers.get("accept-ranges")) res.setHeader("Accept-Ranges", r.headers.get("accept-ranges"));
    if (r.headers.get("content-range")) res.setHeader("Content-Range", r.headers.get("content-range"));
    if (r.headers.get("content-length")) res.setHeader("Content-Length", r.headers.get("content-length"));

    const isManifest = /mpegurl/i.test(ctRaw) || isManifestUrl;
    if (isManifest && req.method !== "HEAD") {
      let text = await r.text();
      const proto = req.headers["x-forwarded-proto"] || "https";
      const origin = proto + "://" + req.headers["host"];
      const wrap = u => origin + "/api/proxy?url=" + encodeURIComponent(new URL(u, t).href);
      text = text
        .replace(/URI="([^"]*)"/g, (m, u) => 'URI="' + wrap(u) + '"')
        .split(/\r?\n/)
        .map(l => { const s = l.trim(); return (s && !s.startsWith("#")) ? wrap(s) : l; })
        .join("\n");
      res.setHeader("Cache-Control", "public, max-age=15");
      res.status(r.status).send(text);
      return;
    }

    const isApi = /json|text\/html/i.test(ctRaw) || /player_api\.php|get\.php/i.test(t);
    res.setHeader("Cache-Control", isApi ? "no-store" : "public, max-age=3600");
    res.status(r.status);
    if (!r.body) { res.end(); return; }
    Readable.fromWeb(r.body).pipe(res);
  } catch (e) {
    res.status(502).json({ ok: false, error: String((e && e.message) || e), target: t });
  }
}
