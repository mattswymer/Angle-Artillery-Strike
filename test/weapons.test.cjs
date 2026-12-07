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
  assert.equal(budgets.grenade, 40);
  assert.equal(budgets.tank, 25);
  assert.equal(budgets.atlas, 0);
  assert.equal(budgets.viper, 100);
  assert.equal(budgets.sprocket, 50);
  assert.equal(budgets.flint, 20);
  assert.equal(budgets.quarry, 140);
  assert.equal(budgets.slingshot, 50);
  assert.equal(budgets.mortar, 50);
  assert.equal(budgets.buzzsaw, 40);
  assert.equal(budgets.eraser, 0);
  assert.ok(budgets.sprocket <= Weapons.BASE_HEALTH * 0.5);
  assert.ok(budgets.mortar <= Weapons.BASE_HEALTH * 0.5);
  assert.ok(Weapons.SPECIALS.quarry.damagePerBomblet < 40,
    "each cluster bomblet remains weaker than a normal direct blast");
});

test("Fortify and Bunker Buster use the revised health and damage budgets", () => {
  assert.equal(Weapons.SPECIALS.rook.bonusHealth, 25);
  assert.equal(Weapons.SPECIALS.rook.bonusHealthCap, 125);
  assert.equal(Weapons.SPECIALS.tank.damage, 25);
  assert.equal(Weapons.SPECIALS.eraser.coneDegrees, 40);
  assert.equal(Weapons.SPECIALS.eraser.range, 9.0);
  assert.equal(Weapons.SPECIALS.torch.range, 5.4);
  assert.equal(Weapons.SPECIALS.flint.turnRateDegreesPerSecond, 85);
  assert.equal(Weapons.SPECIALS.quarry.bounceCount, 3);
  assert.equal(Weapons.SPECIALS.quarry.damagePerBomblet, 28);
  assert.equal(Weapons.SPECIALS.quarry.blastRadius, 2.35);
  assert.equal(Weapons.SPECIALS.quarry.knockback, 9.5);
  assert.equal(Weapons.SPECIALS.quarry.bombletCount, 5);
  assert.equal(Weapons.SPECIALS.slingshot.coneDegrees, 40);
  assert.equal(Weapons.SPECIALS.slingshot.pelletCount, 25);
  assert.equal(Weapons.SPECIALS.slingshot.damagePerPellet, 2);
  assert.equal(Weapons.SPECIALS.butcher.range, 12);
  assert.equal(Weapons.SPECIALS.buzzsaw.behavior, "ricochet");
  assert.equal(Weapons.SPECIALS.buzzsaw.bounces, 1);
  assert.equal(Weapons.SPECIALS.buzzsaw.speedMultiplier, 0.65);
  assert.equal(Weapons.SPECIALS.atlas.radius, 6.2);
  assert.equal(Weapons.SPECIALS.tank.penetrationDistance, 3.0);
});

test("Flamethrower applies distinct close and outer damage bands", () => {
  const flame = Weapons.SPECIALS.torch;
  assert.equal(flame.innerRange, 2.7);
  assert.equal(flame.innerDamagePerTick, 10);
  assert.equal(flame.damagePerTick, 5);
  assert.equal(flame.ticks, 5);
  assert.equal(flame.tickIntervalSeconds, 0.5);
  assert.equal(flame.range, 5.4);
});

test("Shockwave and Scatter Shot use expanded impact areas", () => {
  assert.equal(Weapons.SPECIALS.atlas.radius, 6.2);
  assert.equal(Weapons.SPECIALS.sprocket.blastRadius, 2.35);
  assert.equal(Weapons.SPECIALS.sprocket.knockback, 15);
});

test("reduced projectile range uses the square-root speed multiplier", () => {
  assert.ok(Math.abs(Weapons.rangeAdjustedPower(70, 0.5) - 49.4974746831) < 1e-8);
  assert.ok(Math.abs((Weapons.rangeAdjustedPower(70, 0.5) / 70) ** 2 - 0.5) < 1e-10);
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
  assert.equal(Weapons.canUseSpecial(butcher), false);
  assert.equal(Weapons.canUseSpecial(rook), true);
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

test("all sixteen specials are available when their cooldown is clear", () => {
  for (const id of ["butcher", "buzzsaw", "grenade", "quarry"]) {
    assert.equal(Weapons.isImplemented(id), true);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), true);
  }
  for (const id of Object.keys(Weapons.SPECIALS)) {
    assert.equal(Weapons.isImplemented(id), true);
    assert.equal(Weapons.canUseSpecial(Weapons.createState(id)), true);
  }
});
