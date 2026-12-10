"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiAttackPlanner = require("./ai-attack-planner.js");
const AiIndirectDamage = require("./ai-indirect-damage.js");

test("friendly path interception is checked even when enemy hit probability is low", () => {
  const path = [
    { x: 0.2, y: 0.72, time: 0 },
    { x: 1, y: 0.72, time: 0.2 },
    { x: 2, y: 0.72, time: 0.4 }
  ];
  const ally = { id: "1-2", x: 1, y: 0 };
  assert.equal(
    AiAttackPlanner.friendlyBlocksPath(path, [ally], 0.4, 0.5, "1-1"),
    true
  );
});

test("the shooter is protected from a later return through the firing lane", () => {
  const path = [
    { x: 0.2, y: 0.72, time: 0 },
    { x: 0.6, y: 0.72, time: 0.1 },
    { x: 0.1, y: 0.72, time: 0.2 }
  ];
  const shooter = { id: "1-1", x: 0, y: 0 };
  assert.equal(
    AiAttackPlanner.friendlyBlocksPath(path, [shooter], 0.3, 0.5, "1-1"),
    true
  );
});

test("the initial muzzle-clearance interval does not falsely block the shooter", () => {
  const path = [
    { x: 0.2, y: 0.72, time: 0 },
    { x: 0.7, y: 0.72, time: 0.1 },
    { x: 1.4, y: 0.72, time: 0.2 }
  ];
  const shooter = { id: "1-1", x: 0, y: 0 };
  assert.equal(
    AiAttackPlanner.friendlyBlocksPath(path, [shooter], 0.2, 0.5, "1-1"),
    false
  );
});

test("blast scoring includes the firing character as friendly collateral", () => {
  const result = AiIndirectDamage.scoreBlast({
    point: { x: 0, y: 0 },
    enemyTracks: [{
      id: "0-1",
      lastKnown: { x: 1, y: 0 },
      uncertaintyRadius: 0.2,
      confidence: 1
    }],
    allies: [{
      id: "1-1",
      x: 0.2,
      y: 0,
      health: 100
    }]
  });
  assert.equal(result.friendlies.length, 1);
  assert.equal(result.friendlies[0].targetId, "1-1");
  assert.ok(result.expectedFriendlyDamage > 0);
  assert.ok(result.collateralPenalty > 0);
  assert.ok(result.score < result.expectedEnemyDamage);
});

const AiInformation = require("./ai-information.js");

test("stale enemy tracks lead toward the last observed movement direction", () => {
  const predicted = AiAttackPlanner.predictedTrackPosition({
    lastKnown: { x: 10, y: 2 },
    lastObservedTurn: 4,
    movement: { x: 0.8, y: -0.1 }
  }, 6);
  assert.deepEqual(predicted, { x: 11.6, y: 1.8 });
});

test("enemy movement is stored as per-turn velocity across observations", () => {
  const terrain = {
    width: 20, height: 5, cellSize: 0.1, originY: 0,
    columns: 200, rows: 50, mask: Array(10000).fill(0)
  };
  const tracker = AiInformation.create({ seed: 12 });
  tracker.initialize([{ id: "0-1", team: 0, x: 10, y: 1, alive: true }], 0, "medium");
  tracker.update({
    observers: [{ id: "1-1", team: 1, x: 1, y: 1, alive: true }],
    opponents: [{ id: "0-1", team: 0, x: 11, y: 1, alive: true }],
    terrain, turnNumber: 2, difficulty: "medium"
  });
  const track = tracker.getTracks()[0];
  assert.ok(Number.isFinite(track.movement.x));
  assert.ok(Math.abs(track.movement.x) <= 1.2);
});

test("normal-shot direction must point toward a clearly offset enemy", () => {
  assert.equal(AiAttackPlanner.isDirectionTowardTarget(70, 10, 180), true);
  assert.equal(AiAttackPlanner.isDirectionTowardTarget(70, 10, 0), false);
  assert.equal(AiAttackPlanner.isDirectionTowardTarget(10, 70, 0), true);
  assert.equal(AiAttackPlanner.isDirectionTowardTarget(10, 70, 180), false);
  assert.equal(AiAttackPlanner.isDirectionTowardTarget(10, 10.4, 270), true);
});

test("recent misses discourage repeating the same terrain impact", () => {
  const recent = [{ x: 20, y: 3, turnNumber: 8 }];
  const sameSpot = AiAttackPlanner.scoreRepeatMissPenalty(
    { x: 20.1, y: 3 }, 9, recent
  );
  const newSpot = AiAttackPlanner.scoreRepeatMissPenalty(
    { x: 26, y: 3 }, 9, recent
  );
  const staleSpot = AiAttackPlanner.scoreRepeatMissPenalty(
    { x: 20, y: 3 }, 20, recent
  );
  assert.ok(sameSpot > 0);
  assert.equal(newSpot, 0);
  assert.equal(staleSpot, 0);
});
