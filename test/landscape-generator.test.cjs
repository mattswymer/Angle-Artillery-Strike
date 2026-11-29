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
