// Shared PayConfirm helpers for Eluru Foods online payments.
// Env (Vercel): PAYCONFIRM_API_KEY (required), PAYCONFIRM_URL or PAYCONFIRM_LINK_URL (one is required),
//               PAYCONFIRM_WEBHOOK_SECRET (optional), SITE_URL (optional, default https://www.elurufoods.shop)
const SITE = (process.env.SITE_URL || "https://www.elurufoods.shop").replace(/\/$/, "");
const trim = s => String(s || "").trim().replace(/\/$/, "");

let deps = null;
function lazy() {
  if (!deps) {
    const { db } = require("./_firebaseAdmin.js");
    deps = { db, verify: verifyIdToken, fetch: (...a) => fetch(...a) };
  }
  return deps;
}
function __set(d) { deps = d; }            // used by tests only

// ---- Firebase login-token check (RS256 + Google's public certificates). Uses only Node's crypto,
// because the firebase-admin/auth module cannot be loaded with require() on Vercel (ERR_REQUIRE_ESM).
const crypto = require("crypto");
const FIREBASE_PROJECT = "food-delivery-app-97300";
let certs = { map: null, exp: 0 };
async function googleCerts() {
  if (certs.map && Date.now() < certs.exp) return certs.map;
  const r = await lazy().fetch("https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com");
  const map = await r.json();
  const m = /max-age=(\d+)/.exec((r.headers && r.headers.get && r.headers.get("cache-control")) || "");
  certs = { map, exp: Date.now() + Math.min(Number(m ? m[1] : 3600), 21600) * 1000 };
  return map;
}
async function verifyIdToken(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw Object.assign(new Error("malformed token"), { code: "bad-token" });
  const head = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  const body = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  if (head.alg !== "RS256") throw Object.assign(new Error("bad alg"), { code: "bad-alg" });
  const pem = (await googleCerts())[head.kid];
  if (!pem) throw Object.assign(new Error("unknown key"), { code: "unknown-key" });
  const ok = crypto.createVerify("RSA-SHA256").update(parts[0] + "." + parts[1]).verify(crypto.createPublicKey(pem), Buffer.from(parts[2], "base64url"));
  if (!ok) throw Object.assign(new Error("bad signature"), { code: "bad-signature" });
  const now = Math.floor(Date.now() / 1000);
  if (body.aud !== FIREBASE_PROJECT || body.iss !== "https://securetoken.google.com/" + FIREBASE_PROJECT) throw Object.assign(new Error("wrong project"), { code: "wrong-project" });
  if (!body.sub || body.exp <= now || body.iat > now + 300) throw Object.assign(new Error("expired"), { code: "expired" });
  return { uid: body.sub, email: body.email || "", provider: (body.firebase && body.firebase.sign_in_provider) || "" };
}

let relay = { u: "", t: 0 };
// The current PayConfirm address: the relay file (cached 20 s), else the last good one, else PAYCONFIRM_URL.
async function baseUrl(force) {
  const fixed = trim(process.env.PAYCONFIRM_URL);
  const file = (process.env.PAYCONFIRM_LINK_URL || "").trim();
  if (!file) return fixed;
  if (!force && relay.u && Date.now() - relay.t < 10000) return relay.u;
  try {
    const r = await lazy().fetch(file + (file.includes("?") ? "&" : "?") + "t=" + Date.now(), { headers: { "Cache-Control": "no-cache" } });
    const j = await r.json();
    const u = typeof j.url === "string" ? j.url : Object.values(j).find(v => typeof v === "string" && /^https:\/\//.test(v));
    if (u) relay = { u: trim(u), t: Date.now() };
  } catch (e) { /* keep the last known link */ }
  return relay.u || fixed;
}

// Talks to PayConfirm. If the link is dead (no answer, or a non-JSON page such as Cloudflare's "tunnel not found"),
// it re-reads the relay file at once and tries again, so a restarted tunnel works without any waiting or reload.
async function pc(method, path, body, retried) {
  const useRelay = !!(process.env.PAYCONFIRM_LINK_URL || "").trim();
  const base = await baseUrl(!!retried);
  if (!base || !process.env.PAYCONFIRM_API_KEY) throw Object.assign(new Error("Online payment is not set up yet"), { code: 503 });
  let r = null, d = null;
  try {
    r = await lazy().fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.PAYCONFIRM_API_KEY },
      body: body ? JSON.stringify(body) : undefined
    });
    try { d = await r.json(); } catch (e) { d = null; }
  } catch (e) { r = null; }
  const dead = !r || d === null || r.status === 502 || r.status === 503 || r.status === 504 || r.status >= 520;
  if (dead && useRelay && !retried) { relay = { u: "", t: 0 }; return pc(method, path, body, true); }
  return { ok: !!r && r.ok && d !== null, status: r ? r.status : 0, data: d || {} };
}

const paise = v => Math.round(parseFloat(v) * 100);
// PayConfirm adds 1 to 99 paise to make each amount unique, so the paid amount may be slightly above the total.
function amountOk(order, paidAmount) {
  const got = paise(paidAmount), want = paise(order.total);
  return Number.isFinite(got) && Number.isFinite(want) && got >= want && got - want <= 100;
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

async function settings() {
  const s = await lazy().db.collection("settings").doc("appConfig").get();
  return s.exists ? s.data() : {};
}

// Release a paid order to the restaurant exactly once: Awaiting Payment -> Pending, then email + push.
async function finalize(orderId, payment) {
  const { db } = lazy();
  const ref = db.collection("orders").doc(String(orderId));
  const done = await db.runTransaction(async t => {
    const s = await t.get(ref);
    if (!s.exists) return false;
    const o = s.data();
    if (o.status !== "Awaiting Payment") return false;
    if (!amountOk(o, payment.amount)) return false;
    t.update(ref, { status: "Pending", paymentStatus: "paid", paidAmount: String(payment.amount), utr: payment.utr || "", paidAt: Date.now() });
    return true;
  });
  if (done) await notify(orderId);
  return done;
}

async function notify(orderId) {
  const post = (path, body) => Promise.race([
    lazy().fetch(SITE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {}),
    new Promise(r => setTimeout(r, 5000))
  ]);
  await Promise.all([post("/api/emailRestaurant", { orderId }), post("/api/pushOrder", { orderId, event: "new" })]);
}

module.exports = { verifyIdToken, SITE, lazy, __set, baseUrl, pc, amountOk, cors, settings, finalize, notify };
