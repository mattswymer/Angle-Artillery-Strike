"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DIRECT_DAMAGE, MAX_SPLASH_DAMAGE, damageForHit, segmentCircleFraction, segmentCapsuleFraction, resolveMatchOutcome, recordDamage, recordElimination } = require("../src/sim/combat-rules.js");

test("match outcome distinguishes ongoing, wins, and simultaneous elimination", () => {
  assert.equal(resolveMatchOutcome(true, true), null);
  assert.equal(resolveMatchOutcome(true, false), "Blue wins");
  assert.equal(resolveMatchOutcome(false, true), "Red wins");
  assert.equal(resolveMatchOutcome(false, false), "Draw");
});

test("direct hits use the requested head, body, and leg damage", () => {
  assert.deepEqual(DIRECT_DAMAGE, { head: 50, chest: 40, legs: 30 });
  assert.equal(damageForHit({ direct: true, location: "head", distance: 2, blastRadius: 2.6 }), 50);
  assert.equal(damageForHit({ direct: true, location: "chest" }), 40);
  assert.equal(damageForHit({ direct: true, location: "legs" }), 30);
});

test("splash damage falls from 29 at the blast center to 1 at its edge", () => {
  assert.equal(MAX_SPLASH_DAMAGE, 29);
  assert.equal(damageForHit({ distance: 0, blastRadius: 2.6 }), 29);
  assert.equal(damageForHit({ distance: 1.3, blastRadius: 2.6 }), 15);
  assert.equal(damageForHit({ distance: 2.599, blastRadius: 2.6 }), 1);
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

test("swept head hit detection finds a head crossed between physics frames", () => {
  const start = { x: 0, y: 1.2 };
  const end = { x: 2, y: 1.2 };
  const head = { x: 1, y: 1.2 };
  const fraction = segmentCircleFraction(start, end, head, 0.24);
  assert.ok(fraction !== null);
  assert.ok(Math.abs(fraction - 0.38) < 1e-9);
});

test("swept capsule hit detection covers the neck gap above the active collider", () => {
  const start = { x: 0, y: 1.08 };
  const end = { x: 2, y: 1.08 };
  const neckBottom = { x: 1, y: 1.045 };
  const neckTop = { x: 1, y: 1.39 };
  const fraction = segmentCapsuleFraction(
    start, end, neckBottom, neckTop, 0.14
  );
  assert.ok(fraction !== null, "a projectile crossing the neck gap should register");
  assert.ok(fraction > 0.4 && fraction < 0.5,
    "impact should be reported near the first edge of the capsule");
});

test("swept capsule hit detection rejects shots passing beside the neck", () => {
  assert.equal(
    require("../src/sim/combat-rules.js").segmentCapsuleFraction(
      { x: 0, y: 1.6 }, { x: 2, y: 1.6 },
      { x: 1, y: 1.045 }, { x: 1, y: 1.39 }, 0.14
    ),
    null
  );
});

test("swept head hit detection ignores shots that miss the head", () => {
  assert.equal(segmentCircleFraction(
    { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, 0.24
  ), null);
});
