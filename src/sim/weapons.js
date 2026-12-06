(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.WeaponSystem = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // These are behavior identifiers, not final balance values. The simulation
  // owns the actual physics and damage implementation for each behavior.
  const SPECIALS = Object.freeze({
    butcher:   { name: "Saw", behavior: "terrain-saw", cooldown: 2, implemented: true },
    grenade:   { name: "Cluster blast", behavior: "cluster", cooldown: 2, implemented: true },
    buzzsaw:   { name: "Ricocheting saw", behavior: "ricochet", cooldown: 2, implemented: true },
    slingshot: { name: "High-impact shot", behavior: "heavy-impact", cooldown: 2, implemented: true },
    flint:     { name: "Mortar burst", behavior: "mortar-burst", cooldown: 2 },
    rook:      { name: "Fortify", behavior: "fortify", cooldown: 2 },
    fuse:      { name: "Delayed charge", behavior: "delayed-charge", cooldown: 2 },
    tank:      { name: "Bunker buster", behavior: "bunker-buster", cooldown: 2 },
    ricochet:  { name: "Bank shot", behavior: "bank-shot", cooldown: 2 },
    quarry:    { name: "Ground breaker", behavior: "ground-breaker", cooldown: 2 },
    torch:     { name: "Fire burst", behavior: "fire-burst", cooldown: 2 },
    mortar:    { name: "Heavy mortar", behavior: "heavy-mortar", cooldown: 2 },
    viper:     { name: "Piercing shot", behavior: "piercing", cooldown: 2 },
    atlas:     { name: "Shockwave", behavior: "shockwave", cooldown: 2 },
    sprocket:  { name: "Scatter shot", behavior: "scatter", cooldown: 2 }
  });

  function specialFor(characterId) {
    return SPECIALS[characterId] || null;
  }

  function createState(characterId) {
    return {
      characterId,
      specialCooldown: 0,
      lastAttack: null,
      attacksUsed: 0,
      specialsUsed: 0
    };
  }

  function isImplemented(characterId) {
    return Boolean(SPECIALS[characterId]?.implemented);
  }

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

  // Cooldown advances only after this character completes a later turn.
  // Setting it to two therefore produces: special, normal, normal, special.
  function completeTurn(state) {
    if (!state) return 0;
    if (state.lastAttack !== "special" && state.specialCooldown > 0) {
      state.specialCooldown--;
    }
    state.lastAttack = null;
    return state.specialCooldown;
  }

  return {
    SPECIALS, specialFor, isImplemented, createState, canUseSpecial, useAttack, completeTurn
  };
});
