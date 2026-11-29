(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CombatRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DIRECT_DAMAGE = Object.freeze({ head: 50, chest: 40, legs: 30 });
  const MAX_SPLASH_DAMAGE = 29;

  function recordDamage(attacker, target, damage) {
    if (!attacker || !target || attacker.team === target.team || !(damage > 0)) return false;
    attacker.damageDealt = (attacker.damageDealt || 0) + damage;
    return true;
  }

  function recordElimination(attacker, target) {
    if (!attacker || !target || attacker.team === target.team) return false;
    attacker.eliminations = (attacker.eliminations || 0) + 1;
    return true;
  }

  function damageForHit({ direct = false, location = "splash", distance = 0, blastRadius = 0 } = {}) {
    if (direct) return DIRECT_DAMAGE[location] || 0;
    if (!(blastRadius > 0) || distance >= blastRadius || distance < 0) return 0;
    return 1 + Math.round((MAX_SPLASH_DAMAGE - 1) * (1 - distance / blastRadius));
  }

  function segmentCircleFraction(start, end, center, radius) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const fx = start.x - center.x;
    const fy = start.y - center.y;
    const a = dx * dx + dy * dy;
    if (a <= 1e-12) return fx * fx + fy * fy <= radius * radius ? 0 : null;
    const c = fx * fx + fy * fy - radius * radius;
    if (c <= 0) return 0;
    const b = 2 * (fx * dx + fy * dy);
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) return null;
    const root = Math.sqrt(discriminant);
    const first = (-b - root) / (2 * a);
    const second = (-b + root) / (2 * a);
    if (first >= 0 && first <= 1) return first;
    if (second >= 0 && second <= 1) return second;
    return null;
  }

  return {
    DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit,
    segmentCircleFraction, recordDamage, recordElimination
  };
});
