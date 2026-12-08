"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiSpecialPlanner = require("../src/sim/ai-special-planner.js");
const AiTrajectory = require("../src/sim/ai-trajectory.js");

function makeSnapshot({ health = 100, maxHealth = 100, actorX = 14, actorY = 0.025, enemies = [], allies = [], difficulty = "medium" } = {}) {
  const width = 20, height = 10, cellSize = 0.25, originY = -2.5;
  const columns = width / cellSize, rows = height / cellSize;
  const mask = new Array(columns * rows).fill(0);
  const surfaceRow = Math.floor((0 - originY) / cellSize);
  for (let row = surfaceRow; row < rows; row++) {
    for (let column = 0; column < columns; column++) mask[row * columns + column] = 1;
  }
  return AiSnapshot.create({
    turnNumber: 4,
    actor: { id: "red-1", team: 1, x: actorX, y: actorY, health, maxHealth },
    allies,
    terrain: {
      width, height, cellSize, originY, columns, rows, mask,
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: new Array(80).fill(0)
    },
    hazards: { barrels: [], mines: [], fires: [], constants: { mineTriggerRadius: 1.05 } },
    enemyTracks: enemies,
    settings: { difficulty, worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

test("Fortify is proposed only when it can restore meaningful missing health", () => {
  const snapshot = makeSnapshot({ health: 72, maxHealth: 100 });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "rook", specialCooldown: 0, difficulty: "easy"
  });
  assert.equal(candidate.specialBehavior, "fortify");
  assert.equal(candidate.expectedHealing, 25);
  assert.ok(candidate.score > 0);
});

test("Fortify does not waste a special charge at full or nearly full health", () => {
  const full = makeSnapshot({ health: 100, maxHealth: 100 });
  const nearlyFull = makeSnapshot({ health: 97, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(full, {
    characterId: "rook", specialCooldown: 0
  }), []);
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(nearlyFull, {
    characterId: "rook", specialCooldown: 0
  }), []);
});

test("special planner respects the character's cooldown", () => {
  const snapshot = makeSnapshot({ health: 60, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "rook", specialCooldown: 1
  }), []);
});

test("Shockwave is considered on Hard when its radial impulse points toward a nearby lethal edge", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "hard"
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  });
  assert.equal(candidate.specialBehavior, "shockwave");
  assert.ok(candidate.knockoffScore > 0);
  assert.equal(candidate.affectedEnemies, 1);
});

test("Shockwave is not proposed when the estimated impulse points away from danger", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 10, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "hard"
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Easy overlooks Shockwave knock-off opportunities while Hard evaluates them", () => {
  const snapshot = makeSnapshot({
    enemies: [{
      id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
      confidence: 0.9, uncertaintyRadius: 0.2
    }],
    difficulty: "easy"
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "easy"
  }), []);
  assert.equal(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0].specialBehavior, "shockwave");
});

test("Shockwave score accounts for a teammate near the same lethal edge", () => {
  const enemies = [{
    id: "blue-1", lastKnown: { x: 18.5, y: 0.025 },
    confidence: 0.9, uncertaintyRadius: 0.2
  }];
  const clear = makeSnapshot({ enemies, difficulty: "hard" });
  const risky = makeSnapshot({
    enemies, difficulty: "hard",
    allies: [{ id: "red-2", team: 1, x: 18.5, y: 0.025, health: 100, maxHealth: 100 }]
  });
  const clearCandidate = AiSpecialPlanner.evaluateSpecials(clear, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0];
  const riskyCandidate = AiSpecialPlanner.evaluateSpecials(risky, {
    characterId: "atlas", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(riskyCandidate.score < clearCandidate.score);
  assert.ok(riskyCandidate.expectedFriendlyKnockoffPenalty > 0);
});

test("unknown characters do not receive an invented special ability", () => {
  const snapshot = makeSnapshot({ health: 50, maxHealth: 100 });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "unknown", specialCooldown: 0
  }), []);
});


