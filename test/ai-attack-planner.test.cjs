"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AttackPlanner = require("../src/sim/ai-attack-planner.js");
const AiTrajectory = require("../src/sim/ai-trajectory.js");

function createSnapshot({ targetX = 25, targetY = 2.1, uncertainty = 0.1, confidence = 0.95, allies = [], actorX = 5 } = {}) {
  const width = 84;
  const height = 15;
  const cellSize = 1;
  const columns = width / cellSize;
  const rows = height / cellSize;
  return AiSnapshot.create({
    turnNumber: 10,
    actor: { id: "red-1", team: 1, x: actorX, y: 3, health: 100, maxHealth: 100, active: true, facing: -1 },
    allies,
    terrain: {
      width, height, cellSize, originY: -7.5, columns, rows,
      mask: new Array(columns * rows).fill(0),
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: [2, 2]
    },
    hazards: { barrels: [], mines: [], fires: [], constants: {} },
    enemyTracks: [{
      id: "blue-1", team: 0,
      lastKnown: { x: targetX, y: targetY },
      lastObservedTurn: 8, confidence, uncertaintyRadius: uncertainty,
      movement: { x: 0, y: 0 }, currentlyObservable: false
    }],
    settings: { difficulty: "medium", worldWidth: width, hazardsEnabled: true }
  });
}

const launch = { x: 5, y: 3.5 };

test("selected normal-shot trajectories travel horizontally toward targets on either side", () => {
  for (const scenario of [
    { actorX: 5, targetX: 25, launch: { x: 5, y: 3.5 } },
    { actorX: 75, targetX: 25, launch: { x: 75, y: 3.5 } }
  ]) {
    const snapshot = createSnapshot({
      actorX: scenario.actorX, targetX: scenario.targetX
    });
    const candidate = AttackPlanner.chooseAttack(snapshot, {
      muzzleOrigin: scenario.launch,
      gravity: 10, timeStep: 1 / 50, maxTime: 6,
      angleStepDegrees: 2, powers: [30, 40, 50, 60, 70, 80, 90, 100]
    });
    assert.ok(candidate, "planner should select an attack for a visible target");
    assert.ok(AttackPlanner.isDirectionTowardTarget(
      scenario.actorX, scenario.targetX, candidate.angleDegrees
    ));
    const path = AiTrajectory.simulate({
      origin: scenario.launch, angle: candidate.angleDegrees,
      power: candidate.power, terrain: snapshot.terrain,
      worldWidth: snapshot.settings.worldWidth,
      gravity: 10, timeStep: 1 / 50, maxTime: 6,
      projectileRadius: 0.105
    });
    assert.ok(path.points.length > 1);
    const horizontalStep = path.points[1].x - path.points[0].x;
    assert.equal(Math.sign(horizontalStep), Math.sign(scenario.targetX - scenario.actorX));
    assert.ok(Math.abs(horizontalStep) > 0.001);
  }
});

test("direct-shot planner finds a useful ballistic shot using only the enemy track", () => {
  const snapshot = createSnapshot();
  const result = AttackPlanner.chooseAttack(snapshot, { muzzleOrigin: launch });

  assert.ok(result);
  assert.equal(result.type, "attack");
  assert.equal(result.attackType, "normal");
  assert.equal(result.targetId, "blue-1");
  assert.ok(result.hitProbability > 0.5);
  assert.ok(result.expectedDamage > 20);
  assert.ok(result.angleDegrees >= 0 && result.angleDegrees < 360);
  assert.ok(result.power >= 10 && result.power <= 100);
  assert.equal("liveEnemy" in result, false);
});

test("direct-shot planner ranks candidates by expected damage", () => {
  const results = AttackPlanner.evaluateAttacks(createSnapshot(), {
    muzzleOrigin: launch,
    maxCandidates: 10
  });

  assert.ok(results.length > 1);
  for (let index = 1; index < results.length; index++) {
    assert.ok(results[index - 1].score >= results[index].score);
  }
});

