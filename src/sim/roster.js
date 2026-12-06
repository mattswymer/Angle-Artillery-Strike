(function (root, factory) {
  const roster = factory();
  if (typeof module === "object" && module.exports) module.exports = roster;
  if (root) root.CharacterRoster = roster;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return Object.freeze([
    { id: "butcher", name: "Butcher", archetype: "terrain", role: "Terrain cutter", special: "Saw" },
    { id: "rook", name: "Rook", archetype: "defense", role: "Durability", special: "Fortify" },
    { id: "torch", name: "Torch", archetype: "area", role: "Close-range area damage", special: "Flamethrower" },
    { id: "grenade", name: "Grenade", archetype: "demolition", role: "Large blast radius", special: "Grenade" },
    { id: "fuse", name: "Fuse", archetype: "demolition", role: "Trap specialist", special: "Mine" },
    { id: "tank", name: "Tank", archetype: "demolition", role: "Terrain penetration", special: "Bunker Buster" },
    { id: "buzzsaw", name: "Buzzsaw", archetype: "precision", role: "Ricochet shots", special: "Ricochet" },
    { id: "atlas", name: "Atlas", archetype: "defense", role: "Knockback control", special: "Shockwave" },
    { id: "viper", name: "Viper", archetype: "precision", role: "Precision damage", special: "Sniper" },
    { id: "sprocket", name: "Sprocket", archetype: "artillery", role: "Variable-range spread", special: "Scatter Shot" },
    { id: "flint", name: "Flint", archetype: "precision", role: "Guided projectile", special: "Homing Shot" },
    { id: "quarry", name: "Quarry", archetype: "demolition", role: "Multi-bomblet attack", special: "Cluster" },
    { id: "slingshot", name: "Slingshot", archetype: "area", role: "Close-range cone", special: "Shotgun" },
    { id: "mortar", name: "Mortar", archetype: "precision", role: "Rapid straight-line fire", special: "Machine Gun" },
    { id: "ricochet", name: "Ricochet", archetype: "defense", role: "Ranged knockback", special: "Blastwave" },
    { id: "eraser", name: "Eraser", archetype: "terrain", role: "Precision terrain removal", special: "Disintegration Ray" }
  ]);
});
