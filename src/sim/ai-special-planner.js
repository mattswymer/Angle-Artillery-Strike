(function (root, factory) {
  const dependency = typeof module === "object" && module.exports
    ? require("./ai-knockback.js") : root.AiKnockback;
  const api = factory(dependency);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiSpecialPlanner = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiKnockback) {
  "use strict";

  const FORTIFY_HEAL = 25;
  const FORTIFY_WEIGHTS = Object.freeze({ easy: 1.65, medium: 1.15, hard: 0.7 });
  const SHOCKWAVE_RADIUS = 6.2;
  const SHOCKWAVE_STRENGTH = 15;
  const SHOCKWAVE_WEIGHTS = Object.freeze({ easy: 0, medium: 35, hard: 220 });
  const FRIENDLY_EDGE_PENALTY = 55;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function difficulty(value) {
    const key = String(value || "medium").toLowerCase();
    return key === "easy" || key === "hard" ? key : "medium";
  }

  function radialImpulse(origin, target, radius, strength, upwardBias) {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const distance = Math.hypot(dx, dy);
    if (distance > radius) return null;
    const safeDistance = Math.max(0.1, distance);
    const falloff = Math.max(0.25, 1 - distance / radius);
    return Object.freeze({
      x: dx / safeDistance * strength * falloff,
      y: dy / safeDistance * strength * falloff + upwardBias,
      falloff,
      distance
    });
  }

  function evaluateFortify(snapshot, options, level) {
    if (options.characterId !== "rook") return null;
    const health = snapshot.actor.health;
    const maxHealth = snapshot.actor.maxHealth;
    if (!Number.isFinite(health) || !Number.isFinite(maxHealth)) return null;
    const healing = Math.min(FORTIFY_HEAL, Math.max(0, maxHealth - health));
    if (healing < 5) return null;
    const score = healing * FORTIFY_WEIGHTS[level];
    return Object.freeze({
      type: "attack",
      attackType: "special",
      specialBehavior: "fortify",
      targetId: snapshot.actor.id,
      score,
      expectedDamage: 0,
      expectedHealing: healing,
      knockoffScore: 0,
      indirectScore: 0,
      reason: "Fortify restores " + healing + " health"
    });
  }

  function evaluateShockwave(snapshot, options, level) {
    if (options.characterId !== "atlas") return null;
    const weight = SHOCKWAVE_WEIGHTS[level];
    if (weight <= 0) return null;
    const origin = { x: snapshot.actor.x, y: snapshot.actor.y };
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let knockoffValue = 0;
    let affectedEnemies = 0;
    let friendlyPenalty = 0;

    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown) continue;
      const impulse = radialImpulse(origin, enemy.lastKnown,
        SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH, 1.2);
      if (!impulse) continue;
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 1;
      if (confidence <= 0) continue;
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: enemy.lastKnown.x,
        worldWidth,
        impulse
      });
      const probability = confidence * edge.opportunity * 0.72;
      if (probability > 0) {
        knockoffValue += probability;
        affectedEnemies++;
      }
    }

    for (const ally of snapshot.allies) {
      if (!ally || ally.eliminated === true || ally.health === 0) continue;
      const impulse = radialImpulse(origin, ally,
        SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH, 1.2);
      if (!impulse) continue;
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: ally.x,
        worldWidth,
        impulse
      });
      friendlyPenalty += edge.opportunity * FRIENDLY_EDGE_PENALTY * impulse.falloff;
    }

    const knockoffScore = knockoffValue * weight;
    const score = knockoffScore - friendlyPenalty;
    if (score < 1) return null;
    return Object.freeze({
      type: "attack",
      attackType: "special",
      specialBehavior: "shockwave",
      targetId: null,
      score,
      expectedDamage: 0,
      expectedHealing: 0,
      knockoffScore,
      indirectScore: 0,
      affectedEnemies,
      expectedFriendlyKnockoffPenalty: friendlyPenalty,
      reason: "Shockwave may push " + affectedEnemies + " enemy target(s) toward a lethal boundary"
    });
  }

  function evaluateSpecials(snapshot, options = {}) {
    if (!snapshot || !snapshot.actor || !snapshot.terrain ||
        !Array.isArray(snapshot.enemyTracks) || !Array.isArray(snapshot.allies)) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    const characterId = String(options.characterId || "");
    const cooldown = Number.isFinite(options.specialCooldown) ? options.specialCooldown : 0;
    if (cooldown > 0 || !characterId) return Object.freeze([]);
    const level = difficulty(options.difficulty || snapshot.settings?.difficulty);
    const candidates = [
      evaluateFortify(snapshot, { ...options, characterId }, level),
      evaluateShockwave(snapshot, { ...options, characterId }, level)
    ].filter(Boolean);
    candidates.sort((a, b) => b.score - a.score);
    return Object.freeze(candidates);
  }

  return {
    FORTIFY_HEAL, FORTIFY_WEIGHTS, SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH,
    SHOCKWAVE_WEIGHTS, FRIENDLY_EDGE_PENALTY, radialImpulse, evaluateSpecials
  };
});
