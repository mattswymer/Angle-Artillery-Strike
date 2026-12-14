"use strict";

(function (root, factory) {
  const dependency = typeof module === "object" && module.exports
    ? require("./ai-protection.js") : root.AiProtection;
  const api = factory(dependency);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiMovement = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiProtection) {
  "use strict";

  const BODY_RADIUS = 0.2;
  const BODY_SKIN = 0.025;
  const MAX_STEP_HEIGHT = 0.4;
  const MAX_SLOPE_RADIANS = 50 * Math.PI / 180;
  const DEFAULT_DISTANCES = Object.freeze([0.65, 1.25, 1.9, 2.55, 3.2]);
  const MIN_IMPROVEMENT = 0.35;
  const TURN_COST = 1;
  const PATH_SAMPLE_SPACING = 0.2;
  const EDGE_CLEARANCE = 0.55;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function surfaceAt(terrain, x) {
    if (x < 0 || x >= terrain.width) return null;
    const column = Math.floor(x / terrain.cellSize);
    for (let row = 0; row < terrain.rows; row++) {
      const index = row * terrain.columns + column;
      if (terrain.mask[index] === 1 &&
          (row === 0 || terrain.mask[(row - 1) * terrain.columns + column] !== 1)) {
        return terrain.originY + row * terrain.cellSize;
      }
    }
    return null;
  }

  function pathFor(snapshot, destinationX, options = {}) {
    const terrain = snapshot.terrain;
    const actor = snapshot.actor;
    const startX = actor.x;
    const startY = actor.y;
    const distance = Math.abs(destinationX - startX);
    const steps = Math.max(1, Math.ceil(distance / PATH_SAMPLE_SPACING));
    const direction = Math.sign(destinationX - startX);
    const points = [];
    let previousSurface = surfaceAt(terrain, startX);
    if (previousSurface == null) return { valid: false, reason: "no-ground-support", points: [] };

    for (let index = 0; index <= steps; index++) {
      const x = startX + (destinationX - startX) * index / steps;
      const surface = surfaceAt(terrain, x);
      if (surface == null) return { valid: false, reason: "unsupported-path", points };
      if (index > 0) {
        const run = Math.abs(x - points[index - 1].x);
        const rise = Math.abs(surface - previousSurface);
        if (rise > MAX_STEP_HEIGHT + 1e-9 ||
            Math.atan2(rise, Math.max(run, 1e-9)) > MAX_SLOPE_RADIANS) {
          return { valid: false, reason: "step-or-slope-too-steep", points };
        }
      }
      points.push(Object.freeze({ x, y: surface + BODY_SKIN }));
      previousSurface = surface;
    }

    const end = points[points.length - 1];
    if (end.x < EDGE_CLEARANCE || end.x > terrain.width - EDGE_CLEARANCE) {
      return { valid: false, reason: "lethal-edge-clearance", points };
    }

    const allies = snapshot.allies.filter(ally =>
      ally && ally.eliminated !== true && ally.health !== 0
    );
    for (const ally of allies) {
      for (let index = 1; index < points.length; index++) {
        const point = points[index];
        const distanceToAlly = Math.hypot(point.x - ally.x, point.y - ally.y);
        if (distanceToAlly < 0.58) {
          return { valid: false, reason: "ally-obstruction", points };
        }
      }
    }

    if (snapshot.settings?.hazardsEnabled !== false) {
      const hazardSets = [
        ...(snapshot.hazards.mines || []).map(item => ({
          item, type: "mine",
          radius: (snapshot.hazards.constants?.mineTriggerRadius || 1.05) + BODY_RADIUS
        })),
        ...(snapshot.hazards.fires || []).map(item => ({
          item, type: "fire", radius: item.radius + 0.28 + BODY_RADIUS
        })),
        ...(snapshot.hazards.barrels || []).map(item => ({
          item, type: "barrel", radius: item.radius + 0.45 + BODY_RADIUS
        }))
      ];

      for (const hazard of hazardSets) {
        const distances = points.map(point =>
          Math.hypot(point.x - hazard.item.x, point.y - hazard.item.y)
        );
        const startsInside = distances[0] < hazard.radius;
        let entered = false;
        for (let index = 1; index < distances.length; index++) {
          if (distances[index] < hazard.radius) {
            if (!startsInside) entered = true;
            else if (distances[index] + 0.015 < distances[index - 1]) entered = true;
          }
        }
        const endsInside = distances[distances.length - 1] < hazard.radius;
        if (entered || endsInside) {
          return {
            valid: false,
            reason: hazard.type + "-danger",
            hazardId: hazard.item.id,
            points
          };
        }
      }
    }

    return { valid: true, reason: null, points };
  }

  function firingLaneValue(snapshot, position, options = {}) {
    const targetHeight = Number.isFinite(options.targetHeight) ? options.targetHeight : 0.72;
    const terrain = snapshot.terrain;
    let best = 0;
    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown) continue;
      const from = { x: position.x, y: position.y + targetHeight };
      const to = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + targetHeight };
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(length / Math.max(0.04, terrain.cellSize * 0.4)));
      let blocked = false;
      for (let index = 1; index < steps; index++) {
        const fraction = index / steps;
        const x = from.x + dx * fraction;
        const y = from.y + dy * fraction;
        if (x < 0 || x >= terrain.width || y < terrain.originY ||
            y >= terrain.originY + terrain.height) continue;
        const column = Math.floor(x / terrain.cellSize);
        const row = Math.floor((y - terrain.originY) / terrain.cellSize);
        if (terrain.mask[row * terrain.columns + column] === 1) {
          blocked = true;
          break;
        }
      }
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 1;
      const distance = Math.hypot(dx, dy);
      const value = confidence * (blocked ? 0.12 : 1) / (1 + distance / 24);
      best = Math.max(best, value);
    }
    return best;
  }

  function evaluateMovement(snapshot, options = {}) {
    if (!snapshot || !snapshot.actor || !snapshot.terrain ||
        !Array.isArray(snapshot.allies) || !Array.isArray(snapshot.enemyTracks) ||
        !snapshot.hazards) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    const actor = snapshot.actor;
    finite(actor.x, "actor.x");
    finite(actor.y, "actor.y");
    const distances = Array.isArray(options.distances)
      ? options.distances.slice() : DEFAULT_DISTANCES.slice();
    if (!distances.length || distances.some(value => !Number.isFinite(value) || value <= 0)) {
      throw new RangeError("movement distances must be positive finite numbers");
    }
    const minimumImprovement = Number.isFinite(options.minimumImprovement)
      ? options.minimumImprovement : MIN_IMPROVEMENT;
    const turnCost = Number.isFinite(options.turnCost) ? options.turnCost : TURN_COST;
    finite(minimumImprovement, "minimumImprovement");
    finite(turnCost, "turnCost");

    const currentPosition = { x: actor.x, y: actor.y };
    const evaluationSnapshot = snapshot.settings?.hazardsEnabled === false
      ? { ...snapshot, hazards: { barrels: [], mines: [], fires: [], constants: snapshot.hazards.constants } }
      : snapshot;
    const currentProtection = AiProtection.evaluatePosition(evaluationSnapshot, currentPosition);
    const currentLane = firingLaneValue(snapshot, currentPosition, options);
    const preferredRange = Number.isFinite(options.preferredRange)
      ? Math.max(2, options.preferredRange) : 12;
    const nearestEnemy = snapshot.enemyTracks
      .filter(enemy => enemy?.lastKnown &&
        Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y))
      .sort((a, b) =>
        Math.hypot(a.lastKnown.x - actor.x, a.lastKnown.y - actor.y) -
        Math.hypot(b.lastKnown.x - actor.x, b.lastKnown.y - actor.y)
      )[0] || null;
    const currentEnemyDistance = nearestEnemy
      ? Math.hypot(nearestEnemy.lastKnown.x - actor.x, nearestEnemy.lastKnown.y - actor.y)
      : null;
    const currentRangeError = currentEnemyDistance == null
      ? 0 : Math.abs(currentEnemyDistance - preferredRange);
    const candidates = [];

    for (const direction of [-1, 1]) {
      for (const distance of distances) {
        const destinationX = actor.x + direction * distance;
        const path = pathFor(snapshot, destinationX, options);
        if (!path.valid) continue;
        const destination = path.points[path.points.length - 1];
        const protection = AiProtection.evaluatePosition(evaluationSnapshot, destination);
        const lane = firingLaneValue(snapshot, destination, options);
        const protectionGain = protection.score - currentProtection.score;
        const hazardRelief = currentProtection.hazardRisk - protection.hazardRisk;
        const edgeRelief = currentProtection.edgeRisk - protection.edgeRisk;
        const firingLaneGain = lane - currentLane;
        const enemyDistance = nearestEnemy
          ? Math.hypot(nearestEnemy.lastKnown.x - destination.x,
              nearestEnemy.lastKnown.y - destination.y)
          : null;
        const rangeGain = enemyDistance == null
          ? 0 : currentRangeError - Math.abs(enemyDistance - preferredRange);
        const travelPenalty = distance * 0.06;
        const rawBenefit =
          protectionGain * 2.2 +
          hazardRelief * 2.8 +
          edgeRelief * 1.5 +
          firingLaneGain * 1.4 +
          rangeGain * 2.6;
        const score = rawBenefit - turnCost - travelPenalty;
        candidates.push(Object.freeze({
          type: "move",
          direction,
          distance,
          destination,
          score,
          rawBenefit,
          protectionGain,
          hazardRelief,
          edgeRelief,
          firingLaneGain,
          rangeGain,
          preferredRange,
          enemyDistance,
          currentProtection,
          destinationProtection: protection,
          path: Object.freeze(path.points.slice()),
          reason: hazardRelief > 0.35
            ? "Escape a nearby hazard"
            : protectionGain > 0.2
              ? "Move to a better-protected position"
              : edgeRelief > 0.2
                ? "Move away from a lethal boundary"
                : firingLaneGain > 0.2
                  ? "Create a clearer firing lane"
                  : rangeGain > 0.2
                    ? "Move toward effective weapon range"
                    : rangeGain < -0.2
                      ? "Create room for a longer-range attack"
                      : "Improve the next firing position"
        }));
      }
    }

    candidates.sort((a, b) =>
      b.score - a.score ||
      a.distance - b.distance ||
      a.direction - b.direction
    );
    const best = candidates[0] || null;
    const selected = best && best.rawBenefit >= turnCost + minimumImprovement
      ? best : null;
    return Object.freeze({
      currentProtection,
      currentFiringLane: currentLane,
      candidates: Object.freeze(candidates),
      bestCandidate: best,
      action: selected
    });
  }

  return {
    BODY_RADIUS, BODY_SKIN, MAX_STEP_HEIGHT, MAX_SLOPE_RADIANS,
    DEFAULT_DISTANCES, MIN_IMPROVEMENT, TURN_COST,
    surfaceAt, pathFor, firingLaneValue, evaluateMovement
  };
});
