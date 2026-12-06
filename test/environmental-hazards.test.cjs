"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const planck = require("planck");
const Hazards = require("../src/sim/environmental-hazards.js");

test("barrel spawn selection finds three safe, separated ground locations among eight combatants", () => {
  const random = (() => {
    let state = 481516;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  })();
  const xs = [1.5, 4, 6.5, 9, 15, 17.5, 20, 22];
  const combatants = xs.map(x => ({
    body: { getPosition: () => ({ x, y: 4.2 }) }
  }));
  const positions = Hazards.selectSpawnPositions(random, () => 3.8, combatants, 24, 3);
  assert.equal(positions.length, 3);
  for (const position of positions) {
    assert.ok(position.x >= 1.25 && position.x <= 22.75);
    assert.ok(combatants.every(character => {
      const p = character.body.getPosition();
      return Math.hypot(p.x - position.x, p.y - position.y) >= 1.15;
    }));
  }
  assert.ok(positions.every((position, index) =>
    positions.slice(index + 1).every(other => Math.abs(position.x - other.x) >= 1.8)
  ));
});


test("barrel placement skips unsupported ground such as cave entrances", () => {
  const positions = Hazards.selectSpawnPositions(
    () => 0.5, () => 3.8, [], 24, 3, x => x > 12
  );
  assert.equal(positions.length, 3);
  assert.ok(positions.every(position => position.x > 12));
});

test("explosive barrels create solid, identifiable world fixtures", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const barrel = hazards.add(4, 2);
  assert.equal(hazards.count, 1);
  assert.equal(hazards.barrelCount, 1);
  assert.equal(barrel.body.getType(), "static");
  assert.equal(barrel.body.getUserData().hazardType, "explosive-barrel");
  assert.equal(barrel.body.getFixtureList().getUserData().hazardId, barrel.id);
});

test("a direct hit consumes a barrel exactly once", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const barrel = hazards.add(4, 2);
  assert.deepEqual(hazards.trigger(barrel.id), { id: barrel.id, x: 4, y: 2, hazardType: "explosive-barrel" });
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

test("landmines are identifiable sensor fixtures and trigger near living combatants", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const mine = hazards.addMine(4, 2);
  assert.equal(mine.body.getUserData().hazardType, "landmine");
  assert.equal(mine.body.getFixtureList().isSensor(), true);
  assert.equal(hazards.mineCount, 1);
  const distant = { eliminated: false, body: { getPosition: () => ({ x: 6, y: 2 }) } };
  assert.equal(hazards.triggerNearby([distant]), null);
  const nearby = { eliminated: false, body: { getPosition: () => ({ x: 4.5, y: 2 }) } };
  const triggered = hazards.triggerNearby([distant, nearby]);
  assert.equal(triggered.id, mine.id);
  assert.equal(triggered.hazardType, "landmine");
  assert.equal(triggered.triggeredBy, nearby);
  assert.equal(hazards.mineCount, 0);
  assert.equal(hazards.triggerNearby([nearby]), null);
});

test("landmines join blast chains and are consumed exactly once", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, 0) });
  const hazards = Hazards.create(planck, world);
  const mine = hazards.addMine(2, 0);
  hazards.add(8, 0);
  const chain = hazards.triggerWithin({ x: 0, y: 0 }, 1.85);
  assert.equal(chain.length, 1);
  assert.equal(chain[0].hazardType, "landmine");
  assert.equal(chain[0].id, mine.id);
  assert.equal(hazards.count, 1);
});

test("mine spawn selection avoids combatants and existing barrel positions", () => {
  const occupied = [{ x: 5, y: 3.8 }];
  const positions = Hazards.selectSpawnPositions(
    () => 0.5, () => 3.8, [], 24, 3, () => true, occupied
  );
  assert.equal(positions.length, 3);
  assert.ok(positions.every(position => Math.abs(position.x - 5) >= 1.25));
});

test("fire damages only the active character once per turn and persists", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  hazards.addFire(4, 2);
  const nearby = { eliminated: false, body: { getPosition: () => ({ x: 4.5, y: 2 }) } };
  const distant = { eliminated: false, body: { getPosition: () => ({ x: 8, y: 2 }) } };
  assert.equal(hazards.fireCount, 1);
  assert.deepEqual(hazards.tickFire(nearby, 1).map(e => e.character), [nearby]);
  assert.equal(hazards.tickFire(nearby, 1).length, 0, "no repeat damage during the same turn");
  assert.deepEqual(hazards.tickFire(distant, 1), [], "inactive combatants take no damage");
  assert.deepEqual(hazards.tickFire(nearby, 2).map(e => e.character), [nearby], "fire damages again on the next turn");
  assert.equal(hazards.fireCount, 1, "fire remains active for the match");
});

test("fire patches do not count as explosive hazards", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, 0) });
  const hazards = Hazards.create(planck, world);
  hazards.add(2, 0);
  hazards.addFire(4, 0);
  assert.equal(hazards.count, 1);
  assert.equal(hazards.fireCount, 1);
});

test("hazard script parses as a browser script", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  assert.doesNotThrow(() => new vm.Script(
    fs.readFileSync(require.resolve("../src/sim/environmental-hazards.js"), "utf8")
  ));
});


test("a newly placed mine does not detonate until a combatant leaves and re-enters its trigger radius", () => {
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const hazards = Hazards.create(planck, world);
  const owner = { eliminated: false, body: { getPosition: () => ({ x: 4, y: 2 }) } };
  const mine = hazards.addMine(4.2, 2, owner);
  const enemy = { eliminated: false, body: { getPosition: () => ({ x: 4.5, y: 2 }) } };
  assert.equal(hazards.triggerNearby([owner, enemy]), null, "nearby enemy must not trigger on placement");
  owner.body.getPosition = () => ({ x: 7, y: 2 });
  enemy.body.getPosition = () => ({ x: 7, y: 2 });
  assert.equal(hazards.triggerNearby([owner, enemy]), null, "mine arms only after owner clears it");
  enemy.body.getPosition = () => ({ x: 4.5, y: 2 });
  const triggered = hazards.triggerNearby([owner, enemy]);
  assert.equal(triggered.id, mine.id);
  assert.equal(triggered.triggeredBy, enemy);
});
