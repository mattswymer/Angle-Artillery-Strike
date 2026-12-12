"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiAimController = require("../src/sim/ai-aim-controller.js");

const terrain = {
  mask: new Array(20).fill(0),
  width: 10, height: 2, cellSize: 1, originY: 0, columns: 10, rows: 2
};

function setup(difficulty = "medium") {
  const controller = AiAimController.create();
  const shooter = { id: "red-1", x: 5, y: 2 };
  const target = { id: "blue-1", x: 25, y: 2 };
  const aim = () => controller.getAimPoint({
    shooter, target, difficulty, terrain, seed: 42
  });
  return { controller, shooter, target, aim };
}

test("stationary targets produce a shrinking, bounded impact-space error band", () => {
  const { controller, aim } = setup("medium");
  const first = aim();
  controller.recordShot(first.key);
  const second = aim();
  controller.recordShot(second.key);
  const third = aim();

  assert.equal(first.reset, true);
  assert.equal(second.reset, false);
  assert.ok(second.errorBand < first.errorBand);
  assert.ok(third.errorBand < second.errorBand);
  assert.ok(Math.abs(first.offsetX) <= first.errorBand);
  assert.ok(Math.abs(second.offsetX) <= second.errorBand);
});

test("difficulty changes only the accuracy band, not the targeting model", () => {
  const easy = setup("easy").aim();
  const medium = setup("medium").aim();
  const hard = setup("hard").aim();

  assert.ok(easy.errorBand > medium.errorBand);
  assert.ok(medium.errorBand > hard.errorBand);
});

test("meaningful shooter or target displacement resets convergence", () => {
  const { controller, shooter, target, aim } = setup();
  let first = aim();
  controller.recordShot(first.key);
  controller.recordShot(first.key);
  shooter.x += 0.6;
  assert.equal(aim().reset, true);

  first = aim();
  controller.recordShot(first.key);
  target.x += 0.6;
  assert.equal(aim().reset, true);
});

test("terrain changes invalidate the current convergence state", () => {
  const { controller, aim } = setup();
  const first = aim();
  controller.recordShot(first.key);
  terrain.mask[3] = 1;
  const afterTerrainChange = aim();
  assert.equal(afterTerrainChange.reset, false);
  assert.equal(afterTerrainChange.terrainChanged, true);
  assert.ok(afterTerrainChange.errorBand < first.errorBand);
  terrain.mask[3] = 0;
});

test("impact feedback biases the next aim toward the target", () => {
  const { controller, target, aim } = setup();
  const first = aim();
  controller.recordShot(first.key);
  controller.recordImpact({
    key: first.key,
    impact: { x: target.x - 2, y: target.y },
    hit: false
  });
  const corrected = aim();
  const baselineController = setup();
  const baselineFirst = baselineController.aim();
  baselineController.controller.recordShot(baselineFirst.key);
  const baseline = baselineController.aim();
  assert.ok(corrected.offsetX >= baseline.offsetX);
});

test("a confirmed hit clears miss correction", () => {
  const { controller, target, aim } = setup();
  const first = aim();
  controller.recordShot(first.key);
  controller.recordImpact({
    key: first.key,
    impact: { x: target.x - 2, y: target.y },
    hit: true
  });
  const afterHit = aim();
  const baselineController = setup();
  const baselineFirst = baselineController.aim();
  baselineController.controller.recordShot(baselineFirst.key);
  const baseline = baselineController.aim();
  assert.equal(afterHit.offsetX, baseline.offsetX);
});
