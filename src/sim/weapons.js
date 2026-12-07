(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.WeaponSystem = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Balance is measured against 100 base health and a normal direct-hit
  // reference of 40 chest damage. Values are intentionally conservative:
  // specials should create a tactical advantage, not guarantee a kill.
  const BASE_HEALTH = 100;
  const COOLDOWN_TURNS = 2;
  const SPECIALS = Object.freeze({
    butcher:   { name: "Saw", behavior: "terrain-saw", cooldown: COOLDOWN_TURNS, implemented: true, damage: 5, range: 12, terrain: "narrow-deep-cut" },
    rook:      { name: "Fortify", behavior: "fortify", cooldown: COOLDOWN_TURNS, implemented: true, bonusHealth: 25, bonusHealthCap: 125 },
    torch:     { name: "Flamethrower", behavior: "flamethrower", cooldown: COOLDOWN_TURNS, implemented: true, damagePerTick: 5, innerDamagePerTick: 10, innerRange: 2.7, ticks: 5, tickIntervalSeconds: 0.5, range: 5.4, coneDegrees: 55 },
    grenade:   { name: "Grenade", behavior: "grenade", cooldown: COOLDOWN_TURNS, implemented: true, damage: 40, rangeMultiplier: 0.5, blastRadiusMultiplier: 2 },
    fuse:      { name: "Mine", behavior: "mine", cooldown: COOLDOWN_TURNS, implemented: true, damage: 25, triggerRadius: 1.05 },
    tank:      { name: "Bunker Buster", behavior: "bunker-buster", cooldown: COOLDOWN_TURNS, implemented: true, damage: 25, penetrationDistance: 3.0, blastRadiusMultiplier: 2.5 },
    buzzsaw:   { name: "Ricochet", behavior: "ricochet", cooldown: COOLDOWN_TURNS, implemented: true, damage: 40, bounces: 1, speedMultiplier: 0.65, bounceSpeedRetention: 0.82 },
    atlas:     { name: "Shockwave", behavior: "shockwave", cooldown: COOLDOWN_TURNS, implemented: true, damage: 0, radius: 6.2, knockback: 15, affectsFriendly: true },
    viper:     { name: "Sniper", behavior: "sniper", cooldown: COOLDOWN_TURNS, implemented: true, headDamage: 100, torsoDamage: 50, legDamage: 25, splashDamage: 0 },
    sprocket:  { name: "Scatter Shot", behavior: "scatter", cooldown: COOLDOWN_TURNS, implemented: true, projectileCount: 5, powerOffsets: [-10, -5, 0, 5, 10], damagePerProjectile: 10, blastRadius: 2.35, knockback: 15, splashDamage: 0 },
    flint:     { name: "Homing Shot", behavior: "homing", cooldown: COOLDOWN_TURNS, implemented: true, damage: 20, turnRateDegreesPerSecond: 85, acquisitionAtApex: true, terrainBlocksLock: false },
    quarry:    { name: "Cluster", behavior: "cluster", cooldown: COOLDOWN_TURNS, implemented: true, damagePerBomblet: 28, bombletCount: 5, bounceCount: 3, blastRadius: 2.35, knockback: 9.5, splashDamage: 0 },
    slingshot: { name: "Shotgun", behavior: "shotgun", cooldown: COOLDOWN_TURNS, implemented: true, damage: 50, range: 5, coneDegrees: 40, pelletCount: 25, damagePerPellet: 2, splashDamage: 0 },
    mortar:    { name: "Machine Gun", behavior: "machine-gun", cooldown: COOLDOWN_TURNS, implemented: true, projectileCount: 5, damagePerProjectile: 10, range: 24, spreadDegrees: 0.8, splashDamage: 0 },
    ricochet:  { name: "Blastwave", behavior: "blastwave", cooldown: COOLDOWN_TURNS, implemented: true, damage: 0, radius: 4.2, knockback: 15 },
    eraser:    { name: "Disintegration Ray", behavior: "disintegration-ray", cooldown: COOLDOWN_TURNS, implemented: true, damage: 0, range: 9.0, coneDegrees: 40, terrainOnly: true }
  });

  function specialFor(characterId) { return SPECIALS[characterId] || null; }
  function createState(characterId) {
    return { characterId, specialCooldown: 0, lastAttack: null, attacksUsed: 0, specialsUsed: 0 };
  }
  function isImplemented(characterId) { return Boolean(SPECIALS[characterId]?.implemented); }
  function canUseSpecial(state) {
    return Boolean(state && isImplemented(state.characterId) && state.specialCooldown === 0);
  }
  function useAttack(state, attackType) {
    if (!state || (attackType !== "normal" && attackType !== "special")) return false;
    if (attackType === "special") {
      if (!canUseSpecial(state)) return false;
      state.specialCooldown = SPECIALS[state.characterId].cooldown;
      state.specialsUsed++;
    }
    state.lastAttack = attackType;
    state.attacksUsed++;
    return true;
  }
  function completeTurn(state) {
    if (!state) return 0;
    if (state.lastAttack !== "special" && state.specialCooldown > 0) state.specialCooldown--;
    state.lastAttack = null;
    return state.specialCooldown;
  }

  function rangeAdjustedPower(aimPower, rangeMultiplier) {
    return Number(aimPower) * Math.sqrt(Math.max(0, Number(rangeMultiplier) || 1));
  }

  function scatterPowers(aimPower) {
    const center = Math.max(10, Math.min(100, Number(aimPower) || 10));
    return [-10, -5, 0, 5, 10].map(offset => Math.max(10, Math.min(100, center + offset)));
  }

  function damageBudget(special) {
    if (!special) return 0;
    if (special.behavior === "flamethrower") return special.damagePerTick * special.ticks;
    if (special.behavior === "scatter" || special.behavior === "machine-gun") {
      return special.damagePerProjectile * special.projectileCount;
    }
    if (special.behavior === "cluster") return special.damagePerBomblet * special.bombletCount;
    if (special.behavior === "sniper") return special.headDamage;
    return special.damage || 0;
  }

  return {
    BASE_HEALTH, COOLDOWN_TURNS, SPECIALS, specialFor, createState,
    isImplemented, canUseSpecial, useAttack, completeTurn, scatterPowers, rangeAdjustedPower, damageBudget
  };
});
