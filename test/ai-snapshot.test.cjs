"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const planck = require("planck");
const Hazards = require("../src/sim/environmental-hazards.js");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiAdapter = require("../src/sim/ai-adapter.js");

function createInput(hazards = {
  barrels: [{ id: 1, x: 3, y: 2, radius: 0.24 }],
  mines: [{ id: 2, x: 5, y: 2, radius: 0.19, armed: true }],
  fires: [{ id: 3, x: 7, y: 2, radius: 0.72 }],
  constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
}) {
  const terrainMask = new Uint8Array([1, 0, 1, 1]);
  return {
    turnNumber: 12,
    actor: { id: "blue-1", team: "blue", x: 2, y: 3, health: 80, maxHealth: 100, active: true },
    allies: [{ id: "blue-2", team: "blue", x: 4, y: 3, health: 65, maxHealth: 100 }],
    terrain: {
      width: 20, height: 10, cellSize: 0.1, originY: -1,
      columns: 4, rows: 1, mask: terrainMask,
      materialMask: [0, 1, 0, 0], surfaceHeights: [2, 2.5]
    },
    hazards,
    enemyTracks: [{
      id: "red-1", team: "red",
      lastKnown: { x: 14, y: 4 },
      lastObservedTurn: 9, confidence: 0.6, uncertaintyRadius: 2.5,
      movement: { x: 1, y: 0 }, currentlyObservable: false,
      x: 19, y: 9,
      liveEnemy: { x: 19, y: 9, body: { secret: true } }
    }],
    settings: { difficulty: "medium", hazardsEnabled: true, windX: 0.1, windY: 0 }
  };
}

test("AI snapshot copies and freezes actor, allies, terrain, hazards, and enemy tracks", () => {
  const input = createInput();
  const snapshot = AiSnapshot.create(input);

  assert.equal(snapshot.turnNumber, 12);
  assert.deepEqual(snapshot.actor, {
    id: "blue-1", team: "blue", x: 2, y: 3,
    health: 80, maxHealth: 100, active: true,
    eliminated: null, facing: null
  });
  assert.equal(snapshot.allies.length, 1);
  assert.deepEqual(snapshot.terrain.mask, [1, 0, 1, 1]);
  assert.deepEqual(snapshot.hazards.mines[0], {
    id: "2", x: 5, y: 2, radius: 0.19, armed: true
  });
  assert.deepEqual(snapshot.enemyTracks[0].lastKnown, { x: 14, y: 4 });
  assert.equal(snapshot.enemyTracks[0].uncertaintyRadius, 2.5);
  assert.equal(snapshot.enemyTracks[0].x, undefined);
  assert.equal(snapshot.enemyTracks[0].liveEnemy, undefined);

  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.actor));
  assert.ok(Object.isFrozen(snapshot.allies));
  assert.ok(Object.isFrozen(snapshot.terrain));
  assert.ok(Object.isFrozen(snapshot.terrain.mask));
  assert.ok(Object.isFrozen(snapshot.hazards.mines));
  assert.ok(Object.isFrozen(snapshot.hazards.mines[0]));
  assert.ok(Object.isFrozen(snapshot.enemyTracks[0].lastKnown));
  assert.throws(() => { snapshot.actor.x = 100; }, TypeError);
  assert.throws(() => { snapshot.terrain.mask[0] = 0; }, TypeError);
});

test("AI snapshot data is detached from mutable source objects", () => {
  const input = createInput();
  const snapshot = AiSnapshot.create(input);

  input.actor.x = 100;
  input.terrain.mask[0] = 0;
  input.hazards.barrels[0].x = 100;
  input.enemyTracks[0].lastKnown.x = 100;

  assert.equal(snapshot.actor.x, 2);
  assert.equal(snapshot.terrain.mask[0], 1);
  assert.equal(snapshot.hazards.barrels[0].x, 3);
  assert.equal(snapshot.enemyTracks[0].lastKnown.x, 14);
});

test("enemy track allowlist excludes live coordinates, bodies, and unknown properties", () => {
  const snapshot = AiSnapshot.create(createInput());
  const track = snapshot.enemyTracks[0];

  assert.deepEqual(Object.keys(track).sort(), [
    "confidence", "currentlyObservable", "id", "lastKnown",
    "lastObservedTurn", "movement", "team", "uncertaintyRadius"
  ]);
  assert.equal(track.lastKnown.x, 14);
  assert.notEqual(track.lastKnown.x, 19);
  assert.equal(JSON.stringify(snapshot).includes("secret"), false);
});

