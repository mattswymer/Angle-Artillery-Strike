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


  const FLAME_RANGE = 5.4;
  const FLAME_CONE_DEGREES = 55;
  const FLAME_INNER_RANGE = 2.7;
  const FLAME_INNER_DAMAGE = 50;
  const FLAME_OUTER_DAMAGE = 25;
  const FLAME_FRIENDLY_FIRE_WEIGHT = 1.15;

  function terrainBlocks(snapshot, from, to) {
    const terrain = snapshot.terrain;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(distance / Math.max(0.04, terrain.cellSize * 0.45)));
    for (let step = 1; step < steps; step++) {
      const fraction = step / steps;
      const x = from.x + (to.x - from.x) * fraction;
      const y = from.y + (to.y - from.y) * fraction;
      const column = Math.floor(x / terrain.cellSize);
      const row = Math.floor((y - terrain.originY) / terrain.cellSize);
      if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) continue;
      if (terrain.mask[row * terrain.columns + column]) return true;
    }
    return false;
  }

  function evaluateFlamethrower(snapshot, options, level) {
    if (options.characterId !== "torch") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = snapshot.allies.filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const confidenceOf = track => Number.isFinite(track.confidence)
      ? Math.max(0, Math.min(1, track.confidence)) : 0.5;
    let best = null;
    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      const origin = { x: actor.x, y: actor.y + 0.65 };
      let expectedDamage = 0;
      let expectedFriendlyDamage = 0;
      let affectedEnemies = 0;
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.05 || distance > FLAME_RANGE) continue;
        const dot = (dx * direction.x + dy * direction.y) / distance;
        if (dot < Math.cos(FLAME_CONE_DEGREES * Math.PI / 360)) continue;
        if (terrainBlocks(snapshot, origin, target)) continue;
        const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
          ? Math.max(0, enemy.uncertaintyRadius) : 1.5;
        const confidence = confidenceOf(enemy);
        const spatialCertainty = 1 / (1 + uncertainty * 0.45);
        const expected = distance <= FLAME_INNER_RANGE ? FLAME_INNER_DAMAGE : FLAME_OUTER_DAMAGE;
        expectedDamage += expected * confidence * spatialCertainty;
        affectedEnemies++;
      }
      for (const ally of allies) {
        const target = { x: ally.x, y: ally.y + 0.65 };
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.05 || distance > FLAME_RANGE) continue;
        const dot = (dx * direction.x + dy * direction.y) / distance;
        if (dot < Math.cos(FLAME_CONE_DEGREES * Math.PI / 360)) continue;
        if (terrainBlocks(snapshot, origin, target)) continue;
        expectedFriendlyDamage += (distance <= FLAME_INNER_RANGE
          ? FLAME_INNER_DAMAGE : FLAME_OUTER_DAMAGE);
      }
      const score = expectedDamage - expectedFriendlyDamage * FLAME_FRIENDLY_FIRE_WEIGHT;
      if (affectedEnemies && score > (best?.score ?? 0)) {
        best = Object.freeze({
          type: "attack",
          attackType: "special",
          specialBehavior: "flamethrower",
          targetId: null,
          angleDegrees,
          score,
          expectedDamage,
          expectedFriendlyDamage,
          affectedEnemies,
          expectedHealing: 0,
          knockoffScore: 0,
          indirectScore: 0,
          reason: "Flamethrower can reach " + affectedEnemies + " enemy target(s)"
        });
      }
    }
    if (!best || best.score < (level === "easy" ? 12 : 8)) return null;
    return best;
  }


  const SNIPER_TORSO_DAMAGE = 50;
  const SNIPER_HEADSHOT_BONUS = 5;
  const SNIPER_FRIENDLY_FIRE_PENALTY = 65;

  function pointSegmentDistance(point, start, end) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared <= 1e-9) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
  }

  function evaluateSniper(snapshot, options, level) {
    if (options.characterId !== "viper") return null;
    const actor = snapshot.actor;
    const origin = { x: actor.x, y: actor.y + 0.65 };
    const maxRange = Math.max(snapshot.settings?.worldWidth || snapshot.terrain.width, snapshot.terrain.width);
    const allies = snapshot.allies.filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    let best = null;
    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown || !Number.isFinite(enemy.lastKnown.x) ||
          !Number.isFinite(enemy.lastKnown.y)) continue;
      const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
      const dx = target.x - origin.x, dy = target.y - origin.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.1 || distance > maxRange) continue;
      if (terrainBlocks(snapshot, origin, target)) continue;

      const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
        ? Math.max(0, enemy.uncertaintyRadius) : 2;
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 0.5;
      const hitProbability = confidence / (1 + uncertainty * 0.8);
      if (hitProbability < (level === "easy" ? 0.22 : 0.12)) continue;

      const friendlyRisk = allies.reduce((risk, ally) => {
        const point = { x: ally.x, y: ally.y + 0.65 };
        const separation = pointSegmentDistance(point, origin, target);
        if (separation > 0.28) return risk;
        return risk + (1 - separation / 0.28);
      }, 0);
      const expectedDamage = hitProbability * (SNIPER_TORSO_DAMAGE + SNIPER_HEADSHOT_BONUS);
      const friendlyPenalty = friendlyRisk * SNIPER_FRIENDLY_FIRE_PENALTY;
      const score = expectedDamage - friendlyPenalty;
      if (score <= 0 || score <= (best?.score ?? 0)) continue;
      const angleDegrees = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      best = Object.freeze({
        type: "attack",
        attackType: "special",
        specialBehavior: "sniper",
        targetId: enemy.id || null,
        angleDegrees,
        score,
        expectedDamage,
        hitProbability,
        expectedHealing: 0,
        knockoffScore: 0,
        indirectScore: 0,
        expectedFriendlyDamage: friendlyPenalty,
        reason: "Sniper has a clear line to an observed target"
      });
    }
    return best ? Object.freeze([best]) : null;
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
      evaluateShockwave(snapshot, { ...options, characterId }, level),
      evaluateFlamethrower(snapshot, { ...options, characterId }, level),
      evaluateSniper(snapshot, { ...options, characterId }, level)
    ].filter(Boolean);
    candidates.sort((a, b) => b.score - a.score);
    return Object.freeze(candidates);
  }

  return {
    FORTIFY_HEAL, FORTIFY_WEIGHTS, SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH,
    SHOCKWAVE_WEIGHTS, FRIENDLY_EDGE_PENALTY, FLAME_RANGE, FLAME_CONE_DEGREES,
    terrainBlocks, pointSegmentDistance, radialImpulse, evaluateSpecials
  };
});
