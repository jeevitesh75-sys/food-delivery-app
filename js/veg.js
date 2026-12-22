/* Shared veg-mode helper. mode: "off" | "all" (veg dishes everywhere) | "pure" (pure-veg restaurants only) */
(function () {
  var KEY = "vegMode";
  var NONVEG = /\b(chicken|mutton|fish|prawn|prawns|shrimp|egg|eggs|omelette|omelet|beef|pork|lamb|crab|keema|seafood|bacon|ham|salami|pepperoni|sausage|non[\s-]?veg|tandoori chicken|kebab|lollipop|wings|fingers)\b/i;
  var VEGWORD = /\b(veg|vegetable|paneer|mushroom|gobi|aloo|dal|dhal|corn|palak|jeera|curd|raita|sweet|dessert|ice cream|cake|juice|shake|soda|lassi|tea|coffee)\b/i;
  function mode() { try { return localStorage.getItem(KEY) || "off"; } catch (e) { return "off"; } }
  function set(m) { try { localStorage.setItem(KEY, m); } catch (e) {} document.dispatchEvent(new CustomEvent("vegmode", { detail: m })); }
  function isVegItem(f) {
    if (!f) return true;
    if (f.veg === true || f.isVeg === true) return true;
    if (f.veg === false || f.isVeg === false) return false;
    var t = String(f.type || f.category || "").toLowerCase();
    if (/non/.test(t)) return false;
    if (/veg/.test(t)) return true;
    var n = String(f.name || f);
    if (/\bveg\b/i.test(n) && !/non[\s-]?veg/i.test(n)) return true;
    return !NONVEG.test(n);
  }
  function isPureVegRes(res, foodNames) {
    if (res && (res.pureVeg === true || res.isPureVeg === true)) return true;
    if (res && (res.pureVeg === false)) return false;
    if (/pure\s*veg/i.test(String(res && res.cuisine || ""))) return true;
    if (!foodNames || !foodNames.length) return false;
    return foodNames.every(function (n) { return isVegItem({ name: n }); });
  }
  window.Veg = { mode: mode, set: set, isVegItem: isVegItem, isPureVegRes: isPureVegRes };
})();
