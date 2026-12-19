// Optional. PayConfirm calls this when a payment is confirmed (set the app's callback URL to
// https://www.elurufoods.shop/api/payWebhook and the same secret as PAYCONFIRM_WEBHOOK_SECRET).
// The site works without it: customers' pay-return page and the admin panel also check payments.
const crypto = require("crypto");
const P = require("./_payconfirm.js");

function verify(secret, ts, raw, sig, now) {
  if (!secret || !ts || !sig) return false;
  const want = "sha256=" + crypto.createHmac("sha256", secret).update(ts + "." + raw).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(String(sig));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  return Math.abs((now || Date.now()) - Number(ts)) <= 10 * 60 * 1000;
}
async function rawBody(req) {
  if (typeof req.rawBody === "string" || Buffer.isBuffer(req.rawBody)) return req.rawBody.toString();
  const chunks = []; for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const raw = await rawBody(req);
  if (!verify(process.env.PAYCONFIRM_WEBHOOK_SECRET, req.headers["x-payconfirm-timestamp"], raw, req.headers["x-payconfirm-signature"])) return res.status(401).end();
  let e; try { e = JSON.parse(raw || "{}"); } catch (x) { return res.status(400).end(); }
  if (e.event !== "payment.paid") return res.status(200).end();
  // our PayConfirm orderIds look like <orderId>-<attempt>
  const orderId = String(e.orderId || "").replace(/-\d+$/, "");
  try { await P.finalize(orderId, { amount: e.amount, utr: e.utr || "" }); } catch (x) { console.error(x); return res.status(500).end(); }
  res.status(200).end();
};
module.exports.config = { api: { bodyParser: false } };
module.exports._verify = verify;
