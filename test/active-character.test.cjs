"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Planck = require("planck");
const ActiveCharacter = require("../src/sim/active-character.js");

function makeWorld(points, heightAt) {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const terrain = world.createBody({ userData: { kind: "terrain" } });
  terrain.createFixture({
    shape: new Planck.Chain(points.slice().reverse().map(point => Planck.Vec2(point[0], point[1]))),
    friction: 0.9
  });
  return { world, heightAt, terrain };
}

function flatWorld() {
  return makeWorld([[-10, 0], [10, 0]], () => 0);
}

test("active character uses one fixed-rotation body with a box and rounded foot", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  let dynamicBodies = 0;
  for (let body = world.getBodyList(); body; body = body.getNext()) {
    if (body.isDynamic()) dynamicBodies++;
  }
  assert.equal(dynamicBodies, 1);
  assert.equal(character.body.getFixtureList().getNext() !== null, true);
  assert.equal(character.body.isFixedRotation(), true);
  assert.equal(character.body.getMass() > 0, true);
});

test("active character remains grounded and still for three seconds on flat terrain", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  for (let i = 0; i < 150; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  character.update(1 / 50, 0);
  assert.equal(character.grounded(), true);
  assert.ok(Math.abs(character.body.getPosition().y - 0.055) < 0.04);
  assert.equal(character.body.getAngle(), 0);
  assert.ok(Math.abs(character.body.getLinearVelocity().x) < 0.01);
  assert.ok(Math.abs(character.body.getLinearVelocity().y) < 0.01);
});

for (const degrees of [0, 20, 35, 45]) {
  test("active character ground snap supports " + degrees + " degree terrain", () => {
    const slope = Math.tan(degrees * Math.PI / 180);
    const heightAt = x => slope * (x - 5);
    const { world } = makeWorld([[0, heightAt(0)], [10, heightAt(10)]], heightAt);
    const character = ActiveCharacter.create(Planck, world, { x: 5, heightAt });
    for (let i = 0; i < 150; i++) {
      character.update(1 / 50, 0);
      world.step(1 / 50, 8, 3);
    }
    character.update(1 / 50, 0);
    assert.equal(character.grounded(), true);
    const position = character.body.getPosition();
    assert.ok(Math.abs(position.y - (heightAt(position.x) + 0.055)) < 0.05,
      "body y=" + position.y + " expected=" + (heightAt(position.x) + 0.055) +
      " x=" + position.x + " lastGroundY=" + character.lastGroundY);
    assert.ok(Math.abs(position.x - 5) < 0.12,
      "standing character slid along slope to x=" + position.x);
    assert.equal(character.body.getAngle(), 0);
  });
}

test("active character walks along a 45 degree slope without falling through it", () => {
  const slope = 1;
  const heightAt = x => slope * (x - 5);
  const { world } = makeWorld([[0, heightAt(0)], [10, heightAt(10)]], heightAt);
  const character = ActiveCharacter.create(Planck, world, { x: 4, heightAt });
  for (let i = 0; i < 15; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  const startX = character.body.getPosition().x;
  for (let i = 0; i < 100; i++) {
    character.setMove(1);
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 1);
  }
  assert.ok(character.body.getPosition().x > startX + 1.2);
  assert.ok(character.body.getPosition().y > heightAt(character.body.getPosition().x) - 0.05);
  assert.equal(character.body.getAngle(), 0);
});

test("active character jumps once from ground and remains airborne until descending", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  character.update(1 / 50, 0);
  assert.equal(character.grounded(), true);
  assert.equal(character.jump(), true);
  assert.equal(character.jump(), false);
  const startY = character.body.getPosition().y;
  let maxY = startY;
  for (let i = 0; i < 80; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
    maxY = Math.max(maxY, character.body.getPosition().y);
  }
  assert.ok(maxY > startY + 0.65);
  assert.equal(character.grounded(), true);
  assert.ok(Math.abs(character.body.getPosition().y - 0.055) < 0.05);
});

