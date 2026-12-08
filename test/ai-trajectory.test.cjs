"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Trajectory = require("../src/sim/ai-trajectory.js");

function terrain(width = 84, height = 15, cellSize = 1, originY = -7.5) {
  const columns = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  return {
    width, height, cellSize, originY, columns, rows,
    mask: new Array(columns * rows).fill(0),
    materialMask: new Array(columns * rows).fill(0),
    surfaceHeights: [2, 2]
  };
}

test("100 power at 45 degrees follows the game's full-range ballistic reference", () => {
  const result = Trajectory.simulate({
    origin: { x: 0.1, y: 3 },
    angle: 45,
    power: 100,
    terrain: terrain()
  });

  assert.equal(result.impact.type, "boundary");
  const range = result.impact.x - 0.1;
  assert.ok(range > 83 && range < 85, "expected approximately 84 world units, got " + range);
  assert.ok(result.points.length > 100);
});

test("trajectory uses gravity and does not treat the upper world as lethal", () => {
  const result = Trajectory.simulate({
    origin: { x: 20, y: 2 },
    angle: 90,
    power: 100,
    terrain: terrain(),
    maxTime: 2.5
  });

  assert.equal(result.impact.type, "timeout");
  assert.ok(result.points.at(-1).y > 20);
  assert.ok(result.points.at(-1).y > result.points[0].y);
});

test("solid terrain stops the trajectory at the first collision", () => {
  const map = terrain(30, 10, 0.5, -2);
  for (let row = 0; row < map.rows; row++) {
    map.mask[row * map.columns + 20] = 1;
  }

  const result = Trajectory.simulate({
    origin: { x: 2, y: 2 },
    angle: 0,
    power: 70,
    terrain: map
  });

  assert.equal(result.impact.type, "terrain");
  assert.ok(result.impact.x >= 9.5 && result.impact.x <= 10.5);
});

test("trajectory checks projectile radius against terrain, not just its center", () => {
  const map = terrain(20, 10, 0.25, -2);
  const column = 40;
  const row = 23;
  map.mask[row * map.columns + column] = 1;

  const result = Trajectory.simulate({
    origin: { x: 2, y: 1.6 },
    angle: 30,
    power: 100,
    terrain: map,
    projectileRadius: 0.2
  });

  assert.equal(result.impact.type, "terrain");
  assert.ok(result.impact.x < (column + 1) * map.cellSize + 0.25);
});

test("closest approach measures distance to path segments, not only sampled points", () => {
  const closest = Trajectory.closestApproach([
    { x: 0, y: 0, time: 0 },
    { x: 10, y: 0, time: 1 }
  ], { x: 5, y: 2 });

  assert.equal(closest.distance, 2);
  assert.equal(closest.x, 5);
  assert.equal(closest.y, 0);
  assert.equal(closest.time, 0.5);
});

test("hit probability falls with target uncertainty and alignment error", () => {
  const certainCenter = Trajectory.hitProbability(0, 0.1, 0.5);
  const uncertainCenter = Trajectory.hitProbability(0, 2, 0.5);
  const uncertainMiss = Trajectory.hitProbability(2, 2, 0.5);

  assert.equal(certainCenter, 1);
  assert.ok(uncertainCenter < certainCenter);
  assert.ok(uncertainMiss < uncertainCenter);
  assert.equal(Trajectory.hitProbability(20, 1, 0.5), 0);
});

test("trajectory prediction does not mutate the terrain snapshot", () => {
  const map = terrain();
  const before = map.mask.slice();

  Trajectory.simulate({
    origin: { x: 5, y: 3 }, angle: 35, power: 82, terrain: map
  });

  assert.deepEqual(map.mask, before);
});

test("trajectory rejects invalid inputs rather than guessing", () => {
  assert.throws(() => Trajectory.simulate({}), /origin must contain/);
  assert.throws(() => Trajectory.simulate({
    origin: { x: 1, y: 1 }, angle: 0, power: 101, terrain: terrain()
  }), /invalid trajectory parameters/);
  assert.throws(() => Trajectory.closestApproach([], { x: 0, y: 0 }), /trajectory points/);
});

test("launch clearance advances the muzzle along the aim ray until it exits nearby terrain", () => {
  const map = terrain(20, 10, 0.25, -2);
  const column = Math.floor(5 / map.cellSize);
  const row = Math.floor((3.5 - map.originY) / map.cellSize);
  map.mask[row * map.columns + column] = 1;

  const launch = Trajectory.findClearLaunchOrigin(
    { x: 5, y: 3.5 }, 0, map, 0.13, 1.8
  );

  assert.ok(launch);
  assert.ok(launch.distance > 0.25);
  assert.ok(launch.x > 5.35);
});

test("launch clearance rejects a muzzle trapped behind terrain through the full clearance distance", () => {
  const map = terrain(20, 10, 0.25, -2);
  const column = Math.floor(5 / map.cellSize);
  for (let row = 0; row < map.rows; row++) {
    for (let offset = 0; offset < 8; offset++) {
      map.mask[row * map.columns + column + offset] = 1;
    }
  }

  assert.equal(Trajectory.findClearLaunchOrigin(
    { x: 5, y: 3.5 }, 0, map, 0.13, 1.8
  ), null);
});
