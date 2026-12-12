"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiTargetSolver = require("../src/sim/ai-target-solver.js");
const AiTrajectory = require("../src/sim/ai-trajectory.js");
const Planck = require("planck");
const ActiveCharacter = require("../src/sim/active-character.js");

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
  assert.ok(results.some(item => item.hit === true));
  assert.ok(results.every(item =>
    item.hit === true ||
    (Number.isFinite(item.closestApproach) && item.closestApproach <= 2.25)
  ));
  assert.ok(results.every(item => Number.isFinite(item.robustness)));
  const distinct = new Set(results.map(item => item.angleDegrees + ":" + item.power));
  assert.equal(distinct.size, results.length);
});

test("solution selector accepts controlled near misses but rejects distant misses", () => {
  assert.equal(AiTargetSolver.selectSolution([], { difficulty: "easy" }), null);
  assert.equal(AiTargetSolver.selectSolution([
    { hit: false, closestApproach: 3.1, angleDegrees: 270, power: 10, robustness: 99 }
  ], { difficulty: "easy", errorBand: 1.1 }), null);
  const nearMiss = AiTargetSolver.selectSolution([
    { hit: false, closestApproach: 0.8, angleDegrees: 45, power: 55, robustness: 4 }
  ], { difficulty: "easy", errorBand: 1.1 });
  assert.ok(nearMiss);
  assert.equal(nearMiss.hit, false);
});

test("solution selector is deterministic and favors robust interior solutions on hard", () => {
  const candidates = [
    { hit: true, closestApproach: 0, angleDegrees: 40, power: 42, robustness: 1 },
    { hit: true, closestApproach: 0, angleDegrees: 42, power: 46, robustness: 8 },
    { hit: true, closestApproach: 0, angleDegrees: 44, power: 50, robustness: 7 }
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


test("selected solution hits the real ActiveCharacter fixture in Planck on either side", () => {
  for (const [actorX, targetX] of [[5, 25], [75, 25]]) {
    const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
    world.setAllowSleeping(false);
    const shooter = ActiveCharacter.create(Planck, world, {
      x: actorX, worldWidth: 84, heightAt: () => 3,
      collisionGroup: -1, team: 1
    });
    const target = ActiveCharacter.create(Planck, world, {
      x: targetX, worldWidth: 84, heightAt: () => 2.1,
      collisionGroup: 1, team: 0
    });
    shooter.body.setType("static");
    target.body.setType("static");

    const terrain = {
      width: 84, height: 15, cellSize: 1, originY: -7.5,
      columns: 84, rows: 15,
      mask: new Array(84 * 15).fill(0),
      materialMask: new Array(84 * 15).fill(0),
      surfaceHeights: []
    };
    const actorPosition = shooter.body.getPosition();
    const targetPosition = target.body.getPosition();
    const snapshot = AiSnapshot.create({
      turnNumber: 1,
      actor: { id: "cpu-1", team: 1, x: actorPosition.x, y: actorPosition.y },
      allies: [],
      terrain,
      hazards: { barrels: [], mines: [], fires: [], constants: {} },
      enemyTracks: [{
        id: "player-1", team: 0,
        lastKnown: { x: targetPosition.x, y: targetPosition.y },
        lastObservedTurn: 1, confidence: 1, uncertaintyRadius: 0,
        movement: { x: 0, y: 0 }, currentlyObservable: true
      }],
      settings: { worldWidth: 84 }
    });
    const muzzleOrigins = Array.from({ length: 360 }, (_, angleDegrees) => {
      const muzzle = shooter.muzzlePosition(angleDegrees * Math.PI / 180);
      return { angleDegrees, x: muzzle.x, y: muzzle.y };
    });
    const solutions = AiTargetSolver.solve(snapshot, {
      muzzleOrigins, gravity: 10, timeStep: 1 / 100, maxTime: 6
    });
    const shot = AiTargetSolver.selectSolution(solutions, {
      difficulty: "medium", seed: "live-fixture"
    });
    assert.ok(shot, "solver should find a verified hit against the real character shape");

    const radians = shot.angleDegrees * Math.PI / 180;
    const muzzle = shooter.muzzlePosition(radians);
    const start = {
      x: muzzle.x + Math.cos(radians) * 0.08,
      y: muzzle.y + Math.sin(radians) * 0.08
    };
    const projectile = world.createDynamicBody({
      position: Planck.Vec2(start.x, start.y),
      bullet: true, linearDamping: 0, gravityScale: 1,
      userData: { kind: "projectile" }
    });
    projectile.createFixture(new Planck.Circle(0.105), {
      density: 0.18, restitution: 0.18, friction: 0.2,
      filterGroupIndex: -1
    });
    const speed = Math.sqrt(84 * 10) * shot.power / 100;
    projectile.setLinearVelocity(Planck.Vec2(
      Math.cos(radians) * speed, Math.sin(radians) * speed
    ));

    let targetContact = false;
    world.on("begin-contact", contact => {
      const bodyA = contact.getFixtureA().getBody();
      const bodyB = contact.getFixtureB().getBody();
      const a = bodyA.getUserData();
      const b = bodyB.getUserData();
      if ((a?.kind === "projectile" && b?.kind === "character") ||
          (b?.kind === "projectile" && a?.kind === "character")) {
        targetContact = true;
      }
    });

    for (let step = 0; step < 6 * 50 && !targetContact; step++) {
      for (let substep = 0; substep < 4; substep++) {
        world.step(1 / 200, 90, 30);
      }
    }
    assert.equal(targetContact, true,
      "the selected angle and power must contact the actual production character fixture");
  }
});


test("launch clearance uses the exact live terrain-mask cell neighborhood", () => {
  const terrain = {
    width: 10, height: 10, cellSize: 0.05, originY: 0,
    columns: 200, rows: 200,
    mask: new Array(200 * 200).fill(0)
  };
  // The cell is inside the live ceil(0.13 / 0.05) = 3-cell disk,
  // but outside the old eight-point circle sample.
  terrain.mask[100 * 200 + 103] = 1;
  const launch = AiTrajectory.findClearLaunchOrigin(
    { x: 5, y: 5 }, 0, terrain, 0.13, 1.89
  );
  assert.ok(launch);
  assert.ok(launch.distance >= 0.18,
    "the launch search must advance past every cell the live fire check treats as blocked");
});

test("solver does not treat the shooter's own collision-filtered body as an obstruction", () => {
  const { snapshot, muzzleOrigins } = scenario(5, 25);
  const results = AiTargetSolver.solve(snapshot, {
    muzzleOrigins, gravity: 10, timeStep: 1 / 50, maxTime: 6
  });
  assert.ok(results.length > 0,
    "the projectile's owner shares a negative Planck group and cannot block its own shot");
});