test("active stickman animates push-off, tucked ascent, descent, and landing", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  character.update(1 / 50, 0);
  const standing = character.pose();

  assert.equal(character.jump(), true);
  assert.equal(character.pose().animation, "takeoff");

  let rising = null;
  for (let i = 0; i < 8; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
    if (character.pose().animation === "rise") {
      rising = character.pose();
      break;
    }
  }
  assert.ok(rising, "jump should enter the rising pose");
  assert.ok(rising.leftElbow.y > rising.leftShoulder.y,
    "arms should lift above the shoulders during ascent");
  assert.ok(rising.leftHand.y > rising.leftElbow.y,
    "hands should continue upward from the elbows");
  assert.ok(Math.abs(rising.leftFoot.x - rising.leftKnee.x) > 0.05,
    "legs should visibly tuck during ascent");

  let falling = null;
  for (let i = 0; i < 50; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
    if (character.pose().animation === "fall") {
      falling = character.pose();
      break;
    }
  }
  assert.ok(falling, "jump should transition to a descending pose");
  assert.ok(falling.leftFoot.y < falling.leftKnee.y,
    "feet should reach below the knees while descending");

  let landing = null;
  for (let i = 0; i < 50; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
    if (character.pose().animation === "land") {
      landing = character.pose();
      break;
    }
  }
  assert.ok(landing, "landing should trigger a brief compression pose");
  assert.ok(landing.hips.y < standing.hips.y + 0.05,
    "landing pose should compress instead of remaining fully extended");

  for (let i = 0; i < 12; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
  }
  assert.equal(character.pose().animation, "idle",
    "landing animation should return cleanly to the idle pose");
  assert.equal(character.grounded(), true);
});

test("active character can jump while moving and never snaps back to the jump origin", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  for (let i = 0; i < 12; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  character.setMove(1);
  assert.equal(character.jump(), true);
  const jumpOriginX = character.body.getPosition().x;
  let maxY = character.body.getPosition().y;
  for (let i = 0; i < 18; i++) {
    character.update(1 / 50, 1);
    world.step(1 / 50, 8, 3);
    maxY = Math.max(maxY, character.body.getPosition().y);
  }
  const airborneX = character.body.getPosition().x;
  assert.ok(airborneX > jumpOriginX + 0.45, "movement stopped during jump");
  assert.ok(maxY > 0.7, "jump did not gain height");
  for (let i = 0; i < 8; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  assert.ok(character.body.getPosition().x >= airborneX - 0.08,
    "releasing movement snapped back toward the jump origin");
  for (let i = 0; i < 70; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  assert.equal(character.grounded(), true);
  assert.ok(character.body.getPosition().x > jumpOriginX + 0.45);
});

test("jump returns to the active walk cycle after landing", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  for (let i = 0; i < 10; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
  }
  assert.equal(character.jump(), true);

  let landed = false;
  for (let i = 0; i < 100; i++) {
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 0);
    if (character.grounded() && character.pose().animation === "land") {
      landed = true;
      break;
    }
  }
  assert.equal(landed, true, "jump should reach its landing pose");

  // Begin walking as the landing compression finishes. The normal gait must
  // take over rather than leaving the renderer on the last jump frame.
  let previous = character.pose();
  let legMotion = 0;
  let armMotion = 0;
  for (let i = 0; i < 20; i++) {
    character.setMove(1);
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 1);
    const current = character.pose();
    if (current.animation === "idle") {
      legMotion += Math.abs(current.leftFoot.x - previous.leftFoot.x) +
        Math.abs(current.rightFoot.x - previous.rightFoot.x);
      armMotion += Math.abs(current.leftHand.x - previous.leftHand.x) +
        Math.abs(current.rightHand.x - previous.rightHand.x);
    }
    previous = current;
  }
  assert.equal(character.pose().animation, "idle",
    "landing pose should hand control back to locomotion");
  assert.ok(legMotion > 0.08, "legs should resume alternating after landing");
  assert.ok(armMotion > 0.02, "arms should resume counter-swinging after landing");
});

test("live movement update order completes jump landing and resumes walking", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  for (let i = 0; i < 10; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  assert.equal(character.jump(), true);

  let sawLanding = false;
  for (let i = 0; i < 100; i++) {
    // Match main.js: movement ground-snap, character update, then physics.
    character.setMove(1);
    character.update(1 / 50, 1);
    world.step(1 / 50, 8, 3);
    const pose = character.pose();
    if (pose.animation === "land") sawLanding = true;
    if (sawLanding && pose.animation === "idle") break;
  }
  assert.equal(sawLanding, true, "live update order should trigger landing");
  assert.equal(character.pose().animation, "idle",
    "landing should return to the normal locomotion state");

  let previous = character.pose();
  let limbMotion = 0;
  for (let i = 0; i < 12; i++) {
    character.setMove(1);
    character.update(1 / 50, 1);
    world.step(1 / 50, 8, 3);
    const pose = character.pose();
    limbMotion += Math.abs(pose.leftFoot.x - previous.leftFoot.x) +
      Math.abs(pose.rightFoot.x - previous.rightFoot.x) +
      Math.abs(pose.leftHand.x - previous.leftHand.x) +
      Math.abs(pose.rightHand.x - previous.rightHand.x);
    previous = pose;
  }
  assert.ok(limbMotion > 0.1, "walking limbs should animate after landing");
});

