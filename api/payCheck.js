// POST { orderId } -> { paid, status }
// Asks PayConfirm if the order is paid and releases it to the restaurant if so. Safe to call again and again.
const P = require("./_payconfirm.js");

module.exports = async function handler(req, res) {
  P.cors(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const orderId = String((req.body || {}).orderId || "");
  if (!orderId) return res.status(400).json({ error: "Missing orderId" });
  try {
    const snap = await P.lazy().db.collection("orders").doc(orderId).get();
    if (!snap.exists) return res.status(404).json({ error: "Order not found" });
    const o = snap.data();
    if (o.payment !== "Online") return res.status(200).json({ paid: false, status: o.status });
    if (o.paymentStatus === "paid") return res.status(200).json({ paid: true, status: o.status });
    if (o.status !== "Awaiting Payment" || !o.pcPaymentId) return res.status(200).json({ paid: false, status: o.status });

    const r = await P.pc("GET", "/api/payments/" + encodeURIComponent(o.pcPaymentId));
    if (!r.ok) return res.status(200).json({ paid: false, status: o.status, note: "payment server not reachable" });
    if (r.data.status === "paid") {
      const done = await P.finalize(orderId, r.data);
      const again = (await P.lazy().db.collection("orders").doc(orderId).get()).data();
      return res.status(200).json({ paid: done || again.paymentStatus === "paid", status: again.status });
    }
    res.status(200).json({ paid: false, status: o.status, pcStatus: r.data.status || "" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Check failed" });
  }
};
