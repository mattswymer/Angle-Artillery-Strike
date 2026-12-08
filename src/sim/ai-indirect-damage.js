"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiIndirectDamage = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_BLAST_RADIUS = 2.6;
  const MAX_SPLASH_DAMAGE = 29;
  const FRIENDLY_FIRE_PENALTY = 1.35;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function splashDamageAtDistance(distance, blastRadius = DEFAULT_BLAST_RADIUS) {
    finite(distance, "distance");
    finite(blastRadius, "blastRadius");
    if (distance < 0 || !(blastRadius > 0)) {
      throw new RangeError("distance must be non-negative and blastRadius must be positive");
    }
    if (distance >= blastRadius) return 0;
    return 1 + Math.round((MAX_SPLASH_DAMAGE - 1) * (1 - distance / blastRadius));
  }

  // Estimates whether an uncertain last-known position falls inside a blast.
  // This deliberately reuses the planner's bounded radial hit-probability
  // model rather than treating the tracked point as the enemy's exact location.
  function estimateBlastDamage({
    point,
    track,
    blastRadius = DEFAULT_BLAST_RADIUS,
    maxDamage = MAX_SPLASH_DAMAGE
  } = {}) {
    if (!point || !track || !track.lastKnown) {
      throw new TypeError("blast point and enemy track are required");
    }
    for (const [label, value] of [
      ["point.x", point.x], ["point.y", point.y],
      ["track.lastKnown.x", track.lastKnown.x], ["track.lastKnown.y", track.lastKnown.y],
      ["blastRadius", blastRadius], ["maxDamage", maxDamage]
    ]) finite(value, label);
    const uncertainty = track.uncertaintyRadius;
    const confidence = track.confidence;
    finite(uncertainty, "track.uncertaintyRadius");
    if (uncertainty < 0 || !(blastRadius > 0) || !(maxDamage > 0)) {
      throw new RangeError("invalid blast damage parameters");
    }
    const distance = Math.hypot(track.lastKnown.x - point.x, track.lastKnown.y - point.y);
    const coverage = Math.min(1, (blastRadius / Math.max(blastRadius, uncertainty)) ** 2);
    const alignment = Math.max(0, 1 - distance / (uncertainty + blastRadius));
    const probability = coverage * alignment *
      (Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 1);
    const damage = splashDamageAtDistance(distance, blastRadius);
    return Object.freeze({
      distance,
      damage,
      probability,
      expectedDamage: damage * probability
    });
  }

  function scoreBlast({
    point,
    enemyTracks,
    allies = [],
    blastRadius = DEFAULT_BLAST_RADIUS,
    friendlyFirePenalty = FRIENDLY_FIRE_PENALTY
  } = {}) {
    if (!point || !Array.isArray(enemyTracks) || !Array.isArray(allies)) {
      throw new TypeError("blast point, enemyTracks, and allies are required");
    }
    finite(friendlyFirePenalty, "friendlyFirePenalty");
    if (!(friendlyFirePenalty >= 0)) throw new RangeError("friendlyFirePenalty must be non-negative");

    const enemies = enemyTracks.map(track => {
      const estimate = estimateBlastDamage({ point, track, blastRadius });
      return Object.freeze({ targetId: track.id, ...estimate });
    });
    const friendlies = allies.filter(ally =>
      ally && ally.eliminated !== true && ally.health !== 0
    ).map(ally => {
      const track = {
        id: ally.id,
        lastKnown: { x: ally.x, y: ally.y },
        uncertaintyRadius: 0,
        confidence: 1
      };
      const estimate = estimateBlastDamage({ point, track, blastRadius });
      return Object.freeze({ targetId: ally.id, ...estimate });
    });

    const expectedEnemyDamage = enemies.reduce((sum, item) => sum + item.expectedDamage, 0);
    const expectedFriendlyDamage = friendlies.reduce((sum, item) => sum + item.expectedDamage, 0);
    return Object.freeze({
      enemies: Object.freeze(enemies),
      friendlies: Object.freeze(friendlies),
      expectedEnemyDamage,
      expectedFriendlyDamage,
      collateralPenalty: expectedFriendlyDamage * friendlyFirePenalty,
      score: expectedEnemyDamage - expectedFriendlyDamage * friendlyFirePenalty
    });
  }

  return {
    DEFAULT_BLAST_RADIUS, MAX_SPLASH_DAMAGE, FRIENDLY_FIRE_PENALTY,
    splashDamageAtDistance, estimateBlastDamage, scoreBlast
  };
});