test("Torch evaluates Flamethrower angles using observed enemy tracks and the real cone range", () => {
  const snapshot = makeSnapshot({
    actorX: 10, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 12, y: -1 },
      confidence: 0.95, uncertaintyRadius: 0.15
    }]
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "torch", specialCooldown: 0, difficulty: "medium"
  });
  assert.equal(candidate.specialBehavior, "flamethrower");
  assert.equal(candidate.angleDegrees, 0);
  assert.ok(candidate.expectedDamage > 40);
  assert.equal(candidate.affectedEnemies, 1);
});

test("Flamethrower avoids proposing a shot through solid terrain", () => {
  const base = makeSnapshot({
    actorX: 10, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 13, y: -1 },
      confidence: 1, uncertaintyRadius: 0
    }]
  });
  const blockedMask = base.terrain.mask.slice();
  const column = Math.floor(11.5 / base.terrain.cellSize);
  const row = Math.floor((-0.35 - base.terrain.originY) / base.terrain.cellSize);
  blockedMask[row * base.terrain.columns + column] = 1;
  const blocked = AiSnapshot.create({
    turnNumber: base.turnNumber,
    actor: base.actor,
    allies: base.allies,
    terrain: { ...base.terrain, mask: blockedMask },
    hazards: base.hazards,
    enemyTracks: base.enemyTracks,
    settings: base.settings
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(blocked, {
    characterId: "torch", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Flamethrower score penalizes teammates inside the cone", () => {
  const enemies = [{
    id: "blue-1", lastKnown: { x: 12, y: -1 },
    confidence: 1, uncertaintyRadius: 0
  }];
  const clear = makeSnapshot({ actorX: 10, actorY: -1, enemies });
  const risky = makeSnapshot({
    actorX: 10, actorY: -1, enemies,
    allies: [{ id: "red-2", team: 1, x: 14, y: -1, health: 100, maxHealth: 100 }]
  });
  const clearShot = AiSpecialPlanner.evaluateSpecials(clear, {
    characterId: "torch", specialCooldown: 0, difficulty: "hard"
  })[0];
  const riskyShot = AiSpecialPlanner.evaluateSpecials(risky, {
    characterId: "torch", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(riskyShot.score < clearShot.score);
  assert.ok(riskyShot.expectedFriendlyDamage > 0);
});

test("Flamethrower is not proposed for an unobserved or low-value target", () => {
  const snapshot = makeSnapshot({
    actorX: 10, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 16, y: -1 },
      confidence: 0.05, uncertaintyRadius: 8
    }]
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "torch", specialCooldown: 0, difficulty: "hard"
  }), []);
});


test("Viper evaluates a clear straight-line Sniper shot against an observed target", () => {
  const snapshot = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 0.95, uncertaintyRadius: 0.15
    }]
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "viper", specialCooldown: 0, difficulty: "medium"
  });
  assert.equal(candidate.specialBehavior, "sniper");
  assert.ok(Math.abs(candidate.angleDegrees) < 0.001 ||
    Math.abs(candidate.angleDegrees - 360) < 0.001);
  assert.ok(candidate.expectedDamage > 45);
  assert.ok(candidate.hitProbability > 0.8);
});

