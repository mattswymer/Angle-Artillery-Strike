"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiAttackPlanner = require("./ai-attack-planner.js");
const AiIndirectDamage = require("./ai-indirect-damage.js");

test("friendly path interception is checked even when enemy hit probability is low", () => {
  const path = [
    { x: 0.2, y:: 0.72, time: 0 },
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
    point: { x:: 0, y: 0 },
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