test("active character can step onto a 0.4 unit ledge using the forward ground ray", () => {
  const { world, heightAt } = makeWorld(
    [[-5, 0], [0, 0], [0.01, 0.4], [5, 0.4]],
    x => x < 0 ? 0 : 0.4
  );
  const character = ActiveCharacter.create(Planck, world, { x: -0.35, heightAt });
  for (let i = 0; i < 20; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }
  for (let i = 0; i < 100; i++) {
    character.setMove(1);
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 1);
  }
  assert.ok(character.body.getPosition().x > 0.1,
    "step x=" + character.body.getPosition().x + " y=" + character.body.getPosition().y);
  assert.ok(character.body.getPosition().y > 0.4);
});

test("active pose supplies renderer-only articulated limbs without physics joints", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  const pose = character.pose();
  assert.ok(pose.head.y > pose.torso.y);
  assert.ok(pose.leftKnee.y > pose.leftFoot.y);
  assert.ok(pose.leftShoulder.y > pose.leftHand.y);
  let joints = 0;
  for (let joint = world.getJointList(); joint; joint = joint.getNext()) joints++;
  assert.equal(joints, 0);
});


test("active stickman walk cycle moves the hips and alternates full leg and arm swings", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  character.update(1 / 50, 0);
  const standing = character.pose();
  const samples = [];
  for (let i = 0; i < 40; i++) {
    character.setMove(1, 1 / 50);
    world.step(1 / 50, 8, 3);
    character.update(1 / 50, 1);
    samples.push(character.pose());
  }
  const hipHeights = samples.map(p => p.hips.y);
  const leftFootXs = samples.map(p => p.leftFoot.x - p.x);
  const rightFootXs = samples.map(p => p.rightFoot.x - p.x);
  const leftHandXs = samples.map(p => p.leftHand.x - p.x);
  assert.ok(Math.max(...hipHeights) - Math.min(...hipHeights) > 0.015,
    "hips should rise and fall through the walk cycle");
  assert.ok(Math.max(...leftFootXs) - Math.min(...leftFootXs) > 0.2,
    "left leg should swing from the hip");
  assert.ok(Math.max(...rightFootXs) - Math.min(...rightFootXs) > 0.2,
    "right leg should swing from the hip");
  assert.ok(Math.max(...leftHandXs) - Math.min(...leftHandXs) > 0.04,
    "arms should counter-swing with the legs");
  assert.notEqual(standing.hips.y, samples[10].hips.y);
});


test("active stickman matches ragdoll head size and connected segment proportions", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  const pose = character.pose();
  const H = 1.65;
  const near = (actual, expected, label) =>
    assert.ok(Math.abs(actual - expected) < 1e-9, label + ": " + actual + " != " + expected);
  near(pose.headRadius, 0.135, "head radius matches articulated ragdoll");
  near(Math.hypot(pose.neckTop.x - pose.torsoTop.x, pose.neckTop.y - pose.torsoTop.y), H / 16, "neck length");
  near(Math.hypot(pose.torsoTop.x - pose.hips.x, pose.torsoTop.y - pose.hips.y), 5 * H / 16, "torso length");
  near(Math.hypot(pose.leftElbow.x - pose.torsoTop.x, pose.leftElbow.y - pose.torsoTop.y),
    3 * H / 16, "upper arm length");
  near(Math.hypot(pose.leftHand.x - pose.leftElbow.x, pose.leftHand.y - pose.leftElbow.y),
    3 * H / 16, "forearm length");
  near(Math.hypot(pose.hips.x - pose.leftKnee.x, pose.hips.y - pose.leftKnee.y),
    H / 4, "thigh length");
  near(Math.hypot(pose.leftKnee.x - pose.leftFoot.x, pose.leftKnee.y - pose.leftFoot.y),
    H / 4, "lower leg length");
  assert.equal(pose.torso, pose.torsoTop);
});


