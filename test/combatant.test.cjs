"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Planck = require("planck");
const CharacterRig = require("../src/character-rig.js").create(Planck);
const ActiveCharacter = require("../src/sim/active-character.js");
const Combatant = require("../src/sim/combatant.js");

const settingsForX = () => ({
  stanceHalfWidth: 0.12, pelvisRatio: 0.95,
  bendMode: "side", highSideBend: 0.4, lowSideBend: 1,
  stepReach: 0.12, stepLookahead: 0.25,
  swingHeight: 0.12, swingDuration: 0.2,
  hipHeightBlend: 1, upperBodyTorqueScale: 0.1
});

function seeded(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function makeActor(seed = 1, options = {}) {
  const random = seeded(seed);
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const ground = world.createBody({ userData: { kind: "terrain" } });
  ground.createFixture({
    shape: new Planck.Chain([
      Planck.Vec2(8, 0), Planck.Vec2(-8, 0)
    ]),
    friction: 0.95
  });
  const actor = Combatant.create(Planck, world, CharacterRig, {
    ActiveCharacter, x: (random() - 0.5) * 4,
    heightAt: () => 0,
    terrainAngleAt: () => 0,
    settingsForX,
    collisionGroup: -1,
    team: 0, number: 1, worldWidth: 16,
    isOccupied: options.isOccupied || (() => false)
  });
  return { world, actor, random };
}

function countDynamicBodies(world) {
  let count = 0;
  for (let body = world.getBodyList(); body; body = body.getNext()) {
    if (body.isDynamic()) count++;
  }
  return count;
}

function countJoints(world) {
  let count = 0;
  for (let joint = world.getJointList(); joint; joint = joint.getNext()) count++;
  return count;
}

test("hit hands the active collider to the articulated ragdoll and preserves momentum", () => {
  const { world, actor } = makeActor(11);
  actor.body.setLinearVelocity(Planck.Vec2(1.2, 0));
  assert.equal(countDynamicBodies(world), 1);
  assert.equal(actor.enterRagdoll(Planck.Vec2(3, 5)), true);
  assert.equal(actor.mode, "ragdoll");
  assert.equal(actor.active, null);
  assert.equal(actor.rig.bodies.length, 12);
  assert.equal(countDynamicBodies(world), 12);
  assert.equal(countJoints(world), 11);
  assert.ok(actor.rig.hull.getLinearVelocity().x > 0);
  assert.ok(actor.rig.hull.getLinearVelocity().y > 0);
});

test("ragdoll body and physical limbs remain supported by the terrain", () => {
  const { world, actor } = makeActor(17);
  actor.enterRagdoll(Planck.Vec2(0, 0));
  const rig = actor.rig;
  assert.ok(rig, "hit did not create the articulated ragdoll");
  // Exercise raw rigid-body collision without allowing the recovery state
  // machine to replace the ragdoll while this contact test is running.
  for (let i = 0; i < 75; i++) world.step(1 / 50, 180, 60);
  assert.ok(rig.hull.getPosition().y > 0.15,
    "ragdoll torso passed through the terrain");
  for (const piece of rig.pieces) {
    for (let fixture = piece.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
      assert.equal(
        fixture.isSensor(),
        false,
        piece.name + " must have solid terrain collision during ragdoll"
      );
    }
  }
  assert.equal(rig.hull.getFixtureList().isSensor(), false,
    "torso must retain physical terrain collision");
  assert.ok(rig.bodies.some(body => CharacterRig.isGroundContact(body)),
    "no articulated ragdoll segment has physical terrain support contact");
});

test("natural get-up keeps a fallen character at its current X instead of relocating to a standable point", () => {
  const { actor } = makeActor(18);
  actor.enterRagdoll(Planck.Vec2(0, 0));
  for (const body of actor.rig.bodies) {
    const p = body.getPosition();
    body.setTransform(Planck.Vec2(p.x + (0.2 - actor.rig.hull.getPosition().x), p.y), body.getAngle());
  }
  actor.recover(false);
  assert.ok(Math.abs(actor.body.getPosition().x - 0.2) < 0.02,
    "natural recovery should not relocate the combatant to a different terrain level");
  actor.destroy();
});

test("a terrain-settled ragdoll transitions directly into the get-up animation", () => {
  const { world, actor } = makeActor(19);
  actor.enterRagdoll(Planck.Vec2(0, 0));
  for (let i = 0; i < 500 && !actor.gettingUp; i++) {
    actor.update(1 / 50, null);
    world.step(1 / 50, 180, 60);
  }
  assert.equal(actor.mode, "active");
  assert.equal(actor.gettingUp, true,
    "settled physical ragdoll should hand off to the visible get-up animation");
  assert.equal(actor.recoveryReason, "natural");
  assert.equal(countDynamicBodies(world), 1);
  assert.equal(countJoints(world), 0);
  actor.destroy();
});

test("an impulsed ragdoll eventually restores one active body with a get-up transition", () => {
  const { world, actor } = makeActor(22);
  actor.enterRagdoll(Planck.Vec2(7, 9));
  for (let i = 0; i < 301 && actor.mode === "ragdoll"; i++) {
    actor.update(1 / 50, null);
    world.step(1 / 50, 180, 60);
  }
  assert.equal(actor.mode, "active");
  assert.ok(["natural", "timeout-relocation"].includes(actor.recoveryReason));
  assert.equal(actor.gettingUp, true, "ragdoll recovery should begin a visible get-up transition");
  const startPose = actor.pose();
  assert.ok(startPose && startPose.head && startPose.leftHand && startPose.rightFoot,
    "get-up transition should expose a complete connected stickman pose");
  assert.equal(countDynamicBodies(world), 1);
  assert.equal(countJoints(world), 0);
  actor.update(1 / 50, 0);
  world.step(1 / 50, 8, 3);
  actor.update(1 / 50, 0);
  assert.equal(actor.active.grounded(), true);
  for (let i = 0; i < 60; i++) actor.update(1 / 50, 0);
  assert.equal(actor.gettingUp, false, "get-up animation should finish and return to normal control");
  assert.equal(actor.pose().headRadius, 0.135);
});

test("an unsupported ragdoll is moved as one connected rig onto unoccupied terrain", () => {
  const { world, actor } = makeActor(29, { isOccupied: x => x > 8 });
  actor.enterRagdoll(Planck.Vec2(0, 0));
  const rig = actor.rig;
  for (const body of rig.bodies) {
    const position = body.getPosition();
    body.setTransform(Planck.Vec2(position.x + 10, position.y + 2), body.getAngle());
  }
  const relativeHeadX = rig.head.getPosition().x - rig.hull.getPosition().x;
  const relativeHeadY = rig.head.getPosition().y - rig.hull.getPosition().y;
  for (let i = 0; i < 301 && actor.recoveryReason !== "terrain-relocation"; i++) {
    actor.update(1 / 50, null);
    world.step(1 / 50, 180, 60);
  }
  assert.equal(actor.mode, "ragdoll", "the rig should remain physical while it drops onto terrain");
  assert.equal(actor.recoveryReason, "terrain-relocation");
  assert.ok(actor.rig.hull.getPosition().x < 8,
    "unsupported rig should be moved back over the available terrain");
  assert.ok(Math.abs(
    actor.rig.head.getPosition().x - actor.rig.hull.getPosition().x - relativeHeadX
  ) < 1e-8, "horizontal rig geometry must be preserved during relocation");
  assert.ok(Math.abs(
    actor.rig.head.getPosition().y - actor.rig.hull.getPosition().y - relativeHeadY
  ) < 1e-8, "vertical rig geometry must be preserved during relocation");
  actor.destroy();
});

test("50 seeded explosion handoffs never leave a combatant stuck in ragdoll mode", () => {
  const failures = [];
  for (let seed = 1; seed <= 50; seed++) {
    const { world, actor, random } = makeActor(seed);
    for (let i = 0; i < 10; i++) {
      actor.update(1 / 50, 0);
      world.step(1 / 50, 8, 3);
    }
    actor.enterRagdoll(Planck.Vec2((random() - 0.5) * 18, random() * 14));
    for (let i = 0; i < 310 && actor.mode === "ragdoll"; i++) {
      actor.update(1 / 50, null);
      world.step(1 / 50, 180, 60);
    }
    if (actor.mode !== "active" || countDynamicBodies(world) !== 1 || countJoints(world) !== 0) {
      failures.push({ seed, mode: actor.mode, bodies: countDynamicBodies(world), joints: countJoints(world) });
    }
    actor.destroy();
  }
  assert.deepEqual(failures, []);
});


test("hard downward ragdoll blasts cannot tunnel through the terrain", () => {
  const failures = [];
  for (let seed = 1; seed <= 30; seed++) {
    const { world, actor } = makeActor(seed);
    actor.enterRagdoll(Planck.Vec2((seed % 2 ? 1 : -1) * 18, -24));
    const rig = actor.rig;
    for (let i = 0; i < 300; i++) {
      world.step(1 / 100, 180, 60);
    }
    for (const piece of rig.pieces) {
      const position = piece.body.getPosition();
      if (position.y < -0.25) failures.push({ seed, part: piece.name, y: position.y });
    }
    actor.destroy();
  }
  assert.deepEqual(failures, []);
});


test("muzzle origin follows the visible firing hand in active and ragdoll modes", () => {
  const { actor } = makeActor(37);
  const activePose = actor.active.pose();
  const activeHand = activePose.rightHand.x >= activePose.leftHand.x
    ? activePose.rightHand : activePose.leftHand;
  const activeMuzzle = actor.muzzlePosition(0);
  assert.ok(Math.abs(activeMuzzle.x - (activeHand.x + 0.08)) < 1e-9);
  assert.ok(Math.abs(activeMuzzle.y - activeHand.y) < 1e-9);

  actor.enterRagdoll(Planck.Vec2(0, 0));
  const leftHand = actor.rig.byName["left-lower-arm"].body.getWorldPoint(Planck.Vec2(0, -0.17));
  const rightHand = actor.rig.byName["right-lower-arm"].body.getWorldPoint(Planck.Vec2(0, -0.17));
  const ragdollHand = rightHand.x >= leftHand.x ? rightHand : leftHand;
  const ragdollMuzzle = actor.muzzlePosition(0);
  assert.ok(Math.abs(ragdollMuzzle.x - (ragdollHand.x + 0.08)) < 1e-9);
  assert.ok(Math.abs(ragdollMuzzle.y - ragdollHand.y) < 1e-9);
  actor.destroy();
});