test("Sniper does not fire through solid terrain", () => {
  const base = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 1, uncertaintyRadius: 0
    }]
  });
  const blockedMask = base.terrain.mask.slice();
  const column = Math.floor(10 / base.terrain.cellSize);
  const row = Math.floor((-0.35 - base.terrain.originY) / base.terrain.cellSize);
  blockedMask[row * base.terrain.columns + column] = 1;
  const blocked = AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain: { ...base.terrain, mask: blockedMask }, hazards: base.hazards,
    enemyTracks: base.enemyTracks, settings: base.settings
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(blocked, {
    characterId: "viper", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Sniper rejects uncertain tracks and does not use hidden enemy positions", () => {
  const snapshot = makeSnapshot({
    actorX: 4,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 0.05, uncertaintyRadius: 8
    }]
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "viper", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Sniper avoids a clear shot that crosses a teammate", () => {
  const enemies = [{
    id: "blue-1", lastKnown: { x: 18, y: -1 },
    confidence: 1, uncertaintyRadius: 0
  }];
  const clear = makeSnapshot({ actorX: 4, actorY: -1, enemies });
  const blockedByAlly = makeSnapshot({
    actorX: 4, actorY: -1, enemies,
    allies: [{ id: "red-2", team: 1, x: 10, y: -1, health: 100, maxHealth: 100 }]
  });
  const clearCandidate = AiSpecialPlanner.evaluateSpecials(clear, {
    characterId: "viper", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.equal(clearCandidate.specialBehavior, "sniper");
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(blockedByAlly, {
    characterId: "viper", specialCooldown: 0, difficulty: "hard"
  }), []);
});


test("Machine Gun evaluates a clear five-round lane using only observed tracks", () => {
  const snapshot = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 0.95, uncertaintyRadius: 0.1
    }]
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "mortar", specialCooldown: 0, difficulty: "medium"
  });
  assert.equal(candidate.specialBehavior, "machine-gun");
  assert.ok(candidate.expectedDamage > 40);
  assert.ok(candidate.angleDegrees < 2 || candidate.angleDegrees > 358);
  assert.equal("liveEnemy" in candidate, false);
});

test("Machine Gun rejects a lane blocked by a teammate", () => {
  const snapshot = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 1, uncertaintyRadius: 0
    }],
    allies: [{ id: "red-2", team: 1, x: 10, y: -1, health: 100, maxHealth: 100 }]
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "mortar", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Shotgun scores pellet coverage inside its real five-unit cone", () => {
  const snapshot = makeSnapshot({
    actorX: 10, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 13, y: -1 },
      confidence: 1, uncertaintyRadius: 0.1
    }]
  });
  const [candidate] = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "slingshot", specialCooldown: 0, difficulty: "medium"
  });
  assert.equal(candidate.specialBehavior, "shotgun");
  assert.ok(candidate.expectedDamage >= 10);
  assert.equal(candidate.affectedEnemies, 1);
});

test("Shotgun does not invent hits beyond its five-unit range", () => {
  const snapshot = makeSnapshot({
    actorX: 10, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 16, y: -1 },
      confidence: 1, uncertaintyRadius: 0
    }]
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "slingshot", specialCooldown: 0, difficulty: "hard"
  }), []);
});

test("Scatter Shot evaluates its five offset ballistic rounds and selects a center power", () => {
  const base = makeSnapshot({ actorX: 4, actorY: 0 });
  const terrain = {
    width: 20, height: 100, cellSize: 0.25, originY: -50,
    columns: 80, rows: 400,
    mask: new Array(80 * 400).fill(0),
    materialMask: new Array(80 * 400).fill(0),
    surfaceHeights: new Array(80).fill(0)
  };
  const launch = AiTrajectory.findClearLaunchOrigin(
    { x: 4, y: 0.65 }, 0, terrain, 0.13, 1.8
  );
  const path = AiTrajectory.simulate({
    origin: launch, angle: 0, power: 65, terrain, worldWidth: 20,
    gravity: 10, timeStep: 1 / 50, maxTime: 6, projectileRadius: 0.075
  });
  const point = path.points[15];
  const snapshot = AiSnapshot.create({
    turnNumber: base.turnNumber,
    actor: base.actor,
    allies: base.allies,
    terrain,
    hazards: base.hazards,
    enemyTracks: [{
      id: "blue-1", team: 0,
      lastKnown: { x: point.x, y: point.y - 0.72 },
      lastObservedTurn: 4, confidence: 1, uncertaintyRadius: 0
    }],
    settings: base.settings
  });
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "sprocket", specialCooldown: 0, difficulty: "hard"
  });
  assert.ok(candidates.length > 0);
  assert.equal(candidates[0].specialBehavior, "scatter");
  assert.ok(candidates[0].expectedDamage > 0);
  assert.ok([35, 50, 65, 80, 95, 100].includes(candidates[0].power));
});