test("snapshot rejects missing or invalid position data rather than guessing", () => {
  const input = createInput();
  input.enemyTracks[0].lastKnown.x = undefined;
  assert.throws(() => AiSnapshot.create(input), /lastKnown.x must be a finite number/);
});

test("terrain snapshot copies typed arrays into immutable plain arrays", () => {
  const source = {
    width: 4, height: 2, cellSize: 0.1, originY: 0,
    columns: 2, rows: 2,
    mask: new Uint8Array([1, 0, 1, 1]),
    materialMask: new Uint8Array([0, 1, 0, 0]),
    surfaceHeights: new Float32Array([1, 1.5])
  };
  const terrain = AiSnapshot.snapshotTerrain(source);
  source.mask[0] = 0;

  assert.deepEqual(terrain.mask, [1, 0, 1, 1]);
  assert.ok(Array.isArray(terrain.mask));
  assert.ok(Object.isFrozen(terrain.mask));
});

test("hazard manager snapshot includes barrels, mines, and fire without exposing physics bodies", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  hazards.add(2, 1);
  hazards.addMine(4, 1);
  hazards.addFire(6, 1);

  const snapshot = hazards.snapshot();
  assert.equal(snapshot.barrels.length, 1);
  assert.equal(snapshot.mines.length, 1);
  assert.equal(snapshot.fires.length, 1);
  assert.deepEqual(snapshot.barrels[0], {
    id: 1, x: 2, y: 1, radius: Hazards.BARREL_RADIUS, armed: true
  });
  assert.deepEqual(snapshot.mines[0], {
    id: 2, x: 4, y: 1, radius: Hazards.MINE_RADIUS, armed: true
  });
  assert.deepEqual(snapshot.fires[0], {
    id: 3, x: 6, y: 1, radius: Hazards.FIRE_RADIUS
  });
  assert.equal("body" in snapshot.barrels[0], false);
  assert.equal("owner" in snapshot.mines[0], false);
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.barrels));
  assert.ok(Object.isFrozen(snapshot.barrels[0]));
  assert.throws(() => { snapshot.barrels[0].x = 100; }, TypeError);
  assert.throws(() => snapshot.mines.push({}), TypeError);
});

test("hazard snapshots are fresh and reflect consumed hazards without mutating prior snapshots", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, 0) });
  const hazards = Hazards.create(planck, world);
  const barrel = hazards.add(2, 1);
  const first = hazards.snapshot();

  hazards.trigger(barrel.id);
  const second = hazards.snapshot();

  assert.equal(first.barrels.length, 1);
  assert.equal(second.barrels.length, 0);
  assert.equal(hazards.count, 0);
});

test("AI snapshot module parses as a browser script", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  assert.doesNotThrow(() => new vm.Script(
    fs.readFileSync(require.resolve("../src/sim/ai-snapshot.js"), "utf8")
  ));
});

test("live-state adapter exposes only actor, allies, terrain, hazards, and supplied enemy tracks", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  hazards.addMine(8, 1);
  hazards.addFire(9, 1);

  const actor = {
    team: 0, number: 2, health: 75, maxHealth: 100, mode: "active",
    body: { getPosition: () => ({ x: 2.5, y: 3 }) }
  };
  const ally = {
    team: 0, number: 3, health: 60, maxHealth: 100, mode: "ragdoll",
    body: { getPosition: () => ({ x: 4.5, y: 2 }) }
  };
  const hiddenEnemy = {
    team: 1, number: 1,
    body: { getPosition: () => ({ x: 18, y: 7 }) }
  };
  const terrain = {
    width: 20, height: 10, cellSize: 0.1, originY: -1,
    columns: 2, rows: 2,
    mask: new Uint8Array([1, 0, 1, 1]),
    materialMask: new Uint8Array([0, 1, 0, 0]),
    surfaceHeights: [2, 2.5]
  };

  const snapshot = AiAdapter.createSnapshot({
    actor, allies: [ally], terrain, hazards,
    enemyTracks: [{
      id: "1-1", team: 1, lastKnown: { x: 12, y: 4 },
      lastObservedTurn: 7, confidence: 0.5, uncertaintyRadius: 3
    }],
    settings: { difficulty: "easy", hazardsEnabled: true },
    turnNumber: 8
  });

  assert.deepEqual(snapshot.actor, {
    id: "0-2", team: 0, x: 2.5, y: 3,
    health: 75, maxHealth: 100, active: true, eliminated: false, facing: null
  });
  assert.equal(snapshot.allies[0].active, false);
  assert.equal(snapshot.allies[0].x, 4.5);
  assert.deepEqual(snapshot.enemyTracks[0].lastKnown, { x: 12, y: 4 });
  assert.notEqual(snapshot.enemyTracks[0].lastKnown.x, hiddenEnemy.body.getPosition().x);
  assert.equal(JSON.stringify(snapshot).includes("hiddenEnemy"), false);
  assert.equal(JSON.stringify(snapshot).includes('"x":18'), false);
  assert.equal("body" in snapshot.actor, false);
  assert.equal("body" in snapshot.allies[0], false);
  assert.equal(snapshot.hazards.mines.length, 1);
  assert.equal(snapshot.hazards.fires.length, 1);
  assert.ok(Object.isFrozen(snapshot));
});

