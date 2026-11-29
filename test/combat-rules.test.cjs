"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit, recordDamage, recordElimination } = require("../src/sim/combat-rules.js");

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

test("damage and elimination credit go to the opposing attacker only", () => {
  const attacker = { team: 0, damageDealt: 0, eliminations: 0 };
  const enemy = { team: 1 };
  const teammate = { team: 0 };
  assert.equal(recordDamage(attacker, enemy, 42), true);
  assert.equal(recordDamage(attacker, teammate, 25), false);
  assert.equal(recordDamage(attacker, attacker, 25), false);
  assert.equal(recordElimination(attacker, enemy), true);
  assert.equal(recordElimination(attacker, teammate), false);
  assert.equal(attacker.damageDealt, 42);
  assert.equal(attacker.eliminations, 1);
});