function makeOpenHomingSnapshot({ confidence = 1, uncertaintyRadius = 0.1, allies = [] } = {}) {
  const base = makeSnapshot({
    actorX: 4, actorY: 0,
    enemies: [{
      id: "blue-1", lastKnown: { x: 12, y: 0.1 },
      confidence, uncertaintyRadius
    }],
    allies
  });
  const terrain = {
    width: 20, height: 100, cellSize: 0.25, originY: -50,
    columns: 80, rows: 400,
    mask: new Array(80 * 400).fill(0),
    materialMask: new Array(80 * 400).fill(0),
    surfaceHeights: new Array(80).fill(0)
  };
  return AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain, hazards: base.hazards, enemyTracks: base.enemyTracks,
    settings: base.settings
  });
}

test("Homing Shot evaluates an observed target acquired at the ballistic apex", () => {
  const snapshot = makeOpenHomingSnapshot();
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "flint", specialCooldown: 0, difficulty: "medium"
  });
  assert.ok(candidates.length > 0);
  assert.equal(candidates[0].specialBehavior, "homing");
  assert.equal(candidates[0].targetId, "blue-1");
  assert.ok(candidates[0].expectedDamage > 10);
  assert.ok(candidates[0].power >= 10 && candidates[0].power <= 100);
});

test("Homing Shot discounts stale and uncertain target tracks", () => {
  const precise = AiSpecialPlanner.evaluateSpecials(makeOpenHomingSnapshot({
    confidence: 0.95, uncertaintyRadius: 0.1
  }), {
    characterId: "flint", specialCooldown: 0, difficulty: "hard"
  })[0];
  const uncertain = AiSpecialPlanner.evaluateSpecials(makeOpenHomingSnapshot({
    confidence: 0.7, uncertaintyRadius: 0.5
  }), {
    characterId: "flint", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(precise);
  assert.ok(uncertain);
  assert.ok(uncertain.expectedDamage < precise.expectedDamage);
});

test("Homing Shot penalizes a teammate in the guided flight path", () => {
  const clear = AiSpecialPlanner.evaluateSpecials(makeOpenHomingSnapshot(), {
    characterId: "flint", specialCooldown: 0, difficulty: "hard"
  })[0];
  const blocked = AiSpecialPlanner.evaluateSpecials(makeOpenHomingSnapshot({
    allies: [{ id: "red-2", team: 1, x: 8, y: 0.1, health: 100, maxHealth: 100 }]
  }), {
    characterId: "flint", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(clear);
  assert.ok(blocked);
  assert.ok(blocked.expectedFriendlyDamage <= clear.expectedFriendlyDamage);
});

test("Homing Shot is not proposed without an observed enemy track", () => {
  const snapshot = makeSnapshot({ actorX: 4, actorY: 0, enemies: [] });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "flint", specialCooldown: 0, difficulty: "hard"
  }), []);
});


function makeClusterSnapshot({ confidence = 0.95, uncertaintyRadius = 0.15, allies = [] } = {}) {
  const base = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 9.5, y: -1 },
      confidence, uncertaintyRadius
    }],
    allies
  });
  const mask = base.terrain.mask.slice();
  const wallColumn = Math.floor(10 / base.terrain.cellSize);
  for (let row = 0; row < base.terrain.rows; row++) {
    for (let column = wallColumn; column < base.terrain.columns; column++) {
      mask[row * base.terrain.columns + column] = 1;
    }
  }
  const terrain = { ...base.terrain, mask };
  return AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain, hazards: base.hazards, enemyTracks: base.enemyTracks,
    settings: base.settings
  });
}

test("Quarry evaluates Cluster's terrain impact and five-bomblet blast spread", () => {
  const snapshot = makeClusterSnapshot();
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "quarry", specialCooldown: 0, difficulty: "medium"
  });
  assert.ok(candidates.length > 0);
  assert.equal(candidates[0].specialBehavior, "cluster");
  assert.ok(candidates[0].expectedDamage > 8);
  assert.ok(candidates[0].estimatedImpact);
  assert.ok(candidates[0].power >= 10 && candidates[0].power <= 100);
});

