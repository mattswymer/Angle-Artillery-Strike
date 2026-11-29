"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Planck = require("planck");

const browser = { window: {} };
vm.runInNewContext(
  fs.readFileSync(require.resolve("../src/terrain.js"), "utf8"),
  browser
);
const TerrainSystem = browser.window.TerrainSystem;

test("generated terrain supports dynamic bodies on its solid top surface", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  terrain.rebuildPhysics();

  const body = world.createDynamicBody({
    position: Planck.Vec2(5, 3),
    linearDamping: 0
  });
  body.createFixture({
    shape: new Planck.Circle(0.25),
    density: 1,
    friction: 0.8
  });

  for (let i = 0; i < 180; i++) world.step(1 / 60, 8, 3);

  assert.ok(body.getPosition().y > 1.15,
    "dynamic body fell through generated terrain to y=" + body.getPosition().y);
  assert.ok(body.getPosition().y < 1.4,
    "dynamic body did not settle on the terrain top: y=" + body.getPosition().y);
});


test("terrain blocks fast bullet bodies without one-sided chain gaps", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  terrain.rebuildPhysics();

  const body = world.createDynamicBody({
    position: Planck.Vec2(5, 2.2),
    bullet: true,
    linearDamping: 0
  });
  body.createFixture({
    shape: new Planck.Circle(0.1),
    density: 1,
    friction: 0.8
  });
  body.setLinearVelocity(Planck.Vec2(0, -40));

  for (let i = 0; i < 120; i++) world.step(1 / 50, 12, 8);

  assert.ok(body.getPosition().y >= 1.09,
    "fast body tunneled through terrain: y=" + body.getPosition().y);
});

test("terrain collision fixtures are two-sided solid rectangles", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  terrain.rebuildPhysics();

  let fixtureCount = 0;
  for (let fixture = terrain.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
    fixtureCount++;
    assert.equal(fixture.isSensor(), false);
  }
  assert.ok(fixtureCount > 0);
  assert.ok(fixtureCount < terrain.rows,
    "identical solid row runs should merge vertically");
});


test("disconnected terrain islands remain static after the collision rebuild", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  const cutColumn = Math.floor(5 / terrain.cellSize);
  for (let y = 0; y < terrain.rows; y++) {
    terrain.mask[terrain.index(cutColumn, y)] = 0;
  }
  terrain.rebuildPhysics();

  const left = terrain.body.getFixtureList();
  assert.ok(left, "left terrain island should retain collision fixtures");
  let fixtures = 0;
  let hasLeft = false;
  let hasRight = false;
  for (let fixture = terrain.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
    fixtures++;
    const bounds = fixture.getAABB(0);
    if (bounds.lowerBound.x < 5) hasLeft = true;
    if (bounds.upperBound.x > 5) hasRight = true;
  }
  assert.ok(fixtures >= 2);
  assert.equal(hasLeft, true);
  assert.equal(hasRight, true);
  assert.equal(terrain.body.isStatic(), true,
    "disconnected terrain remains attached to the static terrain body");
  assert.equal(terrain.isSolid(cutColumn, 10), false);
});


test("terrain generates a dirt cap over a blast-resistant rock foundation", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  const x = Math.floor(5 / terrain.cellSize);
  const dirtY = Math.floor((0.5 - terrain.originY) / terrain.cellSize);
  const rockY = Math.floor((-0.5 - terrain.originY) / terrain.cellSize);
  assert.equal(terrain.materialAt(x, dirtY), "dirt");
  assert.equal(terrain.materialAt(x, rockY), "rock");
  assert.equal(terrain.materialAt(x, terrain.rows - 1), null);
});

test("rock resists blast carving more than dirt", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  const x = Math.floor(5 / terrain.cellSize);
  const dirtY = Math.floor((0.5 - terrain.originY) / terrain.cellSize);
  const rockY = Math.floor((-0.5 - terrain.originY) / terrain.cellSize);
  const removed = terrain.carveCircle(5, 0.2, 0.8);
  assert.ok(removed > 0);
  assert.equal(terrain.isSolid(x, dirtY), false, "dirt inside the blast should be removed");
  assert.equal(terrain.isSolid(x, rockY), true, "rock outside its reduced carve radius should remain");
});

test("terrain collision fixtures preserve material-specific friction", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.1, -1, Array(11).fill(1)
  );
  terrain.rebuildPhysics();
  const frictions = new Set();
  for (let fixture = terrain.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
    frictions.add(fixture.getFriction());
  }
  assert.ok(frictions.has(0.95), "dirt should retain higher friction");
  assert.ok(frictions.has(0.78), "rock should have its own friction");
});

test("seeded cave systems carve connected chambers and surface entrances", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 20, 12, 0.1, -6, Array(21).fill(6)
  );
  let state = 12345;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  terrain.carveCaveSystem(random, 1);

  const isSolidAt = (x, y) => terrain.isSolid(
    Math.floor(x / terrain.cellSize),
    Math.floor((y - terrain.originY) / terrain.cellSize)
  );
  assert.equal(isSolidAt(10, 1.4), false,
    "the cave chamber center should be open");
  assert.equal(isSolidAt(terrain.surfaceAt(10), 6.2), false,
    "the terrain surface above the chamber should remain open");
  assert.ok(terrain.mask.some(value => value === 0),
    "cave carving should remove solid terrain cells");
});
