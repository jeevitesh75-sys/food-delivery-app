// POST { image: "data:image/jpeg;base64,...", idToken } -> { items: [{ name, price }] }
// Reads ONE photo of a menu card with a vision model (Groq) and returns the food items and prices.
// Admin only: the admin panel logs in with email + password, customers/restaurants/riders use Google.
// Vercel env: GROQ_API_KEY (required), GROQ_VISION_MODEL (optional), ADMIN_EMAILS (optional, comma separated)
const P = require("./_payconfirm.js");

const PROMPT = `You read photos of restaurant menu cards. Extract every food or drink item with its price in rupees.
Rules:
- Return ONLY JSON: {"items":[{"name":"...","price":123}]}
- price is a plain number (no currency sign). Skip any item whose price you cannot read.
- If an item has several sizes or portions (Half/Full, Small/Medium/Large, 6pcs/12pcs), make one item per size and put the size in the name, e.g. "Chicken Biryani (Half)".
- Keep the item name as printed, in English letters. Fix obvious spelling slips only.
- Ignore headings, categories, phone numbers, addresses, taxes and offers.`;

function clean(items) {
  const seen = new Set(), out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const name = String((it && it.name) || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const price = Math.round(Number(String((it && it.price) ?? "").replace(/[^\d.]/g, "")));
    if (!name || !(price >= 1 && price <= 5000)) continue;
    const k = name.toLowerCase() + "|" + price;
    if (seen.has(k)) continue;
    seen.add(k); out.push({ name, price });
    if (out.length >= 150) break;
  }
  return out;
}
function parseJson(text) {
  const t = String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch (e) {}
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}

module.exports = async function handler(req, res) {
  P.cors(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const { image, idToken } = req.body || {};
  if (!idToken) return res.status(401).json({ error: "Please log in again" });
  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) return res.status(400).json({ error: "Send a JPG, PNG or WebP photo" });
  if (image.length > 3500000) return res.status(413).json({ error: "Photo is too big. Try a smaller one" });
  if (!process.env.GROQ_API_KEY) return res.status(503).json({ error: "Menu scan is not set up yet (GROQ_API_KEY missing)" });
  try {
    let who;
    try { who = await P.lazy().verify(String(idToken)); } catch (e) { return res.status(401).json({ error: "Please log in again" }); }
    const allow = String(process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
    if (who.provider !== "password" || (allow.length && !allow.includes(String(who.email).toLowerCase()))) return res.status(403).json({ error: "Admin only" });

    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
    let r;
    try {
      r = await P.lazy().fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY },
        body: JSON.stringify({
          model: process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct",
          temperature: 0, max_tokens: 3500, response_format: { type: "json_object" },
          messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: image } }] }]
        })
      });
    } finally { clearTimeout(timer); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("groq", r.status, JSON.stringify(j).slice(0, 300)); return res.status(502).json({ error: "The scanner is busy. Try again in a minute" }); }
    const parsed = parseJson(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
    const items = clean(parsed && parsed.items);
    res.status(200).json({ items });
  } catch (e) {
    console.error(e);
    res.status(e && e.name === "AbortError" ? 504 : 500).json({ error: e && e.name === "AbortError" ? "Scan took too long. Try a clearer or smaller photo" : "Scan failed" });
  }
};
module.exports._clean = clean;
