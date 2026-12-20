// POST { image: "data:image/jpeg;base64,...", idToken } -> { items: [{ name, price }] }
// Reads ONE photo of a menu card with a vision model (Groq) and returns the food items and prices.
// Admin only: the admin panel logs in with email + password, customers/restaurants/riders use Google.
// Vercel env: GEMINI_API_KEY (preferred) or GROQ_API_KEY, GEMINI_MODEL / GROQ_VISION_MODEL (optional), ADMIN_EMAILS (optional, comma separated)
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

// ---- Gemini (Google AI Studio key) ----
async function scanGemini(image, deadline) {
  const KEY = process.env.GEMINI_API_KEY, base = "https://generativelanguage.googleapis.com/v1beta";
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(image);
  const call = async (model, thinkingOff) => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(1500, deadline - Date.now()));
    try {
      const gen = { temperature: 0, maxOutputTokens: 4000, responseMimeType: "application/json" };
      if (thinkingOff) gen.thinkingConfig = { thinkingBudget: 0 };
      const r = await P.lazy().fetch(`${base}/models/${model}:generateContent`, {
        method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: m[1], data: m[2] } }] }], generationConfig: gen })
      });
      return { r, j: await r.json().catch(() => ({})) };
    } finally { clearTimeout(timer); }
  };
  const msgOf = j => String((j && j.error && (j.error.message || j.error)) || "").slice(0, 180);
  let model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  let { r, j } = await call(model, true);
  if (!r.ok && (r.status === 400 || r.status === 404) && !/API key/i.test(msgOf(j))) {
    // old model name, or this model has no thinking switch: find a current flash model and retry plainly
    let alt = null;
    try {
      const l = await P.lazy().fetch(`${base}/models?pageSize=100`, { headers: { "x-goog-api-key": KEY } });
      const lj = await l.json();
      const names = (lj.models || []).filter(x => (x.supportedGenerationMethods || []).includes("generateContent")).map(x => String(x.name).replace(/^models\//, ""));
      alt = names.find(n => /flash-lite/i.test(n) && !/(image|tts|live|audio|preview|exp)/i.test(n)) || names.find(n => /flash/i.test(n) && !/(lite|image|tts|live|audio|thinking|preview|exp)/i.test(n)) || names.find(n => /flash/i.test(n)) || null;
    } catch (e) {}
    ({ r, j } = await call(alt || model, false));
  }
  if (!r.ok) {
    console.error("gemini", r.status, JSON.stringify(j).slice(0, 300));
    const why = (r.status === 400 && /API key/i.test(msgOf(j))) || r.status === 401 || r.status === 403 ? "Gemini key rejected. Check GEMINI_API_KEY in Vercel" : r.status === 429 ? "Gemini limit reached. Wait a minute and try again" : "Gemini " + r.status + ": " + msgOf(j);
    return { error: why };
  }
  const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  return { text: (parts || []).map(x => x.text || "").join("") };
}

module.exports = async function handler(req, res) {
  P.cors(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const { image, idToken } = req.body || {};
  if (!idToken) return res.status(401).json({ error: "Please log in again" });
  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) return res.status(400).json({ error: "Send a JPG, PNG or WebP photo" });
  if (image.length > 3500000) return res.status(413).json({ error: "Photo is too big. Try a smaller one" });
  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY) return res.status(503).json({ error: "Menu scan is not set up yet (add GEMINI_API_KEY in Vercel)" });
  try {
    let who;
    try { who = await P.lazy().verify(String(idToken)); } catch (e) { return res.status(401).json({ error: "Please log in again" }); }
    const allow = String(process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
    if (who.provider !== "password" || (allow.length && !allow.includes(String(who.email).toLowerCase()))) return res.status(403).json({ error: "Admin only" });

    const deadline = Date.now() + 52000;
    if (process.env.GEMINI_API_KEY) {
      const out = await scanGemini(image, deadline);
      if (out.error) return res.status(502).json({ error: out.error });
      return res.status(200).json({ items: clean((parseJson(out.text) || {}).items) });
    }
    const KEY = process.env.GROQ_API_KEY;
    const call = async (model, json) => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(1500, deadline - Date.now()));
      try {
        const r = await P.lazy().fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST", signal: ctl.signal,
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
          body: JSON.stringify(Object.assign({
            model, temperature: 0, max_tokens: 3500,
            messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: image } }] }]
          }, json ? { response_format: { type: "json_object" } } : {}))
        });
        return { r, j: await r.json().catch(() => ({})) };
      } finally { clearTimeout(timer); }
    };
    const msgOf = j => String((j && j.error && (j.error.message || j.error)) || "").slice(0, 180);
    let model = process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";
    let { r, j } = await call(model, true);
    if (!r.ok && (r.status === 400 || r.status === 404)) {
      // the model name may be old, or JSON mode may not be allowed with photos: look up a vision model and retry
      let alt = null;
      try {
        const m = await P.lazy().fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: "Bearer " + KEY } });
        const mj = await m.json();
        const ids = (mj.data || []).map(x => x.id);
        alt = ids.find(id => id !== model && /(llama-4-scout|llama-4-maverick|vision)/i.test(id)) || null;
      } catch (e) {}
      ({ r, j } = await call(alt || model, false));
      if (r.ok && alt) model = alt;
    }
    if (!r.ok) {
      console.error("groq", r.status, JSON.stringify(j).slice(0, 300));
      const why = r.status === 401 ? "Groq key rejected. Check GROQ_API_KEY in Vercel" : r.status === 429 ? "Groq limit reached. Wait a minute and try again" : "Groq " + r.status + ": " + msgOf(j);
      return res.status(502).json({ error: why });
    }
    const parsed = parseJson(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
    const items = clean(parsed && parsed.items);
    res.status(200).json({ items });
  } catch (e) {
    console.error(e);
    res.status(e && e.name === "AbortError" ? 504 : 500).json({ error: e && e.name === "AbortError" ? "Scan took too long. Try a clearer or smaller photo" : "Scan failed" });
  }
};
module.exports._clean = clean;
