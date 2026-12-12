(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports ? require("./ai-trajectory.js") : root.AiTrajectory
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiTargetSolver = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiTrajectory) {
  "use strict";

  const TARGET_HEIGHT = 0.72;
  const HIT_RADIUS = 0.46;
  const FRIENDLY_RADIUS = 0.5;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function towardTarget(actorX, targetX, angle) {
    const dx = targetX - actorX;
    if (Math.abs(dx) <= 0.9) return true;
    return Math.sign(dx) * Math.cos(angle * Math.PI / 180) >= 0.35;
  }

  function friendlyBlocksPath(points, friendlies, duration, shooterId) {
    for (const ally of friendlies) {
      const minimumTime = ally.id === shooterId ? 0.14 : 0;
      const path = minimumTime ? points.filter(point => point.time >= minimumTime) : points;
      if (!path.length) continue;
      const closest = AiTrajectory.closestApproach(path, {
        x: ally.x, y: ally.y + TARGET_HEIGHT
      });
      if (closest.distance <= FRIENDLY_RADIUS && closest.time <= duration) return true;
    }
    return false;
  }

  function solve(snapshot, options = {}) {
    if (!snapshot?.actor || !snapshot.terrain || !Array.isArray(snapshot.enemyTracks)) {
      throw new TypeError("A battlefield snapshot with targets is required");
    }
    const origins = new Map((options.muzzleOrigins || []).map(item => [
      Math.round(item.angleDegrees), { x: item.x, y: item.y }
    ]));
    if (!origins.size) throw new TypeError("Angle-specific muzzle origins are required");

    const gravity = Number.isFinite(options.gravity) ? options.gravity : 10;
    const timeStep = Number.isFinite(options.timeStep) ? options.timeStep : 1 / 50;
    const maxTime = Number.isFinite(options.maxTime) ? options.maxTime : 6;
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    const terrain = snapshot.terrain;
    const friendlies = [snapshot.actor, ...(snapshot.allies || [])];
    const results = [];

    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown || !Number.isFinite(enemy.lastKnown.x) ||
          !Number.isFinite(enemy.lastKnown.y)) continue;
      const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + TARGET_HEIGHT };
      let best = null;

      const evaluate = (angle, power) => {
        angle = ((angle % 360) + 360) % 360;
        if (!towardTarget(snapshot.actor.x, target.x, angle)) return;
        const origin = origins.get(Math.round(angle));
        if (!origin) return;
        const launch = AiTrajectory.findClearLaunchOrigin(origin, angle, terrain, 0.13, 1.8);
        if (!launch) return;
        const path = AiTrajectory.simulate({
          origin: launch, angle, power, terrain, worldWidth, gravity,
          timeStep, maxTime, projectileRadius: 0.105
        });
        const closest = AiTrajectory.closestApproach(path.points, target);
        if (!Number.isFinite(closest.distance)) return;
        if (friendlyBlocksPath(path.points, friendlies, closest.time, snapshot.actor.id)) return;
        const candidate = {
          type: "attack", attackType: "normal", targetId: enemy.id,
          angleDegrees: angle, power,
          closestApproach: closest.distance,
          estimatedPass: { x: closest.x, y: closest.y, time: closest.time },
          estimatedImpact: { ...path.impact },
          hit: closest.distance <= HIT_RADIUS
        };
        if (!best || candidate.closestApproach < best.closestApproach - 1e-6 ||
            (Math.abs(candidate.closestApproach - best.closestApproach) <= 1e-6 &&
             candidate.power < best.power)) best = candidate;
      };

      // Broad search, followed by a local refinement around the best trajectory.
      for (let angle = 0; angle < 360; angle += 4) {
        if (!towardTarget(snapshot.actor.x, target.x, angle)) continue;
        for (let power = 10; power <= 100; power += 4) evaluate(angle, power);
      }
      if (best) {
        const centerAngle = best.angleDegrees;
        const centerPower = best.power;
        for (let angleOffset = -4; angleOffset <= 4; angleOffset += 0.5) {
          for (let powerOffset = -8; powerOffset <= 8; powerOffset += 1) {
            const power = centerPower + powerOffset;
            if (power < 10 || power > 100) continue;
            evaluate(centerAngle + angleOffset, power);
          }
        }
      }
      if (best) results.push(Object.freeze(best));
    }

    results.sort((a, b) =>
      Number(b.hit) - Number(a.hit) ||
      a.closestApproach - b.closestApproach ||
      a.power - b.power ||
      String(a.targetId).localeCompare(String(b.targetId))
    );
    return Object.freeze(results);
  }

  return { solve, TARGET_HEIGHT, HIT_RADIUS, FRIENDLY_RADIUS };
});