test("Cluster estimates account for friendly characters inside bomblet blast areas", () => {
  const clear = AiSpecialPlanner.evaluateSpecials(makeClusterSnapshot(), {
    characterId: "quarry", specialCooldown: 0, difficulty: "hard"
  })[0];
  const risky = AiSpecialPlanner.evaluateSpecials(makeClusterSnapshot({
    allies: [{ id: "red-2", team: 1, x: 9.5, y: -1.8, health: 100, maxHealth: 100 }]
  }), {
    characterId: "quarry", specialCooldown: 0, difficulty: "hard"
  })[0];
  assert.ok(clear);
  assert.ok(!risky || (
    risky.expectedFriendlyDamage > 0 && risky.score < clear.score
  ));
});

test("Cluster is not proposed without an observed enemy track", () => {
  const base = makeClusterSnapshot();
  const snapshot = AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain: base.terrain, hazards: base.hazards, enemyTracks: [],
    settings: base.settings
  });
  assert.deepEqual(AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "quarry", specialCooldown: 0, difficulty: "hard"
  }), []);
});


function makeExplosiveSnapshot({ enemyY = -1, allies = [] } = {}) {
  const base = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 12, y: enemyY },
      confidence: 0.95, uncertaintyRadius: 0.15
    }],
    allies
  });
  const mask = base.terrain.mask.slice();
  const firstWallColumn = Math.floor(10 / base.terrain.cellSize);
  const afterWallColumn = Math.floor(11 / base.terrain.cellSize);
  for (let row = 0; row < base.terrain.rows; row++) {
    for (let column = firstWallColumn; column < afterWallColumn; column++) {
      mask[row * base.terrain.columns + column] = 1;
    }
  }
  const terrain = { ...base.terrain, mask };
  return AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain, hazards: base.hazards, enemyTracks: base.enemyTracks,
    settings: base.settings
  });
}

test("Grenade evaluates its reduced launch power and large terrain-impact blast", () => {
  const snapshot = makeExplosiveSnapshot({ enemyY: -1 });
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "grenade", specialCooldown: 0, difficulty: "medium"
  });
  const grenade = candidates.find(candidate => candidate.specialBehavior === "grenade");
  assert.ok(grenade);
  assert.ok(grenade.expectedDamage > 5);
  assert.ok(grenade.estimatedImpact);
  assert.ok([35, 50, 65, 80, 95, 100].includes(grenade.power));
});

test("Bunker Buster models its three-unit terrain penetration before scoring the blast", () => {
  const snapshot = makeExplosiveSnapshot({ enemyY: -1.66 });
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "tank", specialCooldown: 0, difficulty: "hard"
  });
  const bunker = candidates.find(candidate => candidate.specialBehavior === "bunker-buster");
  assert.ok(bunker);
  assert.ok(bunker.expectedDamage > 10);
  assert.ok(bunker.estimatedImpact);
});


test("Saw evaluates direct hits through terrain and respects teammate interception", () => {
  const throughWall = AiSpecialPlanner.evaluateSpecials(makeExplosiveSnapshot({
    enemyY: -1
  }), {
    characterId: "butcher", specialCooldown: 0, difficulty: "medium"
  }).find(candidate => candidate.specialBehavior === "terrain-saw");
  assert.ok(throughWall);
  assert.ok(throughWall.expectedDamage > 30);

  const teammateBlocks = AiSpecialPlanner.evaluateSpecials(makeExplosiveSnapshot({
    enemyY: -1,
    allies: [{ id: "red-2", team: 1, x: 8, y: -1, health: 100, maxHealth: 100 }]
  }), {
    characterId: "butcher", specialCooldown: 0, difficulty: "hard"
  });
  assert.equal(teammateBlocks.some(candidate => candidate.specialBehavior === "terrain-saw"), false);
});

