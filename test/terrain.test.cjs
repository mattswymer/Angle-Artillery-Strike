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


test("reference-height surface lookup finds the nearest cave floor even when the reference is below it", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const width = 10, height = 5, cellSize = 0.1, originY = -1;
  const columns = Math.ceil(width / cellSize), rows = Math.ceil(height / cellSize);
  const mask = new Uint8Array(columns * rows).fill(1);
  const caveColumn = Math.floor(5 / cellSize);
  for (let y = 16; y <= 22; y++) mask[y * columns + caveColumn] = 0;
  const terrain = new TerrainSystem(
    Planck, world, width, height, cellSize, originY, Array(11).fill(1), mask
  );
  assert.ok(Math.abs(terrain.surfaceAt(5, 0.45) - 0.6) < 0.051,
    "recovery should select the exposed cave floor rather than the upper surface");
});

test("initial terrain edges vary by height to form irregular island cliffs", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const width = 10, height = 5, cellSize = 0.1, originY = -1;
  const columns = Math.ceil(width / cellSize), rows = Math.ceil(height / cellSize);
  const mask = new Uint8Array(columns * rows).fill(1);
  const terrain = new TerrainSystem(
    Planck, world, width, height, cellSize, originY, Array(11).fill(1), mask
  );
  const leftEdges = [10, 25, 40].map(row => {
    for (let x = 0; x < columns; x++) if (terrain.isSolid(x, row)) return x;
    return -1;
  });
  assert.ok(new Set(leftEdges).size > 1,
    "the island cliff should not be a perfectly straight vertical wall");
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
  const random = () => 0.5;
  const solidBefore = terrain.mask.reduce((total, value) => total + value, 0);
  terrain.carveCaveSystem(random, 1);
  const solidAfter = terrain.mask.reduce((total, value) => total + value, 0);
  assert.ok(solidAfter < solidBefore,
    "cave carving should remove solid terrain cells");
  assert.ok(solidBefore - solidAfter > 100,
    "a cave should create a chamber and tunnel, not a tiny surface nick");
});


test("local surface lookup finds a cave floor below the upper terrain profile", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 20, 12, 0.1, -6, Array(21).fill(6)
  );
  const column = Math.floor(10 / terrain.cellSize);
  // Carve a chamber above a solid shelf, leaving the original upper
  // surface profile intact to model a character inside a cavern.
  const floorTopRow = Math.floor((2.5 - terrain.originY) / terrain.cellSize) - 1;
  for (let y = floorTopRow + 1; y < terrain.rows; y++) {
    terrain.mask[terrain.index(column, y)] = 0;
  }
  for (let y = floorTopRow - 5; y <= floorTopRow; y++) {
    terrain.mask[terrain.index(column, y)] = 1;
  }
  const localFloor = terrain.surfaceAt(10, 3.5);
  assert.ok(localFloor > 2.2 && localFloor < 2.7,
    "a character inside a cavern should recover on the shelf below it");
  assert.ok(terrain.surfaceAt(10) > 5.5,
    "ordinary surface lookup should continue to return the upper landscape");
});

test("seeded cave carving preserves a continuous lower foundation across varied maps", () => {
  const LandscapeGenerator = require("../src/sim/landscape-generator.js");
  function seeded(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  for (let seed = 1; seed <= 32; seed++) {
    const random = seeded(seed * 104729);
    const surface = LandscapeGenerator.generate(random, 211, 1.8, 12.8);
    const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
    const terrain = new TerrainSystem(
      Planck, world, 42, 15, 0.1, -7.5, surface
    );
    const before = terrain.mask.reduce((sum, value) => sum + value, 0);
    terrain.carveCaveSystem(random, 3);
    const after = terrain.mask.reduce((sum, value) => sum + value, 0);

    assert.ok(after < before,
      "seed " + seed + " should carve actual cave space");
    assert.ok(after > before * 0.65,
      "seed " + seed + " should retain most of the terrain mass");

    const foundationRows = Math.ceil(1.25 / terrain.cellSize);
    for (let x = 0; x < terrain.columns; x++) {
      for (let y = 0; y < foundationRows; y++) {
        assert.equal(terrain.isSolid(x, y), true,
          "seed " + seed + " should preserve the lower foundation at column " + x);
      }
    }
  }
});

test("reference-height surface lookup finds cave floors across varied cave seeds", () => {
  function seeded(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  for (let seed = 1; seed <= 24; seed++) {
    const random = seeded(seed * 65537);
    const geometryRandom = seeded(seed * 65537);
    const surface = Array(211).fill(7);
    const centerX = 7 + geometryRandom() * (42 - 14);
    const depth = 2 + geometryRandom() * 5.2;
    const chamberY = Math.max(-7.5 + 5, 7 - depth);
    const chamberRadiusX = 3 + geometryRandom() * 3.2;
    const chamberRadiusY = 1.6 + geometryRandom() * 1.5;
    const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
    const terrain = new TerrainSystem(
      Planck, world, 42, 15, 0.1, -7.5, surface
    );

    terrain.carveCaveSystem(random, 3);
    const referenceY = chamberY - chamberRadiusY + 0.3;
    const floorY = terrain.surfaceAt(centerX, referenceY);
    const column = Math.floor(centerX / terrain.cellSize);
    const surfaceRow = Math.round((floorY - terrain.originY) / terrain.cellSize);
    const floorRow = surfaceRow - 1;

    assert.ok(floorY <= referenceY + 0.05,
      "seed " + seed + " should find a floor below the cave reference point");
    assert.ok(floorY > terrain.originY + 0.5,
      "seed " + seed + " should find an interior cave floor, not the world bottom");
    assert.equal(terrain.isSolid(column, floorRow), true,
      "seed " + seed + " should resolve onto solid ground");
    assert.equal(terrain.isSolid(column, surfaceRow), false,
      "seed " + seed + " should resolve to an exposed floor surface");
  }
});


test("swept-line terrain carving removes a continuous narrow path", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const terrain = new TerrainSystem(
    Planck, world, 10, 5, 0.05, -1, Array(21).fill(1)
  );
  const before = terrain.mask.reduce((sum, value) => sum + value, 0);
  const removed = terrain.carveLine(3, 0.25, 7, 0.25, 0.16, true);
  const after = terrain.mask.reduce((sum, value) => sum + value, 0);
  assert.ok(removed > 0, "the saw path should remove terrain");
  assert.equal(before - after, removed);
  for (const x of [3.5, 4.5, 5.5, 6.5]) {
    const column = Math.floor(x / terrain.cellSize);
    const row = Math.floor((0.25 - terrain.originY) / terrain.cellSize);
    assert.equal(terrain.isSolid(column, row), false,
      "the swept path should remain continuous near x=" + x);
  }
  assert.ok(terrain.isSolid(Math.floor(5 / terrain.cellSize),
    Math.floor((0.8 - terrain.originY) / terrain.cellSize)),
    "terrain outside the narrow cut should remain intact");
});
