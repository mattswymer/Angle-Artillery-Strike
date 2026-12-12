"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiTargetSolver = require("../src/sim/ai-target-solver.js");

function scenario(actorX, targetX) {
  const width = 84, height = 15, cellSize = 1;
  const columns = width, rows = height;
  const snapshot = AiSnapshot.create({
    turnNumber: 1,
    actor: { id: "red-1", team: 1, x: actorX, y: 3, health: 100, active: true },
    allies: [],
    terrain: {
      width, height, cellSize, originY: -7.5, columns, rows,
      mask: new Array(columns * rows).fill(0),
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: [2, 2]
    },
    hazards: { barrels: [], mines: [], fires: [], constants: {} },
    enemyTracks: [{
      id: "blue-1", team: 0, lastKnown: { x: targetX, y: 2.1 },
      lastObservedTurn: 1, confidence: 1, uncertaintyRadius: 0,
      movement: { x: 0, y: 0 }, currentlyObservable: true
    }],
    settings: { worldWidth: width, difficulty: "medium" }
  });
  const muzzleOrigins = Array.from({ length: 360 }, (_, angleDegrees) => ({
    angleDegrees, x: actorX, y: 3.5
  }));
  return { snapshot, muzzleOrigins };
}

test("direct target solver finds a repeatable hit solution on either side", () => {
  for (const [actorX, targetX] of [[5, 25], [75, 25], [25, 5], [25, 75]]) {
    const { snapshot, muzzleOrigins } = scenario(actorX, targetX);
    const first = AiTargetSolver.solve(snapshot, {
      muzzleOrigins, gravity: 10, timeStep: 1 / 50, maxTime: 6
    })[0];
    const second = AiTargetSolver.solve(snapshot, {
      muzzleOrigins, gravity: 10, timeStep: 1 / 50, maxTime: 6
    })[0];
    assert.ok(first, "solver should find a shot");
    assert.equal(first.hit, true);
    assert.ok(first.closestApproach <= AiTargetSolver.HIT_RADIUS);
    assert.equal(first.angleDegrees, second.angleDegrees);
    assert.equal(first.power, second.power);
  }
});

test("direct target solver never selects a shot aimed horizontally away", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const result = AiTargetSolver.solve(snapshot, { muzzleOrigins })[0];
  assert.ok(result);
  assert.ok(Math.cos(result.angleDegrees * Math.PI / 180) > 0.35);
});

test("direct target solver returns no target result for an empty battlefield", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const empty = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: [],
    terrain: snapshot.terrain,
    hazards: snapshot.hazards,
    enemyTracks: [],
    settings: snapshot.settings
  });
  assert.deepEqual(AiTargetSolver.solve(empty, { muzzleOrigins }), []);
});