test("stale, uncertain enemy tracks produce lower expected damage", () => {
  const precise = AttackPlanner.chooseAttack(createSnapshot({
    uncertainty: 0.1, confidence: 0.95
  }), { muzzleOrigin: launch });
  const uncertain = AttackPlanner.chooseAttack(createSnapshot({
    uncertainty: 2, confidence: 0.35
  }), { muzzleOrigin: launch });

  assert.ok(precise);
  assert.ok(!uncertain || uncertain.expectedDamage < precise.expectedDamage);
});

test("repeat-miss penalty strongly suppresses a shot that lands in a recent miss area", () => {
  const impact = { x: 31, y: 2 };
  const recent = [{ x: 31.2, y: 2.1, turnNumber: 10 }];
  const penalty = AttackPlanner.scoreRepeatMissPenalty(impact, 11, recent);
  assert.ok(penalty > 60);
  assert.equal(AttackPlanner.scoreRepeatMissPenalty(
    { x: 40, y: 2 }, 11, recent
  ), 0);
  assert.ok(AttackPlanner.scoreRepeatMissPenalty(
    impact, 20, recent
  ) > 20);
});

test("planner rejects a shot that would hit a teammate before the enemy", () => {
  const snapshot = createSnapshot({
    allies: [{
      id: "red-2", team: 1, x: 25, y: 2.1,
      health: 100, maxHealth: 100, active: true
    }]
  });
  const result = AttackPlanner.chooseAttack(snapshot, { muzzleOrigin: launch });

  assert.equal(result, null);
});

test("a solid full-height barrier prevents direct-shot candidates", () => {
  const snapshot = createSnapshot();
  const terrain = {
    width: 84, height: 70, cellSize: 1, originY: -7.5,
    columns: 84, rows: 70,
    mask: new Array(84 * 70).fill(0),
    materialMask: new Array(84 * 70).fill(0),
    surfaceHeights: [2, 2]
  };
  for (let row = 0; row < terrain.rows; row++) terrain.mask[row * terrain.columns + 15] = 1;
  const blocked = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: snapshot.allies,
    terrain,
    hazards: snapshot.hazards,
    enemyTracks: snapshot.enemyTracks,
    settings: snapshot.settings
  });

  assert.equal(AttackPlanner.chooseAttack(blocked, { muzzleOrigin: launch }), null);
});

test("planner returns no candidates when there are no enemy tracks", () => {
  const snapshot = createSnapshot();
  const empty = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: snapshot.allies,
    terrain: snapshot.terrain,
    hazards: snapshot.hazards,
    enemyTracks: [],
    settings: snapshot.settings
  });

  assert.deepEqual(AttackPlanner.evaluateAttacks(empty, { muzzleOrigin: launch }), []);
  assert.equal(AttackPlanner.chooseAttack(empty, { muzzleOrigin: launch }), null);
});

test("planner requires an explicit muzzle origin and rejects invalid search settings", () => {
  const snapshot = createSnapshot();
  assert.throws(() => AttackPlanner.chooseAttack(snapshot), /muzzleOrigin or angle-specific muzzleOrigins are required/);
  assert.throws(() => AttackPlanner.evaluateAttacks(snapshot, {
    muzzleOrigin: launch, angleStepDegrees: 0
  }), /invalid attack-planning parameters/);
});

test("planner does not mutate the immutable battlefield snapshot", () => {
  const snapshot = createSnapshot();
  const before = JSON.stringify(snapshot);
  AttackPlanner.evaluateAttacks(snapshot, { muzzleOrigin: launch });
  assert.equal(JSON.stringify(snapshot), before);
});

test("planner accepts angle-specific muzzle origins for the actor's real firing pose", () => {
  const muzzleOrigins = Array.from({ length: 72 }, (_, index) => ({
    angleDegrees: index * 5,
    x: launch.x + (index % 2 ? 0.015 : -0.015),
    y: launch.y + (index % 3 ? 0.01 : -0.01)
  }));
  const result = AttackPlanner.chooseAttack(createSnapshot(), { muzzleOrigins });

  assert.ok(result);
  assert.equal(result.targetId, "blue-1");
});

test("planner validates angle-specific muzzle origin records", () => {
  assert.throws(() => AttackPlanner.chooseAttack(createSnapshot(), {
    muzzleOrigins: [{ angleDegrees: 5, x: 1 }]
  }), /each muzzle origin requires finite/);
});

