"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiMovement = require("../src/sim/ai-movement.js");

function makeSnapshot({ actorX = 5, actorY = 0.025, wall = false, gap = false, hazards = null, enemies = [] } = {}) {
  const width = 20, height = 10, cellSize = 0.25, originY = -2.5;
  const columns = Math.ceil(width / cellSize), rows = Math.ceil(height / cellSize);
  const mask = new Array(columns * rows).fill(0);
  const surfaceRow = Math.floor((0 - originY) / cellSize);
  for (let row = surfaceRow; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * cellSize;
      if (gap && x > 6 && x < 7.5) continue;
      mask[row * columns + column] = 1;
    }
  }
  if (wall) {
    for (let row = surfaceRow - 5; row < surfaceRow; row++) {
      for (let column = 28; column < 32; column++) mask[row * columns + column] = 1;
    }
  }
  return AiSnapshot.create({
    turnNumber: 3,
    actor: { id: "red-1", team: 1, x: actorX, y: actorY, health: 100, maxHealth: 100 },
    allies: [],
    terrain: {
      width, height, cellSize, originY, columns, rows,
      mask, materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: new Array(100).fill(0)
    },
    hazards: hazards || { barrels: [], mines: [], fires: [], constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 } },
    enemyTracks: enemies,
    settings: { difficulty: "medium", worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

test("movement candidates follow supported terrain and use the actor's actual surface height", () => {
  const snapshot = makeSnapshot();
  const path = AiMovement.pathFor(snapshot, 6.25);
  assert.equal(path.valid, true);
  assert.ok(path.points.every(point => Math.abs(point.y - 0.025) < 1e-9));
});

test("movement rejects a route that crosses unsupported terrain", () => {
  const snapshot = makeSnapshot({ gap: true });
  const path = AiMovement.pathFor(snapshot, 8);
  assert.equal(path.valid, false);
  assert.equal(path.reason, "unsupported-path");
});

test("movement rejects paths with a step or slope beyond active-character limits", () => {
  const snapshot = makeSnapshot({ wall: true });
  const path = AiMovement.pathFor(snapshot, 8);
  assert.equal(path.valid, false);
  assert.equal(path.reason, "step-or-slope-too-steep");
});

test("movement will not cross an armed mine's trigger radius", () => {
  const snapshot = makeSnapshot({
    hazards: {
      barrels: [],
      mines: [{ id: "mine-1", x: 6, y: 0.1, radius: 0.19, armed: true }],
      fires: [],
      constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
    }
  });
  const path = AiMovement.pathFor(snapshot, 8);
  assert.equal(path.valid, false);
  assert.equal(path.reason, "mine-danger");
});

test("movement will not end in fire", () => {
  const snapshot = makeSnapshot({
    hazards: {
      barrels: [],
      mines: [],
      fires: [{ id: "fire-1", x: 7, y: 0, radius: 0.72 }],
      constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
    }
  });
  const path = AiMovement.pathFor(snapshot, 7);
  assert.equal(path.valid, false);
  assert.equal(path.reason, "fire-danger");
});

test("a character already inside a hazard can move monotonically away from it", () => {
  const snapshot = makeSnapshot({
    actorX: 5.2,
    hazards: {
      barrels: [],
      mines: [{ id: "mine-1", x: 5, y: 0.1, radius: 0.19, armed: true }],
      fires: [],
      constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
    }
  });
  const path = AiMovement.pathFor(snapshot, 7);
  assert.equal(path.valid, true);
});

test("allies block destinations and paths that would overlap their bodies", () => {
  const snapshot = makeSnapshot();
  const withAlly = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: [{ id: "red-2", team: 1, x: 6, y: 0.025, health: 100, maxHealth: 100 }],
    terrain: snapshot.terrain,
    hazards: snapshot.hazards,
    enemyTracks: [],
    settings: snapshot.settings
  });
  const path = AiMovement.pathFor(withAlly, 7);
  assert.equal(path.valid, false);
  assert.equal(path.reason, "ally-obstruction");
});

test("no meaningful positional improvement means no movement action", () => {
  const snapshot = makeSnapshot();
  const result = AiMovement.evaluateMovement(snapshot);
  assert.equal(result.action, null);
});

test("a move that escapes a nearby hazard is preferred over staying put", () => {
  const snapshot = makeSnapshot({
    actorX: 5.2,
    hazards: {
      barrels: [],
      mines: [],
      fires: [{ id: "fire-1", x: 5.2, y: 0, radius: 0.72 }],
      constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
    }
  });
  const result = AiMovement.evaluateMovement(snapshot);
  assert.ok(result.action);
  assert.ok(result.action.hazardRelief > 0);
  assert.ok(result.action.destination.x > snapshot.actor.x);
});

test("movement improves weapon engagement range when an enemy is too far away", () => {
  const snapshot = makeSnapshot({
    actorX: 5,
    enemies: [{ id: "blue-1", lastKnown: { x: 17, y: 0.025 }, confidence: 1 }]
  });
  const result = AiMovement.evaluateMovement(snapshot, { preferredRange: 6 });
  assert.ok(result.action);
  assert.ok(result.action.direction > 0);
  assert.ok(result.action.rangeGain > 0);
  assert.match(result.action.reason, /effective weapon range/);
});

test("movement creates space when a close-range specialist is inside preferred range", () => {
  const snapshot = makeSnapshot({
    actorX: 5,
    enemies: [{ id: "blue-1", lastKnown: { x: 7, y: 0.025 }, confidence: 1 }]
  });
  const result = AiMovement.evaluateMovement(snapshot, { preferredRange: 6 });
  assert.ok(result.action);
  assert.ok(result.action.direction < 0);
  assert.ok(result.action.rangeGain > 0);
});

test("movement planning is read-only and rejects malformed distance options", () => {
  const snapshot = makeSnapshot();
  const before = JSON.stringify(snapshot);
  AiMovement.evaluateMovement(snapshot);
  assert.equal(JSON.stringify(snapshot), before);
  assert.throws(() => AiMovement.evaluateMovement(snapshot, { distances: [1, NaN] }), /positive finite/);
});
