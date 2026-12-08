"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Indirect = require("../src/sim/ai-indirect-damage.js");

function track(id, x, y, uncertainty = 0.1, confidence = 1) {
  return {
    id, lastKnown: { x, y },
    uncertaintyRadius: uncertainty,
    confidence
  };
}

test("splash damage follows the live linear falloff and rounding", () => {
  assert.equal(Indirect.splashDamageAtDistance(0), 29);
  assert.equal(Indirect.splashDamageAtDistance(1.3), 15);
  assert.equal(Indirect.splashDamageAtDistance(2.6), 0);
  assert.equal(Indirect.splashDamageAtDistance(3), 0);
});

test("blast estimate reduces expected damage for stale uncertain tracks", () => {
  const precise = Indirect.estimateBlastDamage({
    point: { x: 10, y: 2 },
    track: track("enemy", 11, 2, 0.1, 0.95)
  });
  const uncertain = Indirect.estimateBlastDamage({
    point: { x: 10, y: 2 },
    track: track("enemy", 11, 2, 2, 0.35)
  });
  assert.ok(precise.expectedDamage > uncertain.expectedDamage);
  assert.ok(precise.probability <= 1);
  assert.ok(uncertain.probability >= 0);
});

test("blast scoring values clustered enemies and penalizes friendly fire", () => {
  const safe = Indirect.scoreBlast({
    point: { x: 10, y: 2 },
    enemyTracks: [track("enemy-a", 10.5, 2), track("enemy-b", 11, 2)]
  });
  const risky = Indirect.scoreBlast({
    point: { x: 10, y: 2 },
    enemyTracks: [track("enemy-a", 10.5, 2), track("enemy-b", 11, 2)],
    allies: [{ id: "ally", x: 10.25, y: 2, health: 100 }]
  });
  assert.ok(safe.expectedEnemyDamage > 0);
  assert.ok(risky.expectedFriendlyDamage > 0);
  assert.ok(risky.score < safe.score);
});

test("blast scoring ignores living status for eliminated allies", () => {
  const result = Indirect.scoreBlast({
    point: { x: 10, y: 2 },
    enemyTracks: [track("enemy", 10.5, 2)],
    allies: [{ id: "dead", x: 10, y: 2, health: 0 }]
  });
  assert.equal(result.expectedFriendlyDamage, 0);
});

test("blast evaluator rejects malformed and out-of-range inputs", () => {
  assert.throws(() => Indirect.splashDamageAtDistance(-1), /distance must be non-negative/);
  assert.throws(() => Indirect.estimateBlastDamage(), /blast point and enemy track are required/);
  assert.throws(() => Indirect.scoreBlast({ point: { x: 0, y: 0 } }), /enemyTracks, and allies are required/);
});
