"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiKnockback = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_BLAST_RADIUS = 2.6;
  const DIRECT_DELTA_V = 12;
  const EDGE_RANGE = 6;
  const MIN_USEFUL_HORIZONTAL_SPEED = 1.25;
  const FULL_HORIZONTAL_SPEED = 7.5;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  // Mirrors the character-center impulse used by resolveBlast for a direct hit:
  // radial direction from the impact point, a 0.2 minimum falloff, and the
  // small upward bias. This is an estimate, not a ragdoll simulation.
  function estimateDirectHitImpulse({
    target,
    impact,
    blastRadius = DEFAULT_BLAST_RADIUS,
    strength = DIRECT_DELTA_V
  } = {}) {
    if (!target || !impact) throw new TypeError("target and impact positions are required");
    finite(target.x, "target.x");
    finite(target.y, "target.y");
    finite(impact.x, "impact.x");
    finite(impact.y, "impact.y");
    finite(blastRadius, "blastRadius");
    finite(strength, "strength");
    if (!(blastRadius > 0) || !(strength > 0)) {
      throw new RangeError("blastRadius and strength must be positive");
    }

    const dx = target.x - impact.x;
    const dy = target.y - impact.y;
    const distance = Math.max(0.1, Math.hypot(dx, dy));
    const falloff = Math.max(0.2, 1 - distance / blastRadius);
    const deltaV = strength * falloff;
    return Object.freeze({
      x: dx / distance * deltaV,
      y: dy / distance * deltaV + 0.5,
      magnitude: Math.hypot(dx / distance * deltaV, dy / distance * deltaV + 0.5),
      distance,
      falloff
    });
  }

  // Scores only the horizontal component that actually points toward a lethal
  // side boundary. Edge proximity alone is not evidence of a likely knock-off.
  function scoreEdgeKnockoff({
    targetX,
    worldWidth,
    impulse,
    edgeRange = EDGE_RANGE,
    minHorizontalSpeed = MIN_USEFUL_HORIZONTAL_SPEED,
    fullHorizontalSpeed = FULL_HORIZONTAL_SPEED
  } = {}) {
    finite(targetX, "targetX");
    finite(worldWidth, "worldWidth");
    if (!impulse || !Number.isFinite(impulse.x)) {
      throw new TypeError("impulse.x must be finite");
    }
    finite(edgeRange, "edgeRange");
    finite(minHorizontalSpeed, "minHorizontalSpeed");
    finite(fullHorizontalSpeed, "fullHorizontalSpeed");
    if (!(worldWidth > 0) || targetX < 0 || targetX > worldWidth ||
        !(edgeRange > 0) || !(minHorizontalSpeed >= 0) ||
        !(fullHorizontalSpeed > minHorizontalSpeed)) {
      throw new RangeError("invalid edge knock-off parameters");
    }

    const horizontal = impulse.x;
    if (Math.abs(horizontal) <= minHorizontalSpeed) {
      return Object.freeze({
        direction: 0, edgeDistance: Math.min(targetX, worldWidth - targetX),
        edgeFactor: 0, forceFactor: 0, opportunity: 0
      });
    }

    const direction = Math.sign(horizontal);
    const edgeDistance = direction > 0 ? worldWidth - targetX : targetX;
    const edgeFactor = Math.max(0, Math.min(1, (edgeRange - edgeDistance) / edgeRange));
    const forceFactor = Math.max(0, Math.min(1,
      (Math.abs(horizontal) - minHorizontalSpeed) /
      (fullHorizontalSpeed - minHorizontalSpeed)
    ));
    return Object.freeze({
      direction, edgeDistance, edgeFactor, forceFactor,
      opportunity: edgeFactor * forceFactor
    });
  }

  return {
    DEFAULT_BLAST_RADIUS, DIRECT_DELTA_V, EDGE_RANGE,
    estimateDirectHitImpulse, scoreEdgeKnockoff
  };
});