test("Ricochet evaluates its fixed-speed direct shot against an observed target", () => {
  const base = makeOpenHomingSnapshot();
  const launch = AiTrajectory.findClearLaunchOrigin(
    { x: base.actor.x, y: base.actor.y + 0.65 }, 0, base.terrain, 0.19, 1.8
  );
  const path = AiTrajectory.simulate({
    origin: launch, angle: 0, power: 65, terrain: base.terrain,
    worldWidth: 20, gravity: 10, timeStep: 1 / 50, maxTime: 6,
    projectileRadius: 0.19
  });
  const point = path.points[20];
  const snapshot = AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain: base.terrain, hazards: base.hazards,
    enemyTracks: [{
      id: "blue-1", team: 0,
      lastKnown: { x: point.x, y: point.y - 0.72 },
      lastObservedTurn: 4, confidence: 1, uncertaintyRadius: 0
    }],
    settings: base.settings
  });
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "buzzsaw", specialCooldown: 0, difficulty: "medium"
  });
  const ricochet = candidates.find(candidate => candidate.specialBehavior === "ricochet");
  assert.ok(ricochet);
  assert.ok(ricochet.expectedDamage > 30);
  assert.equal("power" in ricochet, false);
});

test("Ricochet simulation reflects once from a terrain wall", () => {
  const base = makeOpenHomingSnapshot();
  const mask = base.terrain.mask.slice();
  const wallColumn = Math.floor(10 / base.terrain.cellSize);
  for (let row = 0; row < base.terrain.rows; row++) {
    for (let column = wallColumn; column < wallColumn + 2; column++) {
      mask[row * base.terrain.columns + column] = 1;
    }
  }
  const surfaceHeights = base.terrain.surfaceHeights.slice();
  for (let column = wallColumn; column < wallColumn + 2; column++) {
    surfaceHeights[column] = -10;
  }
  const terrain = { ...base.terrain, mask, surfaceHeights };
  const snapshot = AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain, hazards: base.hazards, enemyTracks: base.enemyTracks,
    settings: base.settings
  });
  const path = AiSpecialPlanner.simulateRicochet(
    snapshot, { x: 4.08, y: 0.65 }, 0, 20
  );
  const maxX = Math.max(...path.points.map(point => point.x));
  const maxIndex = path.points.findIndex(point => point.x === maxX);
  const bouncedBack = path.points.slice(maxIndex + 1).some(point =>
    point.x < maxX - 0.1
  );
  assert.ok(bouncedBack);
});


function makeMineSnapshot({ allies = [] } = {}) {
  const base = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 13, y: -1 },
      confidence: 0.95, uncertaintyRadius: 0.15,
      movement: { x: -1, y: 0 }
    }],
    allies
  });
  const mask = base.terrain.mask.slice();
  const wallColumn = Math.floor(12 / base.terrain.cellSize);
  for (let row = 0; row < base.terrain.rows; row++) {
    for (let column = wallColumn; column < wallColumn + 2; column++) {
      mask[row * base.terrain.columns + column] = 1;
    }
  }
  const terrain = { ...base.terrain, mask };
  return AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor, allies: base.allies,
    terrain, hazards: base.hazards,
    enemyTracks: base.enemyTracks.map(track => ({
      ...track, movement: { x: -1, y: 0 }
    })),
    settings: base.settings
  });
}

function makeBlastwaveSnapshot({ allies = [] } = {}) {
  const base = makeOpenHomingSnapshot();
  const mask = base.terrain.mask.slice();
  const wallColumn = Math.floor(16 / base.terrain.cellSize);
  for (let row = 0; row < base.terrain.rows; row++) {
    mask[row * base.terrain.columns + wallColumn] = 1;
  }
  const terrain = { ...base.terrain, mask };
  const launch = AiTrajectory.findClearLaunchOrigin(
    { x: base.actor.x, y: base.actor.y + 0.65 }, 0, terrain, 0.105, 1.8
  );
  const path = AiTrajectory.simulate({
    origin: launch, angle: 0, power: 100, terrain,
    worldWidth: 20, gravity: 10, timeStep: 1 / 50, maxTime: 6,
    projectileRadius: 0.105
  });
  return AiSnapshot.create({
    turnNumber: base.turnNumber, actor: base.actor,
    allies: allies.length ? allies : base.allies,
    terrain, hazards: base.hazards,
    enemyTracks: [{
      id: "blue-1", team: 0,
      lastKnown: { x: 18, y: path.impact.y },
      lastObservedTurn: 4, confidence: 1, uncertaintyRadius: 0.1
    }],
    settings: base.settings
  });
}