test("live-state adapter rejects missing actor, ally, terrain, or hazard interfaces", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const actor = {
    team: 0, number: 1,
    body: { getPosition: () => ({ x: 1, y: 1 }) }
  };
  const terrain = {
    width: 2, height: 2, cellSize: 1, originY: 0,
    columns: 2, rows: 2, mask: [1, 1, 1, 1],
    materialMask: [0, 0, 0, 0], surfaceHeights: [1, 1]
  };

  assert.throws(() => AiAdapter.createSnapshot({
    allies: [], terrain, hazards, enemyTracks: [], settings: {}
  }), /living combatant/);
  assert.throws(() => AiAdapter.createSnapshot({
    actor, allies: [], hazards, enemyTracks: [], settings: {}
  }), /terrain snapshot source is required/);
  assert.throws(() => AiAdapter.createSnapshot({
    actor, allies: null, terrain, hazards, enemyTracks: [], settings: {}
  }), /allies must be an array/);
  assert.throws(() => AiAdapter.createSnapshot({
    actor, allies: [], terrain, hazards: {}, enemyTracks: [], settings: {}
  }), /hazard manager/);
});

test("AI adapter initializes as a browser global after the snapshot module", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const source = fs.readFileSync(require.resolve("../src/sim/ai-adapter.js"), "utf8");
  const context = { AiSnapshot };
  vm.runInNewContext(source, context);
  assert.equal(typeof context.AiAdapter.createSnapshot, "function");
});

const AiInformation = require("../src/sim/ai-information.js");

function openTerrain(width = 10, height = 6) {
  return {
    width, height, cellSize: 1, originY: 0,
    columns: width, rows: height,
    mask: new Uint8Array(width * height),
    materialMask: new Uint8Array(width * height),
    surfaceHeights: [1, 1]
  };
}

function addWall(terrain, column, firstRow = 0, lastRow = terrain.rows - 1) {
  for (let row = firstRow; row <= lastRow; row++) {
    terrain.mask[row * terrain.columns + column] = 1;
  }
  return terrain;
}

test("line-of-sight sees across open terrain and is blocked by solid terrain", () => {
  const clear = openTerrain();
  const wall = addWall(openTerrain(), 4);
  const observer = { x: 1, y: 1 };
  const target = { x: 8, y: 1 };

  assert.equal(AiInformation.hasLineOfSight(observer, target, clear), true);
  assert.equal(AiInformation.hasLineOfSight(observer, target, wall), false);
});

test("initial observation creates one noisy, immutable track per living opponent", () => {
  const opponents = [
    { id: "red-1", team: 1, x: 8, y: 2, alive: true },
    { id: "red-2", team: 1, x: 9, y: 2, alive: false }
  ];
  const first = AiInformation.create({ seed: 77 }).initialize(opponents, 0, "medium");
  const second = AiInformation.create({ seed: 77 }).initialize(opponents, 0, "medium");

  assert.equal(first.length, 1);
  assert.equal(first[0].id, "red-1");
  assert.equal(first[0].lastObservedTurn, 0);
  assert.equal(first[0].currentlyObservable, true);
  assert.ok(first[0].uncertaintyRadius > 0);
  assert.ok(Math.hypot(first[0].lastKnown.x - 8, first[0].lastKnown.y - 2) <= 0.3);
  assert.deepEqual(first, second);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first[0]));
  assert.ok(Object.isFrozen(first[0].lastKnown));
});

