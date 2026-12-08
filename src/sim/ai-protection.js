"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiProtection = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_TARGET_HEIGHT = 0.72;
  const EDGE_DANGER_RANGE = 6;
  const HAZARD_BUFFER = 0.85;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function terrainCell(terrain, x, y) {
    if (x < 0 || x >= terrain.width || y < terrain.originY ||
        y >= terrain.originY + terrain.height) return false;
    const column = Math.floor(x / terrain.cellSize);
    const row = Math.floor((y - terrain.originY) / terrain.cellSize);
    return terrain.mask[row * terrain.columns + column] === 1;
  }

  function lineOfSightCover(terrain, from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const spacing = Math.max(0.025, terrain.cellSize * 0.4);
    const steps = Math.max(1, Math.ceil(length / spacing));
    let blockedSamples = 0;
    let longestRun = 0;
    let run = 0;
    for (let index = 1; index < steps; index++) {
      const fraction = index / steps;
      const blocked = terrainCell(
        terrain,
        from.x + dx * fraction,
        from.y + dy * fraction
      );
      if (blocked) {
        blockedSamples++;
        run++;
        longestRun = Math.max(longestRun, run);
      } else {
        run = 0;
      }
    }
    const thickness = longestRun * length / steps;
    const cover = Math.min(0.9, thickness / 1.5 * 0.9);
    return Object.freeze({ blockedSamples, thickness, cover });
  }

  function hazardRisk(position, hazards) {
    let total = 0;
    const details = [];
    const add = (records, type, radiusFor, weight) => {
      for (const hazard of records || []) {
        if (type === "mine" && hazard.armed === false) continue;
        const radius = radiusFor(hazard);
        const distance = Math.hypot(position.x - hazard.x, position.y - hazard.y);
        const dangerRadius = radius + HAZARD_BUFFER;
        const risk = Math.max(0, Math.min(1, 1 - distance / dangerRadius)) * weight;
        if (risk > 0) {
          total += risk;
          details.push(Object.freeze({ type, id: hazard.id, distance, risk }));
        }
      }
    };
    add(hazards.fires, "fire", hazard => hazard.radius, 1.5);
    add(hazards.mines, "mine", hazard =>
      Number.isFinite(hazards.constants?.mineTriggerRadius)
        ? hazards.constants.mineTriggerRadius : hazard.radius, 1.8);
    add(hazards.barrels, "barrel", hazard => hazard.radius + 1.2, 1.1);
    return Object.freeze({ total, details: Object.freeze(details) });
  }

  function evaluatePosition(snapshot, position, options = {}) {
    if (!snapshot || !snapshot.terrain || !snapshot.actor ||
        !Array.isArray(snapshot.enemyTracks) || !snapshot.hazards) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    if (!position) throw new TypeError("position is required");
    finite(position.x, "position.x");
    finite(position.y, "position.y");
    const targetHeight = Number.isFinite(options.targetHeight)
      ? options.targetHeight : DEFAULT_TARGET_HEIGHT;
    const edgeRange = Number.isFinite(options.edgeRange)
      ? options.edgeRange : EDGE_DANGER_RANGE;
    finite(targetHeight, "targetHeight");
    finite(edgeRange, "edgeRange");
    if (!(edgeRange > 0)) throw new RangeError("edgeRange must be positive");

    const terrain = snapshot.terrain;
    const target = { x: position.x, y: position.y + targetHeight };
    let incomingExposure = 0;
    let coverValue = 0;
    const threats = [];

    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown) continue;
      const dx = target.x - enemy.lastKnown.x;
      const dy = target.y - (enemy.lastKnown.y + targetHeight);
      const distance = Math.hypot(dx, dy);
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 1;
      const cover = lineOfSightCover(terrain, {
        x: enemy.lastKnown.x,
        y: enemy.lastKnown.y + targetHeight
      }, target);
      const exposure = 1 - cover.cover;
      const threat = confidence * exposure / (1 + distance / 12);
      incomingExposure += threat;
      coverValue += confidence * cover.cover / (1 + distance / 12);
      threats.push(Object.freeze({
        enemyId: enemy.id, distance, confidence,
        exposure, cover: cover.cover, blockedSamples: cover.blockedSamples,
        threat
      }));
    }

    const edgeDistance = Math.min(position.x, terrain.width - position.x);
    const edgeRisk = Math.max(0, Math.min(1, (edgeRange - edgeDistance) / edgeRange));
    const hazard = hazardRisk(position, snapshot.hazards);
    const score = coverValue * 1.5 - incomingExposure -
      hazard.total - edgeRisk * 0.9;

    return Object.freeze({
      position: Object.freeze({ x: position.x, y: position.y }),
      score,
      coverValue,
      incomingExposure,
      edgeDistance,
      edgeRisk,
      hazardRisk: hazard.total,
      hazards: hazard.details,
      threats: Object.freeze(threats)
    });
  }

  return {
    DEFAULT_TARGET_HEIGHT, EDGE_DANGER_RANGE, HAZARD_BUFFER,
    lineOfSightCover, hazardRisk, evaluatePosition
  };
});
