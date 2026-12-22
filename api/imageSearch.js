// POST { names: ["Chicken Biryani", ...] (max 12), idToken } -> { results: [{ name, url|null, from }] }
// Finds a photo LINK for each dish (nothing is downloaded or stored). Admin only.
// Vercel env: PIXABAY_API_KEY (free, pixabay.com/api/docs). Wikipedia is used as a backup (no key).
const P = require("./_payconfirm.js");

function query(name) {
  return String(name || "").replace(/\([^)]*\)/g, " ").replace(/\b\d+\s*(pcs?|pieces?|nos?|gms?|g|ml|l)\b/ig, " ")
    .replace(/\b(half|full|small|medium|large|regular|mini|single|double|plate|jumbo|family)\b/ig, " ")
    .replace(/\s+/g, " ").trim().slice(0, 60);
}
const diag = { statuses: {}, empty: 0 };
async function pixabay(q, KEY, ctl) {
  for (const cat of ["&category=food", ""]) {
    const r = await P.lazy().fetch("https://pixabay.com/api/?image_type=photo&safesearch=true&per_page=3&key=" + encodeURIComponent(KEY) + cat + "&q=" + encodeURIComponent(q), { signal: ctl.signal });
    if (r.status === 400 || r.status === 401 || r.status === 403) { const e = new Error("Pixabay key rejected. Check PIXABAY_API_KEY in Vercel"); e.fatal = true; throw e; }
    if (r.status === 429) { const e = new Error("Pixabay limit reached. Wait a minute and try again"); e.fatal = true; throw e; }
    if (!r.ok) { diag.statuses[r.status] = (diag.statuses[r.status] || 0) + 1; continue; }
    const j = await r.json().catch(() => ({}));
    const h = j.hits && j.hits[0];
    const u = h && (h.webformatURL || h.largeImageURL);
    if (/^https:\/\//.test(u || "")) return u;
  }
  diag.empty++;
  return null;
}
async function wiki(q, ctl) {
  const u = "https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=1&prop=pageimages&piprop=thumbnail&pithumbsize=400&gsrsearch=" + encodeURIComponent(q);
  const r = await P.lazy().fetch(u, { signal: ctl.signal });
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  const pages = j.query && j.query.pages ? Object.values(j.query.pages) : [];
  const t = pages[0] && pages[0].thumbnail && pages[0].thumbnail.source;
  return /^https:\/\//.test(t || "") ? t : null;
}

module.exports = async function handler(req, res) {
  P.cors(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const { names, idToken } = req.body || {};
  if (!idToken) return res.status(401).json({ error: "Please log in again" });
  if (!Array.isArray(names) || !names.length || names.length > 12) return res.status(400).json({ error: "Send 1 to 12 names" });
  const KEY = process.env.PIXABAY_API_KEY;
  if (!KEY) return res.status(503).json({ error: "Image search is not set up yet (add PIXABAY_API_KEY in Vercel)" });
  let who;
  try { who = await P.lazy().verify(String(idToken)); } catch (e) { return res.status(401).json({ error: "Please log in again" }); }
  const allow = String(process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  if (who.provider !== "password" || (allow.length && !allow.includes(String(who.email).toLowerCase()))) return res.status(403).json({ error: "Admin only" });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 50000);
  try {
    const results = await Promise.all(names.map(async n => {
      const name = String(n || "").slice(0, 80), q = query(name);
      if (!q) return { name, url: null, from: "" };
      let url = null, from = "";
      const words = q.split(" ").filter(Boolean), tries = [q];
      if (words.length > 1) tries.push(words[words.length - 1]);   // "Paneer kaju pizza" -> also try "pizza"
      for (const t of tries) {
        try { url = await pixabay(t, KEY, ctl); if (url) { from = "pixabay"; break; } } catch (e) { if (e.fatal) throw e; }
      }
      if (!url) { try { url = await wiki(q, ctl); if (url) from = "wikipedia"; } catch (e) {} }
      return { name, url, from };
    }));
    const note = results.some(x => x.url) ? "" : "Pixabay gave no photos (" + (Object.keys(diag.statuses).map(k => "HTTP " + k + " x" + diag.statuses[k]).join(", ") || diag.empty + " empty searches") + ")";
    res.status(200).json({ results, note });
  } catch (e) {
    if (e && e.fatal) return res.status(502).json({ error: e.message });
    res.status(e && e.name === "AbortError" ? 504 : 500).json({ error: e && e.name === "AbortError" ? "Search took too long. Try again" : "Search failed" });
  } finally { clearTimeout(timer); }
};
