"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const Protection = require("../src/sim/ai-protection.js");

function makeSnapshot({ wall = false, hazards = { barrels: [], mines: [], fires: [], constants: {} } } = {}) {
  const width = 20, height = 10, cellSize = 1, originY = -5;
  const columns = 20, rows = 10;
  const mask = new Array(columns * rows).fill(0);
  if (wall) {
    for (let row = 4; row <= 6; row++) {
      mask[row * columns + 10] = 1;
      mask[row * columns + 11] = 1;
    }
  }
  return AiSnapshot.create({
    turnNumber: 2,
    actor: { id: "red-1", team: 1, x: 15, y: 0, health: 100, maxHealth: 100 },
    allies: [],
    terrain: {
      width, height, cellSize, originY, columns, rows,
      mask, materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: []
    },
    hazards,
    enemyTracks: [{
      id: "blue-1", team: 0,
      lastKnown: { x: 5, y: 0 },
      lastObservedTurn: 1, confidence: 0.9, uncertaintyRadius: 0.2,
      movement: { x: 0, y: 0 }, currentlyObservable: false
    }],
    settings: { difficulty: "medium", worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

test("terrain between an enemy and a position reduces incoming exposure", () => {
  const open = Protection.evaluatePosition(makeSnapshot(), { x: 15, y: 0 });
  const covered = Protection.evaluatePosition(makeSnapshot({ wall: true }), { x: 15, y: 0 });
  assert.ok(covered.coverValue > open.coverValue);
  assert.ok(covered.incomingExposure < open.incomingExposure);
  assert.ok(covered.score > open.score);
});

test("fire and armed mines contribute immediate position danger", () => {
  const snapshot = makeSnapshot({
    hazards: {
      barrels: [],
      mines: [{ id: "mine-1", x: 15, y: 0, radius: 0.5, armed: true }],
      fires: [{ id: "fire-1", x: 15, y: 0, radius: 1 }],
      constants: { mineTriggerRadius: 2, fireRadius: 1 }
    }
  });
  const result = Protection.evaluatePosition(snapshot, { x: 15, y: 0 });
  assert.ok(result.hazardRisk > 0);
  assert.equal(result.hazards.length, 2);
});

test("unarmed mines do not contribute immediate danger", () => {
  const snapshot = makeSnapshot({
    hazards: {
      barrels: [],
      mines: [{ id: "mine-1", x: 15, y: 0, radius: 0.5, armed: false }],
      fires: [],
      constants: { mineTriggerRadius: 2 }
    }
  });
  const result = Protection.evaluatePosition(snapshot, { x: 15, y: 0 });
  assert.equal(result.hazardRisk, 0);
});

test("positions near lethal side boundaries receive an edge-risk penalty", () => {
  const snapshot = makeSnapshot();
  const center = Protection.evaluatePosition(snapshot, { x: 10, y: 0 });
  const edge = Protection.evaluatePosition(snapshot, { x: 0.5, y: 0 });
  assert.ok(edge.edgeRisk > center.edgeRisk);
  assert.ok(edge.score < center.score);
});

test("position evaluator is read-only and validates its inputs", () => {
  const snapshot = makeSnapshot({ wall: true });
  const before = JSON.stringify(snapshot);
  Protection.evaluatePosition(snapshot, { x: 15, y: 0 });
  assert.equal(JSON.stringify(snapshot), before);
  assert.throws(() => Protection.evaluatePosition(snapshot), /position is required/);
  assert.throws(() => Protection.evaluatePosition(snapshot, { x: NaN, y: 0 }), /position.x must be finite/);
});
