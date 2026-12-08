(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiSnapshot = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const freeze = value => {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    for (const child of Object.values(value)) freeze(child);
    return Object.freeze(value);
  };

  const finite = (value, label) => {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be a finite number");
    return value;
  };

  const optionalFinite = value => Number.isFinite(value) ? value : null;
  const optionalBoolean = value => typeof value === "boolean" ? value : null;
  const optionalString = value => typeof value === "string" ? value : null;
  const optionalScalar = value =>
    typeof value === "string" || typeof value === "number" ? value : null;

  function snapshotTerrain(terrain) {
    if (!terrain || typeof terrain !== "object") {
      throw new TypeError("terrain snapshot source is required");
    }
    const copyArray = (value, label) => {
      if (value == null) return [];
      if (!Array.isArray(value) && !ArrayBuffer.isView(value)) {
        throw new TypeError(label + " must be an array or typed array");
      }
      return Array.from(value);
    };

    const width = finite(terrain.width, "terrain.width");
    const height = finite(terrain.height, "terrain.height");
    const cellSize = finite(terrain.cellSize, "terrain.cellSize");
    const originY = finite(terrain.originY, "terrain.originY");
    const columns = finite(terrain.columns, "terrain.columns");
    const rows = finite(terrain.rows, "terrain.rows");
    const mask = copyArray(terrain.mask, "terrain.mask");
    const materialMask = copyArray(terrain.materialMask, "terrain.materialMask");
    const surfaceHeights = copyArray(terrain.surfaceHeights, "terrain.surfaceHeights");
    if (mask.length !== columns * rows || materialMask.length !== columns * rows) {
      throw new TypeError("terrain occupancy and material masks must match columns * rows");
    }

    return freeze({
      width,
      height, cellSize, originY, columns, rows,
      mask, materialMask, surfaceHeights
    });
  }

  function copyCombatant(source, label) {
    if (!source || typeof source !== "object") {
      throw new TypeError(label + " is required");
    }
    return {
      id: source.id == null ? null : String(source.id),
      team: optionalScalar(source.team),
      x: finite(source.x, label + ".x"),
      y: finite(source.y, label + ".y"),
      health: optionalFinite(source.health),
      maxHealth: optionalFinite(source.maxHealth),
      active: optionalBoolean(source.active),
      eliminated: optionalBoolean(source.eliminated),
      facing: optionalFinite(source.facing)
    };
  }

  function copyHazards(source) {
    if (!source || typeof source !== "object") {
      throw new TypeError("hazard snapshot is required");
    }
    const copyRecords = (records, type) => {
      if (!Array.isArray(records)) throw new TypeError("hazards." + type + " must be an array");
      return records.map((record, index) => ({
        id: record.id == null ? null : String(record.id),
        x: finite(record.x, "hazards." + type + "[" + index + "].x"),
        y: finite(record.y, "hazards." + type + "[" + index + "].y"),
        radius: finite(record.radius, "hazards." + type + "[" + index + "].radius"),
        ...(type === "mines" ? { armed: Boolean(record.armed) } : {})
      }));
    };
    const constants = source.constants || {};
    return {
      barrels: copyRecords(source.barrels || [], "barrels"),
      mines: copyRecords(source.mines || [], "mines"),
      fires: copyRecords(source.fires || [], "fires"),
      constants: {
        mineTriggerRadius: optionalFinite(constants.mineTriggerRadius),
        fireRadius: optionalFinite(constants.fireRadius)
      }
    };
  }

  function copyEnemyTrack(track, index) {
    if (!track || typeof track !== "object") {
      throw new TypeError("enemyTracks[" + index + "] must be an object");
    }
    const lastKnown = track.lastKnown || {};
    const movement = track.movement || {};
    return {
      id: track.id == null ? null : String(track.id),
      team: optionalScalar(track.team),
      lastKnown: {
        x: finite(lastKnown.x, "enemyTracks[" + index + "].lastKnown.x"),
        y: finite(lastKnown.y, "enemyTracks[" + index + "].lastKnown.y")
      },
      lastObservedTurn: Number.isInteger(track.lastObservedTurn) ? track.lastObservedTurn : null,
      confidence: optionalFinite(track.confidence),
      uncertaintyRadius: optionalFinite(track.uncertaintyRadius),
      movement: {
        x: optionalFinite(movement.x),
        y: optionalFinite(movement.y)
      },
      currentlyObservable: optionalBoolean(track.currentlyObservable)
    };
  }

  function copySettings(settings = {}) {
    return {
      difficulty: optionalString(settings.difficulty),
      hazardsEnabled: optionalBoolean(settings.hazardsEnabled),
      windX: optionalFinite(settings.windX),
      windY: optionalFinite(settings.windY),
      worldWidth: optionalFinite(settings.worldWidth),
      worldHeight: optionalFinite(settings.worldHeight)
    };
  }

  function create(input) {
    if (!input || typeof input !== "object") throw new TypeError("AI snapshot input is required");
    if (!Array.isArray(input.allies)) throw new TypeError("allies must be an array");
    if (!Array.isArray(input.enemyTracks)) throw new TypeError("enemyTracks must be an array");

    return freeze({
      turnNumber: Number.isInteger(input.turnNumber) ? input.turnNumber : 0,
      actor: copyCombatant(input.actor, "actor"),
      allies: input.allies.map((ally, index) => copyCombatant(ally, "allies[" + index + "]")),
      terrain: snapshotTerrain(input.terrain),
      hazards: copyHazards(input.hazards),
      enemyTracks: input.enemyTracks.map(copyEnemyTrack),
      settings: copySettings(input.settings)
    });
  }

  return { create, snapshotTerrain };
});