test("difficulty config gives Hard the strongest weight only when impulse points toward an edge", () => {
  assert.ok(AttackPlanner.KNOCKOFF_WEIGHTS.hard > AttackPlanner.KNOCKOFF_WEIGHTS.medium);
  assert.ok(AttackPlanner.KNOCKOFF_WEIGHTS.medium > AttackPlanner.KNOCKOFF_WEIGHTS.easy);
  assert.equal(AttackPlanner.KNOCKOFF_WEIGHTS.easy, 0);

  const snapshot = createSnapshot({ targetX: 80, targetY: 2.1, actorX: 78 });
  const result = AttackPlanner.chooseAttack(snapshot, {
    muzzleOrigin: { x: 78, y: 3.5 }
  });
  assert.ok(result);
  assert.equal(result.knockoffScore, 0);
  assert.equal(result.knockoffDirection, 0);
});

test("planner does not reward a shot that pushes an edge target back toward safety", () => {
  const snapshot = createSnapshot({ targetX: 80, targetY: 2.1, actorX: 83 });
  const result = AttackPlanner.chooseAttack(snapshot, {
    muzzleOrigin: { x: 83, y: 3.5 }
  });

  assert.ok(result);
  assert.equal(result.knockoffScore, 0);
});


test("planner scores terrain-impact splash against multiple enemy tracks", () => {
  const base = createSnapshot({ targetX: 25, targetY: 2.1 });
  const mask = base.terrain.mask.slice();
  for (let column = 0; column < base.terrain.columns; column++) {
    mask[8 * base.terrain.columns + column] = 1;
  }
  const terrain = { ...base.terrain, mask };
  const withSplash = AiSnapshot.create({
    turnNumber: base.turnNumber,
    actor: base.actor,
    allies: base.allies,
    terrain,
    hazards: base.hazards,
    enemyTracks: [
      ...base.enemyTracks,
      {
        id: "blue-2", team: 0,
        lastKnown: { x: 26, y: 2.1 },
        lastObservedTurn: 8, confidence: 0.9, uncertaintyRadius: 0.1,
        movement: { x: 0, y: 0 }, currentlyObservable: false
      }
    ],
    settings: base.settings
  });
  const candidates = AttackPlanner.evaluateAttacks(withSplash, {
    muzzleOrigin: launch, powers: [100], maxCandidates: 12
  });
  assert.ok(candidates.length > 0);
  assert.ok(candidates.some(candidate =>
    candidate.splashImpact && candidate.indirectScore > 0 &&
    candidate.expectedIndirectDamage > 0
  ));
});

test("easy difficulty discounts indirect splash damage more than medium and hard", () => {
  assert.ok(AttackPlanner.INDIRECT_WEIGHTS.hard > AttackPlanner.INDIRECT_WEIGHTS.medium);
  assert.ok(AttackPlanner.INDIRECT_WEIGHTS.medium > AttackPlanner.INDIRECT_WEIGHTS.easy);
});


test("shooter blast safety rejects impacts inside the blast radius", () => {
  assert.equal(AttackPlanner.isShooterBlastSafe(
    { x: 5, y: 3 }, { x: 5.5, y: 3.5 }, 2.6
  ), false);
  assert.equal(AttackPlanner.isShooterBlastSafe(
    { x: 5, y: 3 }, { x: 12, y: 3.5 }, 2.6
  ), true);
});

test("planner rejects backward and near-vertical shots toward a horizontally separated target", () => {
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 0), true);
  assert.equal(AttackPlanner.isDirectionTowardTarget(25, 5, 180), true);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 90), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 270), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 268), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 250), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 245), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 25, 180), false);
  assert.equal(AttackPlanner.isDirectionTowardTarget(5, 5.5, 0), false);
});

test("planner does not fire when every shot has negligible target probability", () => {
  const snapshot = createSnapshot({
    targetX: 25, targetY: 2.1, uncertainty: 30, confidence: 0.01
  });
  const result = AttackPlanner.chooseAttack(snapshot, { muzzleOrigin: launch });
  assert.equal(result, null);
});

