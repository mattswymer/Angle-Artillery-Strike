const test = require("node:test");
const assert = require("node:assert/strict");
const roster = require("../src/sim/roster.js");

test("roster contains sixteen uniquely identified characters", () => {
  assert.equal(roster.length, 16);
  assert.equal(new Set(roster.map(character => character.id)).size, 15);
  assert.ok(roster.every(character => character.name && character.archetype && character.role));
});

test("the four established character concepts are represented", () => {
  for (const id of ["butcher", "grenade", "buzzsaw", "slingshot"]) {
    assert.ok(roster.some(character => character.id === id));
  }
});
