// New-order bell for every admin page. Rings ONCE per new order (no repeating loop), shows a banner,
// and keeps checking online payments that are waiting, so a paid order reaches the restaurant even
// if the customer closed the page.
import { app } from "./fb.js";
import { getFirestore, collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

if (!window.__eluruBell) {
  window.__eluruBell = true;
  const API = "https://www.elurufoods.shop";
  const db = getFirestore(app), auth = getAuth(app);
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  // ---------- sound: one soft bell strike, about 2.5 seconds ----------
  let ctx = null, unlocked = false;
  function audio() {
    try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); return ctx; } catch (e) { return null; }
  }
  function ring() {
    const c = audio(); if (!c) return;
    const t = c.currentTime, master = c.createGain();
    master.gain.value = 0.9; master.connect(c.destination);
    [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]].forEach(([r, a]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = 987 * r;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5 * a, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 2.7);
    });
  }
  const isOn = () => get("adminBell") !== "off";

  // ---------- small on/off pill ----------
  const pill = document.createElement("button");
  pill.id = "orderBell"; pill.type = "button";
  pill.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:99998;border:0;border-radius:999px;padding:10px 16px;font:700 13px system-ui,sans-serif;color:#fff;background:#249B55;box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer";
  function paint() {
    pill.textContent = !isOn() ? "\uD83D\uDD15 Bell off" : (unlocked ? "\uD83D\uDD14 Bell on" : "\uD83D\uDD14 Tap to turn on sound");
    pill.style.background = !isOn() ? "#6b7471" : (unlocked ? "#249B55" : "#d9480f");
  }
  pill.onclick = () => {
    if (isOn() && unlocked) { put("adminBell", "off"); }       // on -> off
    else { put("adminBell", "on"); unlocked = true; ring(); if ("Notification" in window && Notification.permission === "default") { try { Notification.requestPermission(); } catch (e) {} } }
    paint();
  };
  // any first tap on the page also unlocks the sound (browsers need a tap before they allow audio)
  const unlock = () => { if (!unlocked) { unlocked = true; audio(); paint(); } document.removeEventListener("pointerdown", unlock, true); };
  document.addEventListener("pointerdown", unlock, true);
  const mount = () => { document.body.appendChild(pill); paint(); };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  // ---------- banner ----------
  const bar = document.createElement("a");
  bar.href = "orders.html";
  bar.style.cssText = "position:fixed;left:12px;right:12px;top:12px;z-index:99999;display:none;background:#249B55;color:#fff;border-radius:14px;padding:14px 16px;font:700 15px system-ui,sans-serif;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.35)";
  let barTimer = null, baseTitle = document.title;
  function banner(text) {
    if (!bar.parentNode) document.body.appendChild(bar);
    bar.textContent = text; bar.style.display = "block";
    clearTimeout(barTimer); barTimer = setTimeout(() => { bar.style.display = "none"; }, 9000);
    document.title = "\uD83D\uDD14 " + baseTitle;
    window.addEventListener("focus", () => { document.title = baseTitle; }, { once: true });
  }

  function announce(list) {
    const o = list[0];
    const text = list.length > 1 ? "\uD83D\uDD14 " + list.length + " new orders" :
      "\uD83D\uDD14 New order \u20B9" + (o.total || 0) + " \u00B7 " + (o.customerName || "Customer") + (o.restaurantName ? " \u00B7 " + o.restaurantName : "");
    banner(text);
    if (isOn()) ring();                                              // once, however many orders arrived together
    if (isOn() && document.hidden && "Notification" in window && Notification.permission === "granted") {
      try { new Notification("New order \u20B9" + (o.total || 0), { body: (o.customerName || "") + (o.restaurantName ? " \u00B7 " + o.restaurantName : ""), tag: "admin-new-order" }); } catch (e) {}
    }
  }

  onAuthStateChanged(auth, (user) => {
    if (!user) return;
    // 1. new orders that become Pending (COD placed, or online order paid)
    const seen = new Set(); let seeded = false;
    onSnapshot(query(collection(db, "orders"), where("status", "==", "Pending")), (snap) => {
      const fresh = [];
      snap.docChanges().forEach(ch => {
        if (ch.type === "added" && !seen.has(ch.doc.id)) { seen.add(ch.doc.id); if (seeded) fresh.push(ch.doc.data()); }
      });
      seeded = true;
      if (fresh.length) announce(fresh);
    });

    // 2. online orders waiting for payment: ask the server to check them every 10 s
    let waiting = [];
    onSnapshot(query(collection(db, "orders"), where("status", "==", "Awaiting Payment")), (snap) => {
      const cutoff = Date.now() - 2 * 3600 * 1000;
      waiting = snap.docs.filter(d => { const t = d.data().createdAt; return !t || !t.toMillis || t.toMillis() > cutoff; }).map(d => d.id).slice(0, 5);
    });
    setInterval(async () => {
      for (const id of waiting) {
        try { await fetch(API + "/api/payCheck", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: id }) }); } catch (e) {}
      }
    }, 10000);
  });
}
