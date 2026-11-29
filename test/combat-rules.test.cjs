"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit } = require("../src/sim/combat-rules.js");

test("all direct hit locations use increased provisional damage", () => {
  assert.deepEqual(DIRECT_DAMAGE, { head: 56, chest: 42, legs: 28 });
  assert.ok(DIRECT_DAMAGE.head > 40);
  assert.ok(DIRECT_DAMAGE.chest > 30);
  assert.ok(DIRECT_DAMAGE.legs > 20);
  assert.equal(damageForHit({ direct: true, location: "head", distance: 2, blastRadius: 2.6 }), 56);
  assert.equal(damageForHit({ direct: true, location: "chest" }), 42);
  assert.equal(damageForHit({ direct: true, location: "legs" }), 28);
});

test("splash damage is increased and falls off with distance", () => {
  assert.equal(MAX_SPLASH_DAMAGE, 25);
  assert.equal(damageForHit({ distance: 0, blastRadius: 2.6 }), 25);
  assert.equal(damageForHit({ distance: 1.3, blastRadius: 2.6 }), 13);
  assert.equal(damageForHit({ distance: 2.6, blastRadius: 2.6 }), 0);
  assert.equal(damageForHit({ distance: 3, blastRadius: 2.6 }), 0);
});