test("unobserved enemy movement never updates its last-known position", () => {
  const model = AiInformation.create({ seed: 8 });
  model.initialize([{ id: "red-1", team: 1, x: 8, y: 2 }], 1, "medium");
  const initial = model.getTracks()[0];

  const updated = model.update({
    observers: [],
    opponents: [{ id: "red-1", team: 1, x: 2, y: 5 }],
    terrain: openTerrain(),
    turnNumber: 5,
    difficulty: "medium"
  })[0];

  assert.deepEqual(updated.lastKnown, initial.lastKnown);
  assert.equal(updated.lastObservedTurn, 1);
  assert.equal(updated.currentlyObservable, false);
  assert.ok(updated.uncertaintyRadius > initial.uncertaintyRadius);
  assert.ok(updated.confidence < initial.confidence);
});

test("one living teammate with line of sight refreshes the track and contracts uncertainty", () => {
  const model = AiInformation.create({ seed: 12 });
  model.initialize([{ id: "red-1", team: 1, x: 8, y: 2 }], 1, "medium");
  model.update({
    observers: [],
    opponents: [{ id: "red-1", team: 1, x: 8, y: 2 }],
    terrain: openTerrain(),
    turnNumber: 2,
    difficulty: "medium"
  });
  const stale = model.getTracks()[0];

  const refreshed = model.update({
    observers: [{ id: "blue-1", team: 0, x: 1, y: 1, alive: true }],
    opponents: [{ id: "red-1", team: 1, x: 7.5, y: 2 }],
    terrain: openTerrain(),
    turnNumber: 3,
    difficulty: "medium"
  })[0];

  assert.equal(refreshed.currentlyObservable, true);
  assert.equal(refreshed.lastObservedTurn, 3);
  assert.ok(refreshed.uncertaintyRadius < stale.uncertaintyRadius);
  assert.ok(Math.hypot(refreshed.lastKnown.x - 7.5, refreshed.lastKnown.y - 2) <= 0.3);
  assert.notDeepEqual(refreshed.movement, { x: 0, y: 0 });
});

test("blocked and eliminated observers cannot refresh enemy tracks", () => {
  const model = AiInformation.create({ seed: 15 });
  model.initialize([{ id: "red-1", team: 1, x: 8, y: 2 }], 1, "hard");
  const wall = addWall(openTerrain(), 4);

  const track = model.update({
    observers: [
      { id: "blue-dead", x: 1, y: 1, alive: false },
      { id: "blue-blocked", x: 1, y: 1, alive: true }
    ],
    opponents: [{ id: "red-1", team: 1, x: 8, y: 2 }],
    terrain: wall,
    turnNumber: 2,
    difficulty: "hard"
  })[0];

  assert.equal(track.currentlyObservable, false);
  assert.equal(track.lastObservedTurn, 1);
});

test("difficulty changes estimate precision, not visibility rules", () => {
  const enemy = [{ id: "red-1", team: 1, x: 8, y: 2 }];
  const easy = AiInformation.create({ seed: 4 }).initialize(enemy, 0, "easy")[0];
  const hard = AiInformation.create({ seed: 4 }).initialize(enemy, 0, "hard")[0];

  assert.ok(easy.uncertaintyRadius > hard.uncertaintyRadius);
  assert.ok(Math.hypot(easy.lastKnown.x - 8, easy.lastKnown.y - 2) >=
    Math.hypot(hard.lastKnown.x - 8, hard.lastKnown.y - 2));
});

test("eliminated opponents are removed from the information model", () => {
  const model = AiInformation.create();
  model.initialize([{ id: "red-1", team: 1, x: 8, y: 2 }], 0);
  const tracks = model.update({
    observers: [],
    opponents: [{ id: "red-1", team: 1, x: 8, y: 2, eliminated: true }],
    terrain: openTerrain(),
    turnNumber: 1
  });

  assert.equal(tracks.length, 0);
});

test("information model rejects missing terrain and invalid observation inputs", () => {
  const model = AiInformation.create();
  assert.throws(() => model.initialize(null), /opponents must be an array/);
  assert.throws(() => model.update({
    observers: [], opponents: [], turnNumber: 1
  }), /terrain occupancy snapshot is required/);
});
