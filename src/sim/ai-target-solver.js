(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports ? require("./ai-trajectory.js") : root.AiTrajectory
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiTargetSolver = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiTrajectory) {
  "use strict";

  const PROJECTILE_RADIUS = 0.105;
  const TARGET_HALF_WIDTH = 0.22;
  const TARGET_BOTTOM = -0.04;
  const TARGET_TOP = 1.04;
  const FRIENDLY_RADIUS = 0.22;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function segmentIntersectsBox(from, to, box, expansion = 0) {
    const minX = box.x - TARGET_HALF_WIDTH - expansion;
    const maxX = box.x + TARGET_HALF_WIDTH + expansion;
    const minY = box.y + TARGET_BOTTOM - expansion;
    const maxY = box.y + TARGET_TOP + expansion;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    let enter = 0;
    let exit = 1;
    for (const [origin, delta, min, max] of [
      [from.x, dx, minX, maxX],
      [from.y, dy, minY, maxY]
    ]) {
      if (Math.abs(delta) < 1e-10) {
        if (origin < min || origin > max) return null;
        continue;
      }
      let a = (min - origin) / delta;
      let b = (max - origin) / delta;
      if (a > b) [a, b] = [b, a];
      enter = Math.max(enter, a);
      exit = Math.min(exit, b);
      if (enter > exit) return null;
    }
    return enter >= 0 && enter <= 1 ? enter : null;
  }

  function firstBoxHit(points, box, projectileRadius, minimumTime = 0) {
    for (let index = 1; index < points.length; index++) {
      const from = points[index - 1];
      const to = points[index];
      if (to.time < minimumTime) continue;
      const fraction = segmentIntersectsBox(from, to, box, projectileRadius);
      if (fraction == null) continue;
      const time = from.time + (to.time - from.time) * fraction;
      if (time < minimumTime) continue;
      return {
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction,
        time
      };
    }
    return null;
  }

  // The projectile shares its owner's negative Planck collision group, so
  // the live physics engine intentionally ignores owner collisions. Teammates
  // must be protected from both a direct projectile hit and the normal blast.
  function friendlyBlocksShot(points, allies, impact, blastRadius = 2.6, targetHit = null) {
    for (const ally of allies) {
      const allyHit = firstBoxHit(points, ally, PROJECTILE_RADIUS, 0);
      if (allyHit && (!targetHit || allyHit.time <= targetHit.time + 1e-8)) return true;
      if (!impact || !Number.isFinite(impact.x) || !Number.isFinite(impact.y)) continue;
      const dx = Math.max(0, Math.abs(impact.x - ally.x) - TARGET_HALF_WIDTH);
      const minY = ally.y + TARGET_BOTTOM;
      const maxY = ally.y + TARGET_TOP;
      const dy = impact.y < minY ? minY - impact.y
        : impact.y > maxY ? impact.y - maxY : 0;
      if (Math.hypot(dx, dy) <= blastRadius + 0.05) return true;
    }
    return false;
  }

  function terrainBlocksTargetForShot(actor, target, impact) {
    if (!impact || impact.type !== "terrain" ||
        ![actor?.x, target?.x, target?.y, impact.x, impact.y].every(Number.isFinite)) {
      return false;
    }
    const targetIsBeyondImpact =
      (target.x - actor.x) * (target.x - impact.x) > 0 &&
      Math.abs(target.x - impact.x) > TARGET_HALF_WIDTH + PROJECTILE_RADIUS &&
      impact.y < target.y + TARGET_TOP;
    return targetIsBeyondImpact;
  }

  function isDirectFire(angleDegrees, power) {
    const angle = ((angleDegrees % 360) + 360) % 360;
    const horizontalDeviation = Math.min(angle, Math.abs(180 - angle), 360 - angle);
    return horizontalDeviation <= 3 && power === 100;
  }

  function makeMuzzleMap(items) {
    const map = new Map();
    for (const item of items || []) {
      if (!Number.isFinite(item.angleDegrees) ||
          !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      map.set(Math.round(item.angleDegrees), { x: item.x, y: item.y });
    }
    return map;
  }

  function solve(snapshot, options = {}) {
    if (!snapshot?.actor || !snapshot.terrain || !Array.isArray(snapshot.enemyTracks)) {
      throw new TypeError("A battlefield snapshot with targets is required");
    }
    const origins = makeMuzzleMap(options.muzzleOrigins);
    if (!origins.size) throw new TypeError("Angle-specific muzzle origins are required");

    const gravity = Number.isFinite(options.gravity) ? options.gravity : 10;
    const timeStep = Number.isFinite(options.timeStep) ? options.timeStep : 1 / 100;
    const maxTime = Number.isFinite(options.maxTime) ? options.maxTime : 6;
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    const terrain = snapshot.terrain;
    const friendlies = snapshot.allies || [];
    const recentImpacts = (options.recentImpacts || []).filter(point =>
      point && Number.isFinite(point.x) && Number.isFinite(point.y)
    );
    const recentImpactRadius = Number.isFinite(options.recentImpactRadius)
      ? Math.max(0, options.recentImpactRadius) : 1.5;
    const angleStep = Number.isFinite(options.angleStep) ? clamp(options.angleStep, 1, 8) : 3;
    const powerStep = Number.isFinite(options.powerStep) ? clamp(options.powerStep, 1, 8) : 3;
    const results = [];

    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown || !Number.isFinite(enemy.lastKnown.x) ||
          !Number.isFinite(enemy.lastKnown.y)) continue;
      const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y };
      const candidates = [];
      const seen = new Set();

      const evaluate = (angle, power) => {
        angle = ((Math.round(angle) % 360) + 360) % 360;
        power = Math.round(power);
        if (power < 10 || power > 100) return;
        const key = angle + ":" + power;
        if (seen.has(key)) return;
        seen.add(key);

        // A projectile must initially travel toward the target. For nearly
        // vertical separation, both horizontal directions remain eligible.
        const dx = target.x - snapshot.actor.x;
        if (Math.abs(dx) > 0.35) {
          const horizontalVelocity = Math.cos(angle * Math.PI / 180);
          if (Math.sign(horizontalVelocity) !== Math.sign(dx) ||
              Math.abs(horizontalVelocity) < 0.12) return;
        }

        const muzzle = origins.get(angle);
        if (!muzzle) return;
        const launch = AiTrajectory.findClearLaunchOrigin(
          muzzle, angle, terrain, PROJECTILE_RADIUS + 0.025, 1.89
        );
        if (!launch) return;

        const path = AiTrajectory.simulate({
          origin: launch,
          angle,
          power,
          terrain,
          worldWidth,
          gravity,
          timeStep,
          maxTime,
          projectileRadius: PROJECTILE_RADIUS
        });
        const hit = firstBoxHit(path.points, target, PROJECTILE_RADIUS);
        const actualBlastPoint = hit || path.impact;
        if (friendlyBlocksShot(path.points, friendlies, actualBlastPoint, 2.6, hit)) return;
        const nearestRecentImpact = recentImpacts.length
          ? Math.min(...recentImpacts.map(point =>
              Math.hypot(path.impact.x - point.x, path.impact.y - point.y)
            ))
          : Infinity;
        const repeatImpact = path.impact.type === "terrain" &&
          nearestRecentImpact <= recentImpactRadius;

        // Measure miss distance from the target's actual hitbox, not its
        // center. AiTrajectory.closestApproach works on each line segment,
        // avoiding timestep-only sampling and projectile tunneling.
        const closest = AiTrajectory.closestApproach(path.points, target);
        const missX = Math.max(0, Math.abs(closest.x - target.x) -
          TARGET_HALF_WIDTH - PROJECTILE_RADIUS);
        const missY = closest.y < target.y + TARGET_BOTTOM - PROJECTILE_RADIUS
          ? target.y + TARGET_BOTTOM - PROJECTILE_RADIUS - closest.y
          : closest.y > target.y + TARGET_TOP + PROJECTILE_RADIUS
            ? closest.y - (target.y + TARGET_TOP + PROJECTILE_RADIUS) : 0;
        const missDistance = Math.hypot(missX, missY);
        const isHit = Boolean(hit && hit.time <= path.duration + 1e-8);
        const nearMissLimit = Number.isFinite(options.maxNearMissDistance)
          ? Math.max(0, options.maxNearMissDistance) : 2.25;
        const terminatedAtTerrainBeforePassing = path.impact.type === "terrain" &&
          closest.time >= path.impact.time - Math.max(0.12, timeStep * 3);
        const terrainBlocksTarget = terrainBlocksTargetForShot(
          snapshot.actor, target, path.impact
        );
        if (!isHit && (missDistance > nearMissLimit ||
            closest.time > path.impact.time + 1e-8 ||
            terminatedAtTerrainBeforePassing ||
            terrainBlocksTarget)) return;

        candidates.push({
          type: "attack",
          attackType: "normal",
          targetId: enemy.id,
          targetDistance: Math.hypot(target.x - snapshot.actor.x, target.y - snapshot.actor.y),
          angleDegrees: angle,
          power,
          directFire: isDirectFire(angle, power),
          hit: isHit,
          repeatImpact,
          nearestRecentImpact,
          closestApproach: isHit ? 0 : missDistance,
          estimatedPass: isHit ? hit : closest,
          estimatedImpact: { ...path.impact },
          impactType: path.impact.type
        });
      };

      // Sweep legal angle/power space for direct hits and physically reachable
      // near misses. Near misses are measured against the target hitbox.
      for (let angle = 0; angle < 360; angle += angleStep) {
        for (let power = 10; power <= 100; power += powerStep) {
          evaluate(angle, power);
        }
      }

      // Refine the boundaries of every coarse hit island. The resulting
      // candidates describe multiple valid angle/power combinations.
      const coarseHits = candidates.slice();
      const refinementSeeds = coarseHits.length <= 20
        ? coarseHits
        : Array.from({ length: 20 }, (_, index) =>
            coarseHits[Math.floor(index * (coarseHits.length - 1) / 19)]);
      for (const candidate of refinementSeeds) {
        for (let angleOffset = -2; angleOffset <= 2; angleOffset++) {
          for (let powerOffset = -3; powerOffset <= 3; powerOffset++) {
            if (angleOffset === 0 && powerOffset === 0) continue;
            evaluate(candidate.angleDegrees + angleOffset,
              candidate.power + powerOffset);
          }
        }
      }

      if (!candidates.length) continue;

      // Score each solution by its local neighborhood. Interior points are
      // more tolerant of small aim/execution error than fragile edge hits.
      const hitKeys = new Set(candidates.map(item => item.angleDegrees + ":" + item.power));
      for (const candidate of candidates) {
        let neighbors = 0;
        for (const da of [-2, -1, 0, 1, 2]) {
          for (const dp of [-4, 0, 4]) {
            if (da === 0 && dp === 0) continue;
            const angle = (candidate.angleDegrees + da + 360) % 360;
            if (hitKeys.has(angle + ":" + (candidate.power + dp))) neighbors++;
          }
        }
        candidate.robustness = neighbors;
      }

      candidates.sort((a, b) =>
        Number(b.hit) - Number(a.hit) ||
        b.robustness - a.robustness ||
        a.power - b.power ||
        a.angleDegrees - b.angleDegrees
      );
      results.push(...candidates);
    }

    results.sort((a, b) =>
      Number(b.hit) - Number(a.hit) ||
      b.robustness - a.robustness ||
      String(a.targetId).localeCompare(String(b.targetId)) ||
      a.power - b.power ||
      a.angleDegrees - b.angleDegrees
    );
    return Object.freeze(results.map(item => Object.freeze(item)));
  }

  function selectSolution(solutions, options = {}) {
    if (!Array.isArray(solutions) || !solutions.length) return null;
    const difficulty = String(options.difficulty || "medium").toLowerCase();
    const fallbackErrorBand = Number.isFinite(options.errorBand)
      ? Math.max(0, options.errorBand) : 0;
    const errorBandFor = item => {
      const targetBand = options.errorBands &&
        Number(options.errorBands[item.targetId]);
      return Number.isFinite(targetBand)
        ? Math.max(0, targetBand) : fallbackErrorBand;
    };
    const desiredMissFor = item => {
      const band = errorBandFor(item);
      return band <= 0.16 ? 0 : band * 0.72;
    };
    const toleranceFor = item => Math.max(0.12, errorBandFor(item) * 0.38);
    let pool = solutions.filter(item =>
      item && Number.isFinite(item.closestApproach) &&
      (item.hit === true || item.closestApproach <= 2.25)
    );
    if (!pool.length) return null;

    // Each shooter-target pairing has its own world-space error band.
    // Never let one opponent's learning progress alter another pairing.
    const hitPool = pool.filter(item => item.hit === true);
    const nearPool = pool.filter(item =>
      Math.abs(item.closestApproach - desiredMissFor(item)) <= toleranceFor(item)
    );
    // Never discard a verified hit merely to satisfy the intentional-miss
    // band. Controlled near misses are a fallback when no hit is available.
    if (hitPool.length) pool = hitPool;
    else if (nearPool.length) pool = nearPool;

    // Avoid repeating an unproductive terrain impact when another viable
    // trajectory reaches the target area and lands somewhere different.
    const freshImpactPool = pool.filter(item => item.repeatImpact !== true);
    if (freshImpactPool.length) pool = freshImpactPool;

    // A clear billiards-style shot takes precedence over a lob. The solver
    // only marks a shot directFire when it is nearly horizontal and exactly
    // full power; terrain and teammate safety have already been checked.
    const directPool = pool.filter(item =>
      item.directFire === true && item.hit === true &&
      (item.robustness || 0) >= 7
    );
    if (directPool.length) pool = directPool;

    // In close quarters, prioritize the nearest opponent instead of choosing
    // a distant target simply because it has a larger ballistic solution set.
    const nearestTargetDistance = Math.min(...pool.map(item =>
      Number.isFinite(item.targetDistance) ? item.targetDistance : Infinity
    ));
    if (nearestTargetDistance <= 5) {
      pool = pool.filter(item =>
        !Number.isFinite(item.targetDistance) ||
        item.targetDistance <= nearestTargetDistance + 0.75
      );
    }

    const bestRobustness = Math.max(...pool.map(item => item.robustness || 0));
    const margin = difficulty === "hard" ? 1 : difficulty === "easy" ? 3 : 2;
    pool = pool.filter(item =>
      (item.robustness || 0) >= Math.max(0, bestRobustness - margin)
    );

    const seed = String(options.seed ?? 0);
    let hash = 2166136261;
    for (const character of seed) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    const solutionOrder = (a, b) =>
      Number(b.hit === true) - Number(a.hit === true) ||
      (b.robustness || 0) - (a.robustness || 0) ||
      Math.abs(a.closestApproach - desiredMissFor(a)) -
        Math.abs(b.closestApproach - desiredMissFor(b)) ||
      Number(b.directFire === true) - Number(a.directFire === true) ||
      (Number.isFinite(a.targetDistance) ? a.targetDistance : Infinity) -
        (Number.isFinite(b.targetDistance) ? b.targetDistance : Infinity) ||
      b.power - a.power;

    // Keep the best viable shot for each opponent before choosing a target.
    // A global top-12 shortlist can otherwise be filled by one target's many
    // similar trajectories and repeatedly ignore equally viable opponents.
    const bestByTarget = new Map();
    for (const candidate of pool) {
      const key = String(candidate.targetId);
      const previous = bestByTarget.get(key);
      if (!previous || solutionOrder(candidate, previous) < 0) {
        bestByTarget.set(key, candidate);
      }
    }
    const targetOptions = [...bestByTarget.values()].sort(solutionOrder);
    const bestTarget = targetOptions[0];
    const eligibleTargets = targetOptions.filter(candidate =>
      candidate.hit === bestTarget.hit &&
      (candidate.robustness || 0) >= Math.max(0,
        (bestTarget.robustness || 0) - margin)
    );
    // Seeded variation distributes attention among opponents with comparable
    // shots without sacrificing a clearly better hit or trajectory.
    const selectedTarget = eligibleTargets[(hash >>> 0) % eligibleTargets.length];
    const targetPool = pool.filter(item =>
      String(item.targetId) === String(selectedTarget.targetId)
    );
    targetPool.sort((a, b) =>
      Number(b.hit === true) - Number(a.hit === true) ||
      Math.abs(a.closestApproach - desiredMissFor(a)) -
        Math.abs(b.closestApproach - desiredMissFor(b)) ||
      Number(b.directFire === true) - Number(a.directFire === true) ||
      (Number.isFinite(a.targetDistance) ? a.targetDistance : Infinity) -
        (Number.isFinite(b.targetDistance) ? b.targetDistance : Infinity) ||
      b.power - a.power ||
      (b.robustness || 0) - (a.robustness || 0)
    );
    return targetPool[0];
  }

  return {
    solve,
    selectSolution,
    terrainBlocksTargetForShot,
    TARGET_HALF_WIDTH,
    PROJECTILE_RADIUS
  };
});