test("predicted enemy tracks are clamped to battlefield edges", () => {
  const track = {
    lastKnown: { x: 82, y: 3 }, lastObservedTurn: 1,
    movement: { x: 1.5, y: 0 }
  };
  assert.equal(AttackPlanner.predictedTrackPosition(track, 5, 4, 84).x, 84);
  assert.equal(AttackPlanner.predictedTrackPosition({
    ...track, lastKnown: { x: 2, y: 3 }, movement: { x: -2, y: 0 }
  }, 5, 4, 84).x, 0);
});

test("fallback planner retains safe target-directed shots with negligible confidence", () => {
  const snapshot = createSnapshot({
    targetX: 25, targetY: 2.1, uncertainty: 30, confidence: 0.01
  });
  const candidates = AttackPlanner.evaluateAttacks(snapshot, {
    muzzleOrigin: launch, includeFallbackCandidates: true,
    angleStepDegrees: 5, powers: [40, 60, 80, 100], maxCandidates: 4
  });
  assert.ok(candidates.length > 0);
  assert.ok(candidates.every(candidate =>
    AttackPlanner.isDirectionTowardTarget(snapshot.actor.x, snapshot.enemyTracks[0].lastKnown.x, candidate.angleDegrees)
  ));
});

test("stale target tracks reward deliberate shots through the estimated search area", () => {
  const points = [
    { x: 5, y: 3, time: 0 },
    { x: 12, y: 4, time: 1 },
    { x: 20, y: 5, time: 2 }
  ];
  const searchScore = AttackPlanner.scoreUncertainTrackSearch(
    points, { x: 15, y: 4.5 }, 5, 0.46, 0.8
  );
  const unrelatedScore = AttackPlanner.scoreUncertainTrackSearch(
    points, { x: 15, y: 25 }, 5, 0.46, 0.8
  );
  assert.ok(searchScore > 0);
  assert.ok(searchScore > unrelatedScore);
  assert.equal(AttackPlanner.scoreUncertainTrackSearch(
    points, { x: 15, y: 4.5 }, 0.5, 0.46, 0.8
  ), 0);
});

test("planner keeps a deliberate shot option for a stale low-confidence target track", () => {
  const snapshot = createSnapshot({
    targetX: 25, targetY: 2.1, uncertainty: 8.5, confidence: 0.12
  });
  const candidates = AttackPlanner.evaluateAttacks(snapshot, {
    muzzleOrigin: launch,
    angleStepDegrees: 1,
    powers: [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100],
    maxCandidates: 4
  });

  assert.ok(candidates.length > 0);
  assert.ok(candidates.every(candidate =>
    AttackPlanner.isDirectionTowardTarget(
      snapshot.actor.x, snapshot.enemyTracks[0].lastKnown.x, candidate.angleDegrees
    )
  ));
  assert.ok(candidates.some(candidate =>
    candidate.hitProbability > 0 && candidate.expectedDamage > 0
  ));
});

test("planner keeps a risky target-directed shot when terrain stops it just short of the enemy", () => {
  const snapshot = createSnapshot({ targetX: 25, targetY: 2.1 });
  const terrain = {
    width: 84, height: 70, cellSize: 1, originY: -7.5,
    columns: 84, rows: 70,
    mask: new Array(84 * 70).fill(0),
    materialMask: new Array(84 * 70).fill(0),
    surfaceHeights: [2, 2]
  };
  // A tall obstruction close to the tracked enemy blocks direct flight but
  // leaves a plausible near-impact opportunity.
  for (let row = 0; row < terrain.rows; row++) {
    terrain.mask[row * terrain.columns + 23] = 1;
  }
  const obstructed = AiSnapshot.create({
    turnNumber: snapshot.turnNumber,
    actor: snapshot.actor,
    allies: snapshot.allies,
    terrain,
    hazards: snapshot.hazards,
    enemyTracks: snapshot.enemyTracks,
    settings: snapshot.settings
  });
  const candidates = AttackPlanner.evaluateAttacks(obstructed, {
    muzzleOrigin: launch,
    angleStepDegrees: 1,
    powers: [30, 40, 50, 60, 70, 80, 90, 100],
    maxCandidates: 12
  });

  assert.ok(candidates.length > 0);
  assert.ok(candidates.some(candidate =>
    candidate.estimatedImpact.type === "terrain" &&
    candidate.terrainProximityScore > 0
  ));
});

