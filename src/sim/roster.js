(function (root, factory) {
  const roster = factory();
  if (typeof module === "object" && module.exports) module.exports = roster;
  if (root) root.CharacterRoster = roster;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return Object.freeze([
    { id: "butcher", name: "Butcher", archetype: "terrain", role: "Terrain cutter", special: "Saw" },
    { id: "grenade", name: "Grenade", archetype: "demolition", role: "Explosives", special: "Cluster blast" },
    { id: "buzzsaw", name: "Buzzsaw", archetype: "terrain", role: "Area control", special: "Ricocheting saw" },
    { id: "slingshot", name: "Slingshot", archetype: "precision", role: "Heavy direct damage", special: "High-impact shot" },
    { id: "flint", name: "Flint", archetype: "artillery", role: "Long-range shots", special: "Mortar burst" },
    { id: "rook", name: "Rook", archetype: "defense", role: "Durability", special: "Fortify" },
    { id: "fuse", name: "Fuse", archetype: "demolition", role: "Blast specialist", special: "Delayed charge" },
    { id: "tank", name: "Tank", archetype: "defense", role: "Heavy hitter", special: "Bunker buster" },
    { id: "ricochet", name: "Ricochet", archetype: "precision", role: "Trick shots", special: "Bank shot" },
    { id: "quarry", name: "Quarry", archetype: "terrain", role: "Terrain control", special: "Ground breaker" },
    { id: "torch", name: "Torch", archetype: "area", role: "Area denial", special: "Fire burst" },
    { id: "mortar", name: "Mortar", archetype: "artillery", role: "Indirect fire", special: "Heavy mortar" },
    { id: "viper", name: "Viper", archetype: "precision", role: "Accurate attacks", special: "Piercing shot" },
    { id: "atlas", name: "Atlas", archetype: "defense", role: "Steady all-rounder", special: "Shockwave" },
    { id: "sprocket", name: "Sprocket", archetype: "area", role: "Unpredictable attacks", special: "Scatter shot" }
  ]);
});
