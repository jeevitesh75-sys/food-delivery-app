import { app } from "./fb.js";

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, query, where, getDocs,
  addDoc, updateDoc, deleteDoc, doc, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";


const db = getFirestore(app);
const auth = getAuth(app);

onAuthStateChanged(auth, (user) => {
  if (!user) {
    location.href = "login.html";
    return;
  }
  loadRestaurants();
});

const listEl = document.getElementById("restaurantList");
let editingFoodId = null;
let currentRestaurantId = null;
let menuUnsubscribers = {};

// ── LOAD ALL RESTAURANTS ──
async function loadRestaurants() {
  const snap = await getDocs(collection(db, "restaurants"));
  if (snap.empty) {
    listEl.innerHTML = `<div class="empty-state">No restaurants found</div>`;
    return;
  }

  listEl.innerHTML = "";
  snap.forEach(docSnap => {
    const r = docSnap.data();
    const restId = docSnap.id;

    const row = document.createElement("div");
    row.className = "rest-row";
    row.innerHTML = `
      <div>
        <div class="rest-name">${r.name || "Unnamed Restaurant"}</div>
        <div class="rest-meta">${r.address || r.phone || restId}</div>
      </div>
      <div class="chevron" id="chev-${restId}">›</div>
    `;

    const panel = document.createElement("div");
    panel.className = "menu-panel";
    panel.id = "panel-" + restId;
    panel.innerHTML = `
      <div class="rest-img-row">
        <img id="restimg-preview-${restId}" class="rest-img-preview" src="${r.image || 'https://via.placeholder.com/60'}" onerror="this.src='https://via.placeholder.com/60'">
        <input id="restimg-${restId}" placeholder="Restaurant image URL" value="${r.image || ''}">
        <button onclick="window.updateRestaurantImage('${restId}')">Update Image</button>
      </div>

      <div class="add-food-row">
        <input id="fname-${restId}" placeholder="Food name">
        <input id="fprice-${restId}" placeholder="Price" type="number">
        <input id="fimg-${restId}" placeholder="Image URL">
        <select id="fveg-${restId}" title="Veg or Non-veg"><option value="veg">🟢 Veg</option><option value="nonveg">🔴 Non-veg</option></select>
        <button onclick="window.addFood('${restId}')">Add</button>
      </div>
      <div class="scan-row" style="margin:6px 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <label for="scanfile-${restId}" class="scan-btn" style="display:inline-block;padding:10px 14px;border-radius:10px;background:#249B55;color:#fff;font-weight:700;cursor:pointer">📷 Upload menu card</label>
        <input type="file" id="scanfile-${restId}" accept="image/*" multiple style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden">
        <button type="button" data-imgfill="${restId}" style="padding:10px 14px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-weight:700">🖼 Auto-fill images</button>
        <span id="scanmsg-${restId}" style="font-size:13px;opacity:.75"></span>
      </div>
      <div id="foodlist-${restId}">
        <div class="loading-state">Loading menu...</div>
      </div>
    `;

    row.onclick = () => togglePanel(restId);

    listEl.appendChild(row);
    listEl.appendChild(panel);
  });
}

function togglePanel(restId) {
  const panel = document.getElementById("panel-" + restId);
  const chev = document.getElementById("chev-" + restId);
  const isOpen = panel.classList.contains("show");

  // close all other panels
  document.querySelectorAll(".menu-panel.show").forEach(p => p.classList.remove("show"));
  document.querySelectorAll(".chevron.open").forEach(c => c.classList.remove("open"));

  if (!isOpen) {
    panel.classList.add("show");
    chev.classList.add("open");
    listenToMenu(restId);
  }
}

