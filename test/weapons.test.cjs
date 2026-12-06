const test = require("node:test");
const assert = require("node:assert/strict");
const Weapons = require("../src/sim/weapons.js");

test("all fifteen roster characters have a named special behavior", () => {
  assert.equal(Object.keys(Weapons.SPECIALS).length, 15);
  for (const [id, special] of Object.entries(Weapons.SPECIALS)) {
    assert.ok(special.name, id + " has a special name");
    assert.ok(special.behavior, id + " has a behavior identifier");
    assert.equal(special.cooldown, 2);
  }
});

test("normal attacks do not consume the special cooldown", () => {
  const state = Weapons.createState("butcher");
  assert.equal(Weapons.useAttack(state, "normal"), true);
  assert.equal(state.specialCooldown, 0);
  assert.equal(Weapons.canUseSpecial(state), true);
});

test("special cooldown enforces special, normal, normal, special", () => {
  const state = Weapons.createState("butcher");
  assert.equal(Weapons.useAttack(state, "special"), true);
  assert.equal(Weapons.canUseSpecial(state), false);
  assert.equal(Weapons.useAttack(state, "special"), false);

  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 2);
  assert.equal(Weapons.canUseSpecial(state), false);
  assert.equal(Weapons.useAttack(state, "normal"), true);

  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 1);
  assert.equal(Weapons.useAttack(state, "normal"), true);

  Weapons.completeTurn(state);
  assert.equal(state.specialCooldown, 0);
  assert.equal(Weapons.canUseSpecial(state), true);
  assert.equal(Weapons.useAttack(state, "special"), true);
  assert.equal(state.specialsUsed, 2);
});

test("cooldown is independent for each character", () => {
  const butcher = Weapons.createState("butcher");
  const slingshot = Weapons.createState("slingshot");
  Weapons.useAttack(butcher, "special");
  assert.equal(Weapons.canUseSpecial(butcher), false);
  assert.equal(Weapons.canUseSpecial(slingshot), true);
});

test("unknown characters cannot use a special", () => {
  const state = Weapons.createState("unknown");
  assert.equal(Weapons.specialFor("unknown"), null);
  assert.equal(Weapons.canUseSpecial(state), false);
  assert.equal(Weapons.useAttack(state, "special"), false);
});

test("invalid attack types are rejected without changing state", () => {
  const state = Weapons.createState("grenade");
  assert.equal(Weapons.useAttack(state, "ultimate"), false);
  assert.equal(state.attacksUsed, 0);
});

test("only specials with implemented simulation behavior can be selected", () => {
  for (const id of ["butcher", "grenade", "buzzsaw", "slingshot"]) {
    assert.equal(Weapons.isImplemented(id), true);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), true);
  }
  for (const id of ["flint", "rook", "fuse", "tank", "ricochet", "quarry", "torch", "mortar", "viper", "atlas", "sprocket"]) {
    assert.equal(Weapons.isImplemented(id), false);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), false);
  }
});
