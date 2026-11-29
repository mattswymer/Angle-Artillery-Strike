(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CombatRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DIRECT_DAMAGE = Object.freeze({ head: 56, chest: 42, legs: 28 });
  const MAX_SPLASH_DAMAGE = 25;

  function damageForHit({ direct = false, location = "splash", distance = 0, blastRadius = 0 } = {}) {
    if (direct) return DIRECT_DAMAGE[location] || 0;
    if (!(blastRadius > 0) || distance >= blastRadius || distance < 0) return 0;
    return Math.round(MAX_SPLASH_DAMAGE * (1 - distance / blastRadius));
  }

  return { DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit };
});
