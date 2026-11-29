"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const planck = require("planck");
const Hazards = require("../src/sim/environmental-hazards.js");

test("explosive barrels create solid, identifiable world fixtures", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const barrel = hazards.add(4, 2);
  assert.equal(hazards.count, 1);
  assert.equal(barrel.body.getType(), "static");
  assert.equal(barrel.body.getUserData().hazardType, "explosive-barrel");
  assert.equal(barrel.body.getFixtureList().getUserData().hazardId, barrel.id);
});

test("a direct hit consumes a barrel exactly once", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const barrel = hazards.add(4, 2);
  assert.deepEqual(hazards.trigger(barrel.id), { id: barrel.id, x: 4, y: 2 });
  assert.equal(hazards.trigger(barrel.id), null);
  assert.equal(hazards.count, 0);
});

test("blast radius triggers nearby barrels but leaves distant barrels intact", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  hazards.add(1, 0);
  hazards.add(2, 0);
  hazards.add(6, 0);
  const triggered = hazards.triggerWithin({ x: 0, y: 0 }, 1.5);
  assert.deepEqual(triggered.map(p => p.x), [1]);
  assert.equal(hazards.count, 2, "the two barrels outside the blast should remain");
  assert.equal(hazards.triggerWithin({ x: 0, y: 0 }, 1.5).length, 0);
});

test("hazard script parses as a browser script", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  assert.doesNotThrow(() => new vm.Script(
    fs.readFileSync(require.resolve("../src/sim/environmental-hazards.js"), "utf8")
  ));
});
