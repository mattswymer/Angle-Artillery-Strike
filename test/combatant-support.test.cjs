"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Planck = require("planck");
const ActiveCharacter = require("../src/sim/active-character.js");
const CharacterRig = require("../src/character-rig.js").create(Planck);
const Combatant = require("../src/sim/combatant.js");

function makeCombatant(world) {
  return Combatant.create(Planck, world, CharacterRig, {
    ActiveCharacter,
    x: 20,
    heightAt: () => 0,
    terrainAngleAt: () => 0,
    worldWidth: 84
  });
}

function makeTaggedBody(world, x, y, team, number) {
  const body = world.createDynamicBody({
    position: Planck.Vec2(x, y),
    userData: { kind: "character", team, number, part: "torso" }
  });
  body.createFixture({ shape: new Planck.Circle(0.35), density: 1 });
  return body;
}

test("a settled ragdoll recognizes another combatant directly beneath it as temporary support", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const actor = makeCombatant(world);
  const upper = makeTaggedBody(world, 4, 2, 0, 1);
  makeTaggedBody(world, 4, 1.5, 1, 1);
  actor.rig = { bodies: [upper] };
  world.step(1 / 60);
  assert.equal(actor.hasOtherCharacterSupport(), true);
});

test("side-by-side character contact is not treated as support", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, 0) });
  const actor = makeCombatant(world);
  const upper = makeTaggedBody(world, 4, 2, 0, 1);
  makeTaggedBody(world, 4.5, 2, 1, 1);
  actor.rig = { bodies: [upper] };
  world.step(1 / 60);
  assert.equal(actor.hasOtherCharacterSupport(), false);
});