function listenToMenu(restId) {
  if (menuUnsubscribers[restId]) return; // already listening

  const q = query(collection(db, "menu"), where("restaurantId", "==", restId));
  menuUnsubscribers[restId] = onSnapshot(q, snap => {
    const foodListEl = document.getElementById("foodlist-" + restId);
    if (!foodListEl) return;

    if (snap.empty) {
      foodListEl.innerHTML = `<div class="empty-state">No food items yet</div>`;
      return;
    }

    let html = "";
    snap.forEach(docSnap => {
      const f = docSnap.data();
      const id = docSnap.id;
      html += `
        <div class="food-item">
          <div class="food-left">
            <img class="food-img" src="${f.image || 'https://via.placeholder.com/42'}" onerror="this.src='https://via.placeholder.com/42'">
            <div>
              <div class="food-name">${f.name}</div>
              <div class="food-price">₹${f.price}</div>
              <div class="food-status ${f.enabled ? 'status-on' : 'status-off'}">${f.enabled ? 'Enabled' : 'Disabled'}</div>
            </div>
          </div>
          <div class="food-actions">
            <button class="${f.enabled ? 'btn-toggle-on' : 'btn-toggle-off'}" onclick="window.toggleFood('${id}', ${f.enabled})">${f.enabled ? 'Disable' : 'Enable'}</button>
            <button class="btn-edit" onclick="window.openEdit('${id}', '${(f.name||'').replace(/'/g,"\\'")}', ${f.price}, '${(f.image||'').replace(/'/g,"\\'")}')">Edit</button>
            <button class="btn-delete" onclick="window.deleteFood('${id}')">Delete</button>
          </div>
        </div>
      `;
    });
    foodListEl.innerHTML = html;
  });
}

// ── UPDATE RESTAURANT IMAGE ──
window.updateRestaurantImage = async (restId) => {
  const newImg = document.getElementById(`restimg-${restId}`).value.trim();
  if (!newImg) { alert("Enter an image URL first"); return; }

  await updateDoc(doc(db, "restaurants", restId), { image: newImg });
  document.getElementById(`restimg-preview-${restId}`).src = newImg;
  alert("Restaurant image updated!");
};

// ── ADD FOOD ──
window.addFood = async (restId) => {
  const name = document.getElementById(`fname-${restId}`).value.trim();
  const price = document.getElementById(`fprice-${restId}`).value.trim();
  const image = document.getElementById(`fimg-${restId}`).value.trim();
  const veg = (document.getElementById(`fveg-${restId}`)?.value || "veg") === "veg";

  if (!name || !price) { alert("Enter food name and price"); return; }

  await addDoc(collection(db, "menu"), {
    name, price: Number(price), image, veg, restaurantId: restId, enabled: true
  });

  document.getElementById(`fname-${restId}`).value = "";
  document.getElementById(`fprice-${restId}`).value = "";
  document.getElementById(`fimg-${restId}`).value = "";
};

// ── TOGGLE ENABLE/DISABLE ──
window.toggleFood = async (id, current) => {
  await updateDoc(doc(db, "menu", id), { enabled: !current });
};

// ── DELETE ──
window.deleteFood = async (id) => {
  if (!confirm("Delete this food item?")) return;
  await deleteDoc(doc(db, "menu", id));
};

// ── EDIT ──
window.openEdit = (id, name, price, image) => {
  editingFoodId = id;
  document.getElementById("editName").value = name;
  document.getElementById("editPrice").value = price;
  document.getElementById("editImage").value = image;
  document.getElementById("editModal").classList.add("show");
};

window.closeEdit = () => {
  document.getElementById("editModal").classList.remove("show");
  editingFoodId = null;
};

window.saveEdit = async () => {
  if (!editingFoodId) return;
  await updateDoc(doc(db, "menu", editingFoodId), {
    name: document.getElementById("editName").value.trim(),
    price: Number(document.getElementById("editPrice").value),
    image: document.getElementById("editImage").value.trim()
  });
  window.closeEdit();
};

// ── MENU CARD SCAN: upload photo(s) of a menu card, check the items, add them all ──
const SCAN_API = "https://www.elurufoods.shop";

function shrinkPhoto(file) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const make = (max, q) => {
        const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas");
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        return c.toDataURL("image/jpeg", q);
      };
      let d = make(1400, 0.8);
      if (d.length > 3000000) d = make(1200, 0.6);
      URL.revokeObjectURL(url); ok(d);
    };
    im.onerror = () => { URL.revokeObjectURL(url); bad(new Error("Could not read that photo")); };
    im.src = url;
  });
}