test("active stickman arms hang beside the torso instead of forming a T pose", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  const pose = character.pose();
  for (const side of ["left", "right"]) {
    const shoulder = pose[side + "Shoulder"];
    const elbow = pose[side + "Elbow"];
    const hand = pose[side + "Hand"];
    assert.ok(shoulder.y > elbow.y, side + " elbow should hang below shoulder");
    assert.ok(elbow.y > hand.y, side + " hand should hang below elbow");
    assert.ok(Math.abs(hand.x - shoulder.x) < 0.1,
      side + " arm should stay close to torso, not extend sideways");
  }
});


test("active stickman idle stance is upright and separates both near/far limb pairs", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  const pose = character.pose();

  assert.ok(Math.abs(pose.torsoTop.x - pose.hips.x) < 1e-9,
    "idle torso should be vertical, not leaning toward the camera");
  assert.ok(Math.abs(pose.head.x - pose.hips.x) < 0.03,
    "head should remain aligned over the upright torso");
  assert.ok(Math.abs(pose.leftElbow.x - pose.rightElbow.x) > 0.05,
    "both arms should remain visible instead of overlapping");
  assert.ok(Math.abs(pose.leftHand.x - pose.rightHand.x) > 0.1,
    "both hands should remain visible in the idle profile");
  assert.ok(Math.abs(pose.leftFoot.x - pose.rightFoot.x) > 0.18,
    "idle legs should have a clearly visible but restrained separation");
  for (const side of ["left", "right"]) {
    assert.ok(pose[side + "Shoulder"].y > pose[side + "Elbow"].y);
    assert.ok(pose[side + "Elbow"].y > pose[side + "Hand"].y);
    assert.ok(pose.hips.y > pose[side + "Knee"].y);
    assert.ok(pose[side + "Knee"].y > pose[side + "Foot"].y);
  }
});


test("muzzle position stays attached to the visible firing hand", () => {
  const { world, heightAt } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 2, heightAt });
  const pose = character.pose();
  const muzzle = character.muzzlePosition(0);
  const hand = pose.rightHand.x >= pose.leftHand.x ? pose.rightHand : pose.leftHand;
  assert.ok(Math.abs(muzzle.y - hand.y) < 0.09);
  assert.ok(Math.abs(muzzle.x - (hand.x + 0.08)) < 1e-9);
});

test("aim origin stays at shoulder height while moving past a higher terrain sample", () => {
  const heightAt = x => x > 2.3 ? 3 : 0;
  const { world } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 2, heightAt });
  character.body.setLinearVelocity(Planck.Vec2(2, 0));

  const pose = character.pose();
  const muzzle = character.muzzlePosition(0);
  const hand = pose.rightHand.x >= pose.leftHand.x ? pose.rightHand : pose.leftHand;
  assert.ok(Math.abs(muzzle.y - hand.y) < 0.09,
    "aim origin should remain attached to the visible firing hand");
  assert.ok(muzzle.x > hand.x);
});

test("active character and muzzle follow the stickman after terrain is lowered", () => {
  let surface = 0;
  const heightAt = () => surface;
  const { world, terrain } = flatWorld();
  const character = ActiveCharacter.create(Planck, world, { x: 0, heightAt });
  character.update(1 / 50, 0);
  const oldBodyY = character.body.getPosition().y;
  const oldMuzzleY = character.muzzlePosition(0).y;

  world.destroyBody(terrain);
  surface = -0.9;
  const loweredGround = world.createBody({ userData: { kind: "terrain" } });
  loweredGround.createFixture({
    shape: new Planck.Chain([Planck.Vec2(10, surface), Planck.Vec2(-10, surface)]),
    friction: 0.9
  });

  for (let i = 0; i < 100; i++) {
    character.update(1 / 50, 0);
    world.step(1 / 50, 8, 3);
  }

  const newBodyY = character.body.getPosition().y;
  const newMuzzleY = character.muzzlePosition(0).y;
  assert.ok(newBodyY < oldBodyY - 0.7, "body did not fall with the lowered terrain");
  assert.ok(newMuzzleY < oldMuzzleY - 0.7, "muzzle remained at the old terrain height");
  assert.equal(character.grounded(), true);
});
