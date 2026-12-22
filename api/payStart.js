// POST { orderId, idToken } -> { payUrl, amount }
// Creates the PayConfirm payment for an order that is "Awaiting Payment". The amount comes from the order, never from the browser.
const P = require("./_payconfirm.js");

module.exports = async function handler(req, res) {
  P.cors(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const { orderId, idToken } = req.body || {};
  if (!orderId || !idToken) return res.status(400).json({ error: "Missing orderId or idToken" });
  try {
    let uid;
    try { uid = (await P.lazy().verify(String(idToken))).uid; } catch (e) {
      console.error("payStart token check failed:", e && (e.code || e.message));
      const why = String((e && (e.code || e.message)) || "unknown").slice(0, 90);
      return res.status(401).json({ error: "Please log in again (" + why + ")" });
    }

    const cfg = await P.settings();
    if (cfg.onlineEnabled !== true) return res.status(403).json({ error: "Online payment is turned off right now" });

    const ref = P.lazy().db.collection("orders").doc(String(orderId));
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Order not found" });
    const o = snap.data();
    if (o.userId !== uid) return res.status(403).json({ error: "This is not your order" });
    if (o.payment !== "Online") return res.status(400).json({ error: "This order is not an online order" });
    if (o.status !== "Awaiting Payment") return res.status(409).json({ error: o.paymentStatus === "paid" ? "Already paid" : "This order cannot be paid now" });
    const total = Number(o.total);
    if (!(total > 0)) return res.status(400).json({ error: "Bad order total" });

    // PayConfirm wants a new orderId for each payment, so retries use -2, -3 ...
    let attempt = Number(o.payAttempt) || 1;
    let out;
    for (let i = 0; i < 2; i++) {
      out = await P.pc("POST", "/api/payments", {
        orderId: `${orderId}-${attempt}`, amount: total,
        returnUrl: `${P.SITE}/pay-return.html?o=${encodeURIComponent(orderId)}`
      });
      const st = out.data && out.data.status;
      if (out.ok && st !== "expired" && st !== "paid" && out.data.payUrl) break;
      if (out.ok && st === "paid") { await P.finalize(orderId, out.data); return res.status(409).json({ error: "Already paid" }); }
      attempt++;
    }
    if (!out.ok || !out.data.payUrl) {
      console.error("PayConfirm create failed:", out.status, JSON.stringify(out.data).slice(0, 200));
      return res.status(502).json({ error: (out.data && out.data.error) || ("Could not create the payment. PayConfirm answered " + out.status + ". Check the PayConfirm app is running.") });
    }
    await ref.update({ pcPaymentId: out.data.paymentId || "", payAttempt: attempt, payAmount: String(out.data.amount || total) });
    res.status(200).json({ payUrl: out.data.payUrl, amount: out.data.amount });
  } catch (e) {
    console.error(e);
    res.status(e.code === 503 ? 503 : 500).json({ error: e.code === 503 ? e.message : "Payment could not start" });
  }
};
