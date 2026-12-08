"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiSpecialPlanner = require("../src/sim/ai-special-planner.js");

function makeSnapshot({ health = 100, maxHealth = 100, actorX = 14, enemies = [], allies = [], difficulty = "medium" } = {}) {
  const width = 20, height = 10, cellSize = 0.25, originY = -2.5;
  const columns = width / cellSize, rows = height / cellSize;
  const mask = new Array(columns * rows).fill(0);
  const surfaceRow = Math.floor((0 - originY) / cellSize);
  for (let row = surfaceRow; row < rows; row++) {
    for (let column = 0; column < columns; column++) mask[row * columns + column] = 1;
  }
  return AiSnapshot.create({
    turnNumber: 4,
    actor: { id: "red-1", team: 1, x: actorX, y: 0.025, health, maxHealth },
    allies,
    terrain: {
      width, height, cellSize, originY, columns, rows, mask,
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: new Array(80).fill(0)
    },
    hazards: { barrels: [], mines: [], fires: [], constants: { mineTriggerRadius: 1.05 } },
    enemyTracks: enemies,
    settings: { difficulty, worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

test("Fortify is proposed only when it can restore meaningful missing health", () => {
  const snapshot = makeSnapshot({ health: 72, maxHealth: 100 });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "rook", specialCooldown: 0, difficulty: "easy"
  });
  assert.equal(candidate.specialBehavior, "fortify");
  assert.equal(candidate.expectedHealing, 25);
  assert.ok(candidate.score > 0);
});

test("Fortify does not waste a special charge at full or nearly full health", () => {
  const full = makeSnapshot({ health: 100, maxHealth: 100 });
  const nearlyFull = makeSnapshot({ health: 97, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(full, {
    characterId: "rook", specialCooldown: 0
  }), []);
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(nearlyFull, {
    characterId: "rook", specialCooldown: 0
  }), []);
});

test("special planner respects the character's cooldown", () => {
  const snapshot = makeSnapshot({ health: 60, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "rook", specialCooldown: 1
  }), []);
});

test("Shockwave is considered on Hard when its radial impulse points toward a nearby lethal edge", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "hard"
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  });
  assert.equal(candidate.specialBehavior, "shockwave");
  assert.ok(candidate.knockoffScore > 0);
  assert.equal(candidate.affectedEnemies, 1);
});

test("Shockwave is not proposed when the estimated impulse points away from danger", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 10, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "hard"
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Easy overlooks Shockwave knock-off opportunities while Hard evaluates them", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "easy"
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "easy"
  }), []);
  assert.equal(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0].specialBehavior, "shockwave");
});

test("Shockwave score accounts for a teammate near the same lethal edge", () => {
  const enemies = [{
    id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
    confidence: 0.9, uncertaintyRadius: 0.2
  }];
  const clear = makeSnapshot({ enemies, difficulty: "hard" });
  const risky = makeSnapshot({
    enemies, difficulty: "hard",
    allies: [{ id: "red-2", team: 1, x: 18.5, y: 0.025, health: 100, maxHealth: 100 }]
  });
  const clearCandidate = AiSpecialPlanner.evaluateSpecials(clear, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0];
  const riskyCandidate = AiSpecialPlanner.evaluateSpecials(risky, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(riskyCandidate.score < clearCandidate.score);
  assert.ok(riskyCandidate.expectedFriendlyKnockoffPenalty > 0);
});

test("unknown characters do not receive an invented special ability", () => {
  const snapshot = makeSnapshot({ health: 50, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "unknown", specialCooldown: 0
  }), []);
});