let scanBar = null, scanBarTimer = null;
function scanSay(text, keep) {
  if (!scanBar) {
    scanBar = document.createElement("div");
    scanBar.style.cssText = "position:fixed;left:12px;right:12px;bottom:84px;z-index:100001;background:#111;color:#fff;border-radius:12px;padding:12px 14px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.4)";
    document.body.appendChild(scanBar);
  }
  scanBar.textContent = text; scanBar.style.display = "block";
  clearTimeout(scanBarTimer);
  if (!keep) scanBarTimer = setTimeout(() => { scanBar.style.display = "none"; }, 6000);
}

// The label opens the phone's photo picker (works inside the Android app, a hidden button does not).
document.addEventListener("click", (e) => {
  const lab = e.target && e.target.closest && e.target.closest("label.scan-btn");
  if (!lab) return;
  const inp = document.getElementById(lab.getAttribute("for"));
  if (inp) inp.value = "";          // so picking the same photo twice still counts
  scanSay("Opening photo picker...");
}, true);
function onPicked(e) {
  const t = e.target;
  if (!t || !t.id || t.id.indexOf("scanfile-") !== 0 || !t.files || !t.files.length) return;
  const files = [...t.files], id = t.id.slice(9);
  if (t.__busy) return;
  t.__busy = true;
  runScan(id, files).finally(() => { t.__busy = false; });
}
document.addEventListener("change", onPicked, true);
document.addEventListener("input", onPicked, true);

