"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Knockback = require("../src/sim/ai-knockback.js");

test("direct-hit impulse follows the live radial knockback formula", () => {
  const impulse = Knockback.estimateDirectHitImpulse({
    target: { x: 10, y: 4 },
    impact: { x: 9.5, y: 4.5 }
  });

  const distance = Math.sqrt(0.5);
  const falloff = 1 - distance / 2.6;
  assert.ok(Math.abs(impulse.x - (0.5 / distance) * 12 * falloff) < 1e-10);
  assert.ok(Math.abs(impulse.y - ((-0.5 / distance) * 12 * falloff + 0.5)) < 1e-10);
  assert.ok(Math.abs(impulse.falloff - falloff) < 1e-10);
});

test("direct-hit impulse preserves the live minimum falloff and upward bias", () => {
  const impulse = Knockback.estimateDirectHitImpulse({
    target: { x: 10, y: 4 },
    impact: { x: 0, y: 4 },
    blastRadius: 2.6
  });

  assert.equal(impulse.falloff, 0.2);
  assert.ok(Math.abs(impulse.x - 2.4) < 1e-10);
  assert.equal(impulse.y, 0.5);
});

test("edge scoring rewards only impulse directed toward a nearby lethal boundary", () => {
  const towardRight = Knockback.scoreEdgeKnockoff({
    targetX: 80, worldWidth: 84, impulse: { x: 6, y: 0 }
  });
  const towardLeft = Knockback.scoreEdgeKnockoff({
    targetX: 80, worldWidth: 84, impulse: { x: -6, y: 0 }
  });
  const centered = Knockback.scoreEdgeKnockoff({
    targetX: 42, worldWidth: 84, impulse: { x: 6, y: 0 }
  });

  assert.ok(towardRight.opportunity > 0);
  assert.equal(towardLeft.opportunity, 0);
  assert.equal(centered.opportunity, 0);
});

test("a near-vertical direct hit does not receive an invented horizontal knock-off bonus", () => {
  const impulse = Knockback.estimateDirectHitImpulse({
    target: { x: 80, y: 2 },
    impact: { x: 80, y: 2.72 }
  });
  const edge = Knockback.scoreEdgeKnockoff({
    targetX: 80, worldWidth: 84, impulse
  });

  assert.ok(Math.abs(impulse.x) < 1e-10);
  assert.equal(edge.opportunity, 0);
});

test("invalid knockback inputs are rejected", () => {
  assert.throws(() => Knockback.estimateDirectHitImpulse(), /target and impact positions are required/);
  assert.throws(() => Knockback.estimateDirectHitImpulse({
    target: { x: 1, y: 2 }, impact: { x: 0, y: 0 }, blastRadius: 0
  }), /must be positive/);
  assert.throws(() => Knockback.scoreEdgeKnockoff({
    targetX: 5, worldWidth: 10, impulse: {}
  }), /impulse.x must be finite/);
});
