// Shared PayConfirm helpers for Eluru Foods online payments.
// Env (Vercel): PAYCONFIRM_API_KEY (required), PAYCONFIRM_URL or PAYCONFIRM_LINK_URL (one is required),
//               PAYCONFIRM_WEBHOOK_SECRET (optional), SITE_URL (optional, default https://www.elurufoods.shop)
const SITE = (process.env.SITE_URL || "https://www.elurufoods.shop").replace(/\/$/, "");
const trim = s => String(s || "").trim().replace(/\/$/, "");

let deps = null;
function lazy() {
  if (!deps) {
    const { db } = require("./_firebaseAdmin.js");
    const { getAuth } = require("firebase-admin/auth");
    deps = { db, verify: t => getAuth().verifyIdToken(t), fetch: (...a) => fetch(...a) };
  }
  return deps;
}
function __set(d) { deps = d; }            // used by tests only

let relay = { u: "", t: 0 };
// The current PayConfirm address: the relay file (cached 20 s), else the last good one, else PAYCONFIRM_URL.
async function baseUrl() {
  const fixed = trim(process.env.PAYCONFIRM_URL);
  const file = (process.env.PAYCONFIRM_LINK_URL || "").trim();
  if (!file) return fixed;
  if (relay.u && Date.now() - relay.t < 20000) return relay.u;
  try {
    const r = await lazy().fetch(file + (file.includes("?") ? "&" : "?") + "t=" + Date.now(), { headers: { "Cache-Control": "no-cache" } });
    const j = await r.json();
    const u = typeof j.url === "string" ? j.url : Object.values(j).find(v => typeof v === "string" && /^https:\/\//.test(v));
    if (u) relay = { u: trim(u), t: Date.now() };
  } catch (e) { /* keep the last known link */ }
  return relay.u || fixed;
}

async function pc(method, path, body) {
  const base = await baseUrl();
  if (!base || !process.env.PAYCONFIRM_API_KEY) throw Object.assign(new Error("Online payment is not set up yet"), { code: 503 });
  const r = await lazy().fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.PAYCONFIRM_API_KEY },
    body: body ? JSON.stringify(body) : undefined
  });
  let d = {}; try { d = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, data: d };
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

module.exports = { SITE, lazy, __set, baseUrl, pc, amountOk, cors, settings, finalize, notify };
