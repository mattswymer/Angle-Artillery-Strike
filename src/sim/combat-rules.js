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

  function resolveMatchOutcome(blueAlive, redAlive) {
    if (blueAlive && redAlive) return null;
    if (blueAlive) return "Blue wins";
    if (redAlive) return "Red wins";
    return "Draw";
  }

  function sniperHitSegments(pose) {
    if (!pose) return [];
    const segments = [
      [pose.neckTop, pose.torsoTop, "chest"],
      [pose.torsoTop, pose.hips, "chest"],
      [pose.hips, pose.leftKnee, "legs"],
      [pose.leftKnee, pose.leftFoot, "legs"],
      [pose.hips, pose.rightKnee, "legs"],
      [pose.rightKnee, pose.rightFoot, "legs"]
    ];
    // Sniper rounds must collide with the visible stickman, not just the
    // compact torso collider. Arms are part of the rendered target too.
    if (pose.leftElbow && pose.leftHand) {
      segments.push([pose.torsoTop, pose.leftElbow, "chest"]);
      segments.push([pose.leftElbow, pose.leftHand, "chest"]);
    }
    if (pose.rightElbow && pose.rightHand) {
      segments.push([pose.torsoTop, pose.rightElbow, "chest"]);
      segments.push([pose.rightElbow, pose.rightHand, "chest"]);
    }
    return segments.filter(([from, to]) => from && to);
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

  function segmentCapsuleFraction(start, end, capsuleStart, capsuleEnd, radius) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const sx = capsuleEnd.x - capsuleStart.x;
    const sy = capsuleEnd.y - capsuleStart.y;
    const lengthSquared = sx * sx + sy * sy;
    const distanceAt = fraction => {
      const x = start.x + dx * fraction;
      const y = start.y + dy * fraction;
      const projection = lengthSquared > 1e-12
        ? Math.max(0, Math.min(1,
          ((x - capsuleStart.x) * sx + (y - capsuleStart.y) * sy) / lengthSquared))
        : 0;
      const nearestX = capsuleStart.x + sx * projection;
      const nearestY = capsuleStart.y + sy * projection;
      return (x - nearestX) ** 2 + (y - nearestY) ** 2;
    };
    const radiusSquared = radius * radius;
    if (distanceAt(0) <= radiusSquared) return 0;

    // Distance to a line segment is convex along the projectile path. Find
    // its closest approach, then bisect to recover the first contact point.
    let low = 0, high = 1;
    for (let i = 0; i < 28; i++) {
      const third = (high - low) / 3;
      const left = low + third;
      const right = high - third;
      if (distanceAt(left) <= distanceAt(right)) high = right;
      else low = left;
    }
    const closest = (low + high) / 2;
    if (distanceAt(closest) > radiusSquared) return null;

    low = 0;
    high = closest;
    for (let i = 0; i < 28; i++) {
      const middle = (low + high) / 2;
      if (distanceAt(middle) <= radiusSquared) high = middle;
      else low = middle;
    }
    return high;
  }

  return {
    DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit, resolveMatchOutcome,
    segmentCircleFraction, segmentCapsuleFraction, sniperHitSegments,
    recordDamage, recordElimination
  };
});
