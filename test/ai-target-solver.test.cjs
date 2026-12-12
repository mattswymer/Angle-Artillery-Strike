"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiTargetSolver = require("../src/sim/ai-target-solver.js");
const AiTrajectory = require("../src/sim/ai-trajectory.js");
const Planck = require("planck");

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
    assert.equal(first.hit, true);
    assert.ok(Number.isFinite(first.estimatedPass.x));
    assert.ok(Number.isFinite(first.estimatedPass.y));
    assert.equal(first.angleDegrees, second.angleDegrees);
    assert.equal(first.power, second.power);
  }
});

test("direct target solver never selects a shot aimed horizontally away", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const result = AiTargetSolver.solve(snapshot, { muzzleOrigins })[0];
  assert.ok(result);
  assert.ok(Math.cos(result.angleDegrees * Math.PI / 180) > 0.12);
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


test("trajectory simulation matches live Planck projectile motion", () => {
  const width = 84;
  const terrain = {
    width, height: 15, cellSize: 1, originY: -7.5,
    columns: 84, rows: 15,
    mask: new Array(84 * 15).fill(0),
    materialMask: new Array(84 * 15).fill(0),
    surfaceHeights: []
  };
  const angle = 37;
  const power = 65;
  const origin = { x: 5, y: 3.5 };
  const gravity = 10;
  const speed = Math.sqrt(width * gravity) * power / 100;
  const radians = angle * Math.PI / 180;
  const world = new Planck.World({ gravity: Planck.Vec2(0, -gravity) });
  const body = world.createDynamicBody({
    position: Planck.Vec2(origin.x, origin.y),
    bullet: true,
    linearDamping: 0,
    gravityScale: 1
  });
  body.createFixture(new Planck.Circle(0.105), {
    density: 0.18, restitution: 0.18, friction: 0.2
  });
  body.setLinearVelocity(Planck.Vec2(
    Math.cos(radians) * speed,
    Math.sin(radians) * speed
  ));

  for (let step = 0; step < 50; step++) world.step(1 / 50);
  const actual = body.getPosition();
  const simulated = AiTrajectory.simulate({
    origin, angle, power, terrain, worldWidth: width,
    gravity, timeStep: 1 / 50, maxTime: 1.01, projectileRadius: 0.105
  });
  const expected = simulated.points.find(point => Math.abs(point.time - 1) < 1e-8);
  assert.ok(expected);
  assert.ok(Math.abs(actual.x - expected.x) < 0.03);
  assert.ok(Math.abs(actual.y - expected.y) < 0.03);
});

test("solver finds a higher ballistic arc when a terrain ridge blocks the low route", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const mask = snapshot.terrain.mask.slice();
  const columns = snapshot.terrain.columns;
  // A ridge between shooter and target, extending well above the characters.
  for (let row = 0; row < 15; row++) mask[row * columns + 15] = 1;
  const obstructed = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: [],
    terrain: { ...snapshot.terrain, mask },
    hazards: snapshot.hazards,
    enemyTracks: snapshot.enemyTracks,
    settings: snapshot.settings
  });
  const result = AiTargetSolver.solve(obstructed, {
    muzzleOrigins, gravity: 10, timeStep: 1 / 50, maxTime: 6
  })[0];
  assert.ok(result);
  assert.equal(result.hit, true);
  assert.ok(result.angleDegrees > 0 && result.angleDegrees < 180);
});


test("solution map returns multiple genuinely viable angle-power combinations", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const results = AiTargetSolver.solve(snapshot, {
    muzzleOrigins, gravity: 10, timeStep: 1 / 100, maxTime: 6
  });
  assert.ok(results.length > 1, "the target should have more than one viable trajectory");
  assert.ok(results.every(item => item.hit === true));
  assert.ok(results.every(item => Number.isFinite(item.robustness)));
  const distinct = new Set(results.map(item => item.angleDegrees + ":" + item.power));
  assert.equal(distinct.size, results.length);
});

test("solution selector never returns a miss or an unverified fallback", () => {
  assert.equal(AiTargetSolver.selectSolution([], { difficulty: "easy" }), null);
  assert.equal(AiTargetSolver.selectSolution([
    { hit: false, angleDegrees: 270, power: 10, robustness: 99 }
  ], { difficulty: "easy" }), null);
});

test("solution selector is deterministic and favors robust interior solutions on hard", () => {
  const candidates = [
    { hit: true, angleDegrees: 40, power: 42, robustness: 1 },
    { hit: true, angleDegrees: 42, power: 46, robustness: 8 },
    { hit: true, angleDegrees: 44, power: 50, robustness: 7 }
  ];
  const hard = AiTargetSolver.selectSolution(candidates, {
    difficulty: "hard", seed: "same-seed"
  });
  const repeat = AiTargetSolver.selectSolution(candidates, {
    difficulty: "hard", seed: "same-seed"
  });
  assert.deepEqual(hard, repeat);
  assert.ok(hard.robustness >= 7);
});