test("Mine evaluator places a persistent hazard along an observed enemy movement path", () => {
  const candidates = AiSpecialPlanner.evaluateSpecials(makeMineSnapshot(), {
    characterId: "fuse", specialCooldown: 0, difficulty: "medium"
  });
  const mine = candidates.find(candidate => candidate.specialBehavior === "mine");
  assert.ok(mine);
  assert.ok(mine.expectedDamage > 0);
  assert.ok(mine.estimatedImpact);
});

test("Mine evaluator rejects placements that expose teammates to the blast", () => {
  const clear = AiSpecialPlanner.evaluateSpecials(makeMineSnapshot(), {
    characterId: "fuse", specialCooldown: 0, difficulty: "hard"
  }).find(candidate => candidate.specialBehavior === "mine");
  const risky = AiSpecialPlanner.evaluateSpecials(makeMineSnapshot({
    allies: [{ id: "red-2", team: 1, x: 12, y: -1.95, health: 100, maxHealth: 100 }]
  }), {
    characterId: "fuse", specialCooldown: 0, difficulty: "hard"
  }).find(candidate => candidate.specialBehavior === "mine");
  assert.ok(clear);
  assert.ok(!risky || (
    risky.expectedFriendlyDamage > 0 && risky.score < clear.score
  ));
});

test("Blastwave scores edge-directed knockback without inventing damage", () => {
  const candidates = AiSpecialPlanner.evaluateSpecials(makeBlastwaveSnapshot(), {
    characterId: "ricochet", specialCooldown: 0, difficulty: "hard"
  });
  const blastwave = candidates.find(candidate => candidate.specialBehavior === "blastwave");
  assert.ok(blastwave);
  assert.equal(blastwave.expectedDamage, 0);
  assert.ok(blastwave.knockoffScore > 0);
});

test("Disintegration Ray values terrain removal only when it opens a blocked firing lane", () => {
  const blocked = AiSpecialPlanner.evaluateSpecials(makeExplosiveSnapshot({
    enemyY: -1
  }), {
    characterId: "eraser", specialCooldown: 0, difficulty: "medium"
  }).find(candidate => candidate.specialBehavior === "disintegration-ray");
  const clear = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 12, y: -1 },
      confidence: 1, uncertaintyRadius: 0.1
    }]
  });
  const noValue = AiSpecialPlanner.evaluateSpecials(clear, {
    characterId: "eraser", specialCooldown: 0, difficulty: "medium"
  });
  assert.ok(blocked);
  assert.ok(blocked.terrainClearedValue > 0);
  assert.equal(noValue.some(candidate =>
    candidate.specialBehavior === "disintegration-ray"
  ), false);
});


test("projectile special evaluators use the actor's angle-specific muzzle pose", () => {
  const snapshot = makeSnapshot({
    actorX: 4, actorY: -1,
    enemies: [{
      id: "blue-1", lastKnown: { x: 18, y: -1 },
      confidence: 0.95, uncertaintyRadius: 0.1
    }]
  });
  const baseline = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "mortar", specialCooldown: 0, difficulty: "medium"
  }).find(candidate => candidate.specialBehavior === "machine-gun");
  const muzzleOrigins = Array.from({ length: 360 }, (_, angleDegrees) => ({
    angleDegrees, x: 4, y: 0.15
  }));
  const posed = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "mortar", specialCooldown: 0, difficulty: "medium",
    muzzleOrigins
  }).find(candidate => candidate.specialBehavior === "machine-gun");
  assert.ok(baseline);
  assert.ok(posed);
  assert.equal(baseline.angleDegrees, 0);
  assert.equal(posed.angleDegrees, 358);
});
