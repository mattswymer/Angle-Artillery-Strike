(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports ? require("./ai-snapshot.js") : root.AiSnapshot
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiAdapter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiSnapshot) {
  "use strict";

  function captureCombatant(character) {
    if (!character || !character.body || typeof character.body.getPosition !== "function") {
      throw new TypeError("A living combatant with a physics body is required");
    }
    const position = character.body.getPosition();
    return {
      id: String(character.team) + "-" + String(character.number),
      team: character.team,
      x: position.x,
      y: position.y,
      health: Number.isFinite(character.health) ? character.health : null,
      maxHealth: Number.isFinite(character.maxHealth) ? character.maxHealth : null,
      active: character.mode === "active",
      eliminated: character.mode === "eliminated" || character.eliminated === true
    };
  }

  function captureTerrain(terrain) {
    if (!terrain || !terrain.mask || !terrain.materialMask) {
      throw new TypeError("A live terrain system is required");
    }
    return AiSnapshot.snapshotTerrain(terrain);
  }

  function createSnapshot({
    actor,
    allies,
    terrain,
    hazards,
    enemyTracks,
    settings,
    turnNumber
  } = {}) {
    if (!Array.isArray(allies)) throw new TypeError("allies must be an array");
    if (!hazards || typeof hazards.snapshot !== "function") {
      throw new TypeError("A hazard manager with snapshot() is required");
    }

    return AiSnapshot.create({
      actor: captureCombatant(actor),
      allies: allies.map(captureCombatant),
      terrain: captureTerrain(terrain),
      hazards: hazards.snapshot(),
      enemyTracks,
      settings,
      turnNumber
    });
  }

  return { createSnapshot, captureCombatant, captureTerrain };
});