async function runScan(restId, files) {
  if (!files.length) return;
  const msg = document.getElementById("scanmsg-" + restId) || { textContent: "" }, all = [];
  try {
    for (let i = 0; i < files.length; i++) {
      msg.textContent = "Reading photo " + (i + 1) + " of " + files.length + "... (about 10 seconds)";
      scanSay("Photo " + (i + 1) + " of " + files.length + " selected. Preparing it...", true);
      const image = await shrinkPhoto(files[i]);
      scanSay("Sending photo " + (i + 1) + " to the scanner. Wait about 10 seconds...", true);
      const r = await fetch(SCAN_API + "/api/menuScan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image, idToken: await auth.currentUser.getIdToken() })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j.error || "Scan failed") + " (code " + r.status + ")");
      all.push(...j.items);
    }
    msg.textContent = "";
    if (!all.length) { scanSay("No items found. Try a clearer, straight photo of the menu."); alert("No items found. Try a clearer, straight photo of the menu."); return; }
    scanSay("Found " + all.length + " items. Opening the list...");
    await reviewScan(restId, all);
  } catch (e) {
    msg.textContent = "";
    scanSay("Menu scan failed: " + e.message);
    alert("Menu scan: " + e.message);
  }
}

async function reviewScan(restId, items) {
  const have = new Set((await getDocs(query(collection(db, "menu"), where("restaurantId", "==", restId))))
    .docs.map(d => String(d.data().name || "").trim().toLowerCase()));
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center";
  const card = document.createElement("div");
  card.style.cssText = "background:#fff;color:#111;width:100%;max-width:560px;max-height:88vh;display:flex;flex-direction:column;border-radius:18px 18px 0 0;font-family:system-ui,sans-serif";
  const head = document.createElement("div");
  head.style.cssText = "padding:16px 16px 8px;font-weight:800;font-size:17px";
  head.textContent = "Check the items before adding";
  const hint = document.createElement("div");
  hint.style.cssText = "padding:0 16px 8px;font-size:12.5px;opacity:.7";
  hint.textContent = "Fix any wrong name or price. Paste an image link under a dish if you have one. Untick what you do not want. Items already in this menu are unticked.";
  const list = document.createElement("div");
  list.style.cssText = "overflow:auto;padding:0 12px;flex:1";
  const rows = [];
  items.forEach(it => {
    const dup = have.has(it.name.trim().toLowerCase());
    const row = document.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #e6e6e6";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !dup; cb.style.cssText = "width:20px;height:20px;flex:none";
    const nm = document.createElement("input"); nm.value = it.name; nm.style.cssText = "flex:1;min-width:0;padding:8px;border:1px solid #ccc;border-radius:8px;font-size:14px";
    const pr = document.createElement("input"); pr.type = "number"; pr.value = it.price; pr.style.cssText = "width:78px;padding:8px;border:1px solid #ccc;border-radius:8px;font-size:14px";
    const im = document.createElement("input"); im.type = "url"; im.placeholder = "Image link (optional)"; im.value = it.image || ""; im.style.cssText = "flex:1 1 100%;margin-left:28px;padding:7px;border:1px solid #ddd;border-radius:8px;font-size:12.5px";
    row.append(cb, nm, pr);
    if (dup) { const t = document.createElement("span"); t.textContent = "in menu"; t.style.cssText = "font-size:11px;color:#b45309;flex:none"; row.append(t); }
    cb.onchange = count;
    row.append(im); list.append(row); rows.push({ cb, nm, pr, im });
  });
  const foot = document.createElement("div");
  foot.style.cssText = "display:flex;gap:10px;padding:12px 16px;border-top:1px solid #e6e6e6";
  const cancel = document.createElement("button"); cancel.textContent = "Cancel";
  cancel.style.cssText = "flex:1;padding:12px;border:1px solid #ccc;border-radius:10px;background:#fff;font-weight:700";
  const add = document.createElement("button");
  add.style.cssText = "flex:2;padding:12px;border:0;border-radius:10px;background:#249B55;color:#fff;font-weight:800";
  function count() { const n = rows.filter(r => r.cb.checked).length; add.textContent = "Add " + n + " items"; add.disabled = !n; add.style.opacity = n ? 1 : .5; }
  cancel.onclick = () => box.remove();
  add.onclick = async () => {
    const pick = rows.filter(r => r.cb.checked).map(r => ({ name: r.nm.value.trim(), price: Number(r.pr.value), image: r.im.value.trim() })).filter(x => x.name && x.price > 0);
    if (!pick.length) return;
    add.disabled = true; add.textContent = "Adding...";
    let ok = 0, bad = 0, last = "";
    for (const x of pick) {
      let done = false;
      for (let t = 0; t < 3 && !done; t++) {
        try { await addDoc(collection(db, "menu"), { name: x.name, price: x.price, image: /^https?:\/\//i.test(x.image) ? x.image : "", restaurantId: restId, enabled: true }); done = true; ok++; }
        catch (e) { last = e.message; await new Promise(r => setTimeout(r, 400)); }
      }
      if (!done) bad++;
      add.textContent = "Adding " + (ok + bad) + "/" + pick.length;
    }
    box.remove();
    alert(ok + " items added to the menu." + (bad ? " " + bad + " failed (" + last + "). Scan again to add the rest; items already added are unticked." : ""));
  };
  foot.append(cancel, add);
  card.append(head, hint, list, foot); box.append(card); document.body.append(box);
  count();
}


// ── AUTO-FILL IMAGE LINKS (links only, nothing is stored) ──
document.addEventListener("click", (e) => {
  const b = e.target && e.target.closest && e.target.closest("[data-imgfill]");
  if (b && !b.__busy) { b.__busy = true; autoFillImages(b.getAttribute("data-imgfill")).finally(() => { b.__busy = false; }); }
});
async function autoFillImages(restId) {
  try {
    const snap = await getDocs(query(collection(db, "menu"), where("restaurantId", "==", restId)));
    const todo = snap.docs.filter(d => !String(d.data().image || "").trim()).map(d => ({ id: d.id, name: String(d.data().name || "") }));
    if (!todo.length) return alert("Every item in this menu already has an image.");
    const found = []; let stopped = "", noteLast = "";
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < todo.length && !stopped; i += 12) {
      const chunk = todo.slice(i, i + 12);
      for (let tryNo = 0; tryNo < 2; tryNo++) {
        scanSay("Finding photos " + Math.min(i + 12, todo.length) + " of " + todo.length + "... (found " + found.length + ")", true);
        let r, j;
        try {
          r = await fetch(SCAN_API + "/api/imageSearch", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ names: chunk.map(x => x.name), idToken: await auth.currentUser.getIdToken() })
          });
          j = await r.json().catch(() => ({}));
        } catch (e) { stopped = e.message; break; }
        if (r.ok) {
          if (j.note) noteLast = j.note;
          chunk.forEach((x, k) => { const u = j.results && j.results[k] && j.results[k].url; if (u) found.push({ id: x.id, name: x.name, url: u }); });
          stopped = ""; break;
        }
        stopped = (j.error || "Search failed") + " (code " + r.status + ")";
        if (/limit/i.test(stopped) && tryNo === 0) { scanSay("Pixabay asked to slow down. Waiting 60 seconds...", true); await wait(60000); stopped = ""; continue; }
        break;
      }
      if (!stopped) await wait(8000);
    }
    scanSay("Found " + found.length + " of " + todo.length + " photos.");
    if (!found.length) return alert(stopped ? "Auto-fill images: " + stopped : "No photos found." + (noteLast ? " " + noteLast : ""));
    if (stopped) alert("Stopped early: " + stopped + ". You can save the " + found.length + " photos found so far, then tap Auto-fill again for the rest.");
    reviewImages(found);
  } catch (e) { scanSay("Auto-fill failed: " + e.message); alert("Auto-fill images: " + e.message); }
}
function reviewImages(found) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center";
  const card = document.createElement("div");
  card.style.cssText = "background:#fff;color:#111;width:100%;max-width:560px;max-height:88vh;display:flex;flex-direction:column;border-radius:18px 18px 0 0;font-family:system-ui,sans-serif";
  const head = document.createElement("div"); head.style.cssText = "padding:16px 16px 8px;font-weight:800;font-size:17px"; head.textContent = "Check the photos";
  const hint = document.createElement("div"); hint.style.cssText = "padding:0 16px 8px;font-size:12.5px;opacity:.7"; hint.textContent = "Untick any photo that does not match the dish. Unticked items stay without an image.";
  const list = document.createElement("div"); list.style.cssText = "overflow:auto;padding:0 12px;flex:1";
  const rows = [];
  found.forEach(f => {
    const row = document.createElement("label");
    row.style.cssText = "display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid #e6e6e6";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = true; cb.style.cssText = "width:20px;height:20px;flex:none";
    const im = document.createElement("img"); im.src = f.url; im.loading = "lazy"; im.style.cssText = "width:56px;height:56px;object-fit:cover;border-radius:8px;flex:none;background:#eee";
    const t = document.createElement("span"); t.textContent = f.name; t.style.cssText = "flex:1;font-size:14px;font-weight:600";
    row.append(cb, im, t); cb.onchange = count; list.append(row); rows.push({ cb, f });
  });
  const foot = document.createElement("div"); foot.style.cssText = "display:flex;gap:10px;padding:12px 16px;border-top:1px solid #e6e6e6";
  const cancel = document.createElement("button"); cancel.textContent = "Cancel"; cancel.style.cssText = "flex:1;padding:12px;border:1px solid #ccc;border-radius:10px;background:#fff;font-weight:700";
  const save = document.createElement("button"); save.style.cssText = "flex:2;padding:12px;border:0;border-radius:10px;background:#249B55;color:#fff;font-weight:800";
  function count() { const n = rows.filter(r => r.cb.checked).length; save.textContent = "Save " + n + " photos"; save.disabled = !n; save.style.opacity = n ? 1 : .5; }
  cancel.onclick = () => box.remove();
  save.onclick = async () => {
    const pick = rows.filter(r => r.cb.checked).map(r => r.f); let ok = 0, bad = 0;
    save.disabled = true;
    for (const f of pick) {
      try { await updateDoc(doc(db, "menu", f.id), { image: f.url }); ok++; } catch (e) { bad++; }
      save.textContent = "Saving " + (ok + bad) + "/" + pick.length;
    }
    box.remove(); alert(ok + " photos saved." + (bad ? " " + bad + " failed. Run Auto-fill again for the rest." : ""));
  };
  foot.append(cancel, save); card.append(head, hint, list, foot); box.append(card); document.body.append(box); count();
}
