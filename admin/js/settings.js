import { app } from "./fb.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const db = getFirestore(app);
const auth = getAuth(app);
const settingsRef = doc(db, "settings", "appConfig");
const $ = id => document.getElementById(id);

async function loadSettings() {
  let snap = await getDoc(settingsRef);
  if (!snap.exists()) {
    await setDoc(settingsRef, {
      foodMarkup: 20, platformFee: 3,
      fee0to3: 30, fee3to7: 50, fee7to10: 70, fee10plus: 100,
      todayProfitReset: 0,
      codEnabled: true, onlineEnabled: false
    });
    snap = await getDoc(settingsRef);
  }
  const data = snap.data();
  $("foodMarkup").value = data.foodMarkup || 20;
  $("platformFee").value = data.platformFee || 3;
  $("fee0to3").value = data.fee0to3 || 30;
  $("fee3to7").value = data.fee3to7 || 50;
  $("fee7to10").value = data.fee7to10 || 70;
  $("fee10plus").value = data.fee10plus || 100;

  // COD is on unless switched off. Online is off until you switch it on.
  $("codEnabled").checked = data.codEnabled !== false;
  $("onlineEnabled").checked = data.onlineEnabled === true;
  $("codEnabled").disabled = false;
  $("onlineEnabled").disabled = false;
  payMsg();
}

function payMsg(text) {
  const m = $("payMsg");
  if (!$("codEnabled").checked && !$("onlineEnabled").checked) {
    m.className = "warn"; m.textContent = "Both are off. Customers cannot place orders right now.";
  } else { m.className = ""; m.textContent = text || ""; }
}

// each payment switch saves by itself, only that one field
async function savePay(field, el) {
  el.disabled = true;
  try {
    await setDoc(settingsRef, { [field]: el.checked }, { merge: true });
    payMsg("Saved \u2713");
  } catch (e) {
    el.checked = !el.checked;
    payMsg("Could not save: " + e.message);
  }
  el.disabled = false;
}
$("codEnabled").addEventListener("change", e => savePay("codEnabled", e.target));
$("onlineEnabled").addEventListener("change", e => savePay("onlineEnabled", e.target));

window.saveSettings = async () => {
  // merge:true keeps every other field (payment switches, todayProfitReset ...)
  await setDoc(settingsRef, {
    foodMarkup: Number($("foodMarkup").value),
    platformFee: Number($("platformFee").value),
    fee0to3: Number($("fee0to3").value),
    fee3to7: Number($("fee3to7").value),
    fee7to10: Number($("fee7to10").value),
    fee10plus: Number($("fee10plus").value)
  }, { merge: true });
  alert("Settings Saved ✅");
};

onAuthStateChanged(auth, (user) => {
  if (!user) { location.href = "login.html"; return; }
  loadSettings();
});
