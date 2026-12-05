"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const LandscapeGenerator = require("../src/sim/landscape-generator.js");

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("Worms-style outline subdivision is deterministic for a seed", () => {
  const a = LandscapeGenerator.generate(seeded(12345), 421);
  const b = LandscapeGenerator.generate(seeded(12345), 421);
  assert.deepEqual(a, b);
});

test("outline subdivision produces a bounded, varied, continuous surface", () => {
  const heights = LandscapeGenerator.generate(seeded(9876), 421, 1.8, 10.8);
  assert.equal(heights.length, 421);
  assert.ok(heights.every(height => height >= 1.8 && height <= 10.8));
  assert.ok(Math.max(...heights) - Math.min(...heights) > 2.2);
  const largestStep = Math.max(...heights.slice(1).map((height, index) => Math.abs(height - heights[index])));
  assert.ok(largestStep < 1.2, "surface should avoid needle-like cliffs");
});

test("different seeds produce different landscape outlines", () => {
  const a = LandscapeGenerator.generate(seeded(10), 421);
  const b = LandscapeGenerator.generate(seeded(11), 421);
  assert.notDeepEqual(a, b);
});


test("2D noise mask is deterministic and contains open pockets below the surface", () => {
  const surface = Array(121).fill(24);
  const options = {
    columns: 120, rows: 80, cellSize: 0.25, originY: 0,
    surfaceHeights: surface, width: 30, seed: 123456, style: "open"
  };
  const a = LandscapeGenerator.generateMask(options);
  const b = LandscapeGenerator.generateMask(options);
  assert.deepEqual(a, b);
  const underground = [];
  for (let y = 74; y < 80; y++) {
    for (let x = 0; x < 120; x++) underground.push(a[y * 120 + x]);
  }
  assert.ok(underground.some(value => value === 0),
    "2D threshold noise should carve internal voids rather than only a height line");
  assert.ok(underground.some(value => value === 1),
    "the terrain should retain connected solid ground around its cavities");
});

test("a broad seed sweep keeps generated battlefields varied and traversable", () => {
  for (let seed = 1; seed <= 48; seed++) {
    const heights = LandscapeGenerator.generate(seeded(seed * 7919), 421, 1.8, 10.8);
    assert.equal(heights.length, 421, "seed " + seed + " should fill the full outline");
    assert.ok(heights.every(height => Number.isFinite(height) && height >= 1.8 && height <= 10.8),
      "seed " + seed + " should stay inside battlefield height limits");
    assert.ok(Math.max(...heights) - Math.min(...heights) > 2.2,
      "seed " + seed + " should contain meaningful elevation changes");
    let largestStep = 0;
    for (let i = 1; i < heights.length; i++) {
      largestStep = Math.max(largestStep, Math.abs(heights[i] - heights[i - 1]));
    }
    assert.ok(largestStep < 1.2,
      "seed " + seed + " should not create needle-like terrain cliffs");
  }
});
