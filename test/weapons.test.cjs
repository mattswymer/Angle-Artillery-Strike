const test = require("node:test");
const assert = require("node:assert/strict");
const Weapons = require("../src/sim/weapons.js");
const Roster = require("../src/sim/roster.js");

test("all sixteen roster characters have exactly one distinct special", () => {
  assert.equal(Roster.length, 16);
  assert.equal(Object.keys(Weapons.SPECIALS).length, 16);
  assert.deepEqual(new Set(Roster.map(c => c.id)), new Set(Object.keys(Weapons.SPECIALS)));
  assert.equal(new Set(Roster.map(c => c.special)).size, 16);
  for (const character of Roster) {
    const special = Weapons.specialFor(character.id);
    assert.ok(special.name);
    assert.ok(special.behavior);
    assert.equal(special.cooldown, 2);
  }
});

test("damage budgets stay within the intended tactical envelope", () => {
  const budgets = Object.fromEntries(Object.entries(Weapons.SPECIALS).map(([id, special]) => [id, Weapons.damageBudget(special)]));
  assert.equal(budgets.torch, 25);
  assert.equal(budgets.grenade, 25);
  assert.equal(budgets.tank, 25);
  assert.equal(budgets.atlas, 0);
  assert.equal(budgets.viper, 100);
  assert.equal(budgets.sprocket, 50);
  assert.equal(budgets.flint, 20);
  assert.equal(budgets.quarry, 51);
  assert.equal(budgets.slingshot, 30);
  assert.equal(budgets.mortar, 50);
  assert.equal(budgets.ricochet, 0);
  assert.equal(budgets.eraser, 0);
  assert.ok(budgets.sprocket <= Weapons.BASE_HEALTH * 0.5);
  assert.ok(budgets.mortar <= Weapons.BASE_HEALTH * 0.5);
  assert.ok(budgets.quarry <= Weapons.BASE_HEALTH * 0.51);
});

test("scatter shot uses five collinear shots with staggered power around aim", () => {
  assert.deepEqual(Weapons.scatterPowers(70), [60, 65, 70, 75, 80]);
  assert.deepEqual(Weapons.scatterPowers(10), [10, 10, 10, 15, 20]);
  assert.deepEqual(Weapons.scatterPowers(100), [90, 95, 100, 100, 100]);
});

test("special cooldown enforces special, normal, normal, special", () => {
  const state = Weapons.createState("butcher");
  assert.equal(Weapons.useAttack(state, "special"), true);
  assert.equal(Weapons.canUseSpecial(state), false);
  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 2);
  assert.equal(Weapons.useAttack(state, "normal"), true);
  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 1);
  assert.equal(Weapons.useAttack(state, "normal"), true);
  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 0);
  assert.equal(Weapons.canUseSpecial(state), true);
});

test("cooldown is independent per character and unknown characters cannot use specials", () => {
  const butcher = Weapons.createState("butcher");
  const rook = Weapons.createState("rook");
  assert.equal(Weapons.useAttack(butcher, "special"), true);
  assert.equal(Weapons.canUseSpecial(rook), false);
  assert.equal(Weapons.specialFor("unknown"), null);
  assert.equal(Weapons.canUseSpecial(Weapons.createState("unknown")), false);
});

test("normal attacks do not consume special cooldown; invalid attack types are rejected", () => {
  const state = Weapons.createState("butcher");
  assert.equal(Weapons.useAttack(state, "normal"), true);
  assert.equal(state.specialCooldown, 0);
  assert.equal(Weapons.useAttack(state, "ultimate"), false);
  assert.equal(state.attacksUsed, 1);
});

test("only currently integrated special behaviors can be selected", () => {
  for (const id of ["butcher", "buzzsaw", "grenade", "quarry"]) {
    assert.equal(Weapons.isImplemented(id), true);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), true);
  }
  for (const id of ["rook", "torch", "fuse", "tank", "atlas", "viper", "sprocket", "flint", "slingshot", "mortar", "ricochet", "eraser"]) {
    assert.equal(Weapons.isImplemented(id), false);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), false);
  }
});
