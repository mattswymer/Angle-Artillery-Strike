"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Planck = require("planck");
const CharacterRig = require("../src/character-rig.js").create(Planck);

test("a ragdoll hit applies a coherent rigid-body impulse to every connected segment", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  const rig = CharacterRig.createStanceRig(
    world, 0, () => 0, () => 0,
    0.12, 0.95, 0, 0, 0.6, "side", 0.4, 1, -17
  );
  const target = rig.hull;
  const targetMass = target.getMass();
  const dv = Planck.Vec2(8, 5);
  const impact = Planck.Vec2(
    target.getWorldCenter().x + 0.2,
    target.getWorldCenter().y + 0.15
  );

  let totalMass = 0;
  let centerX = 0;
  let centerY = 0;
  for (const body of rig.bodies) {
    const mass = body.getMass();
    const center = body.getWorldCenter();
    totalMass += mass;
    centerX += center.x * mass;
    centerY += center.y * mass;
  }
  const centerOfMass = Planck.Vec2(centerX / totalMass, centerY / totalMass);
  let totalInertia = 0;
  for (const body of rig.bodies) {
    const mass = body.getMass();
    const center = body.getWorldCenter();
    const x = center.x - centerOfMass.x;
    const y = center.y - centerOfMass.y;
    totalInertia += body.getInertia() + mass * (x * x + y * y);
  }
  const impulse = Planck.Vec2(dv.x * targetMass, dv.y * targetMass);
  const angularImpulse =
    (impact.x - centerOfMass.x) * impulse.y -
    (impact.y - centerOfMass.y) * impulse.x;
  const expectedAngularVelocity = angularImpulse / totalInertia;
  const expectedTranslation = Planck.Vec2(
    impulse.x / totalMass,
    impulse.y / totalMass
  );

  rig.hit(dv, target, impact);

  for (const body of rig.bodies) {
    const center = body.getWorldCenter();
    const x = center.x - centerOfMass.x;
    const y = center.y - centerOfMass.y;
    assert.ok(Math.abs(body.getAngularVelocity() - expectedAngularVelocity) < 1e-8);
    assert.ok(Math.abs(
      body.getLinearVelocity().x -
      (expectedTranslation.x - expectedAngularVelocity * y)
    ) < 1e-8);
    assert.ok(Math.abs(
      body.getLinearVelocity().y -
      (expectedTranslation.y + expectedAngularVelocity * x)
    ) < 1e-8);
  }

  for (const joint of rig.joints) {
    const a = joint.getAnchorA();
    const b = joint.getAnchorB();
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6,
      "impact must not pull connected joint anchors apart");
  }
});

test("an unobstructed ragdoll settles and sleeps as one articulated assembly", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  world.setAllowSleeping(true);
  const ground = world.createBody();
  ground.createFixture({
    shape: new Planck.Chain([Planck.Vec2(12, 0), Planck.Vec2(-12, 0)]),
    friction: 0.95,
    restitution: 0
  });

  const rig = CharacterRig.createStanceRig(
    world, 0, () => 0, () => 0,
    0.12, 0.95, 0, 0, 0.6, "side", 0.4, 1, -17
  );
  rig.hit(Planck.Vec2(3, 0.8));

  let settledAt = -1;
  for (let step = 0; step < 1000; step++) {
    world.step(1 / 50, 180, 60);
    if (rig.bodies.every(body => !body.isAwake())) {
      settledAt = step;
      break;
    }
  }

  assert.notEqual(settledAt, -1,
    "all connected ragdoll bodies should enter sleep after coming to rest");
  assert.ok(rig.bodies.every(body =>
    body.getLinearVelocity().length() === 0 &&
    body.getAngularVelocity() === 0
  ), "sleeping bodies should have no residual movement");
});

test("recovery waits for every segment to settle on terrain, then wakes the whole rig", () => {
  const world = new Planck.World({ gravity: Planck.Vec2(0, -10) });
  world.setAllowSleeping(true);
  const ground = world.createBody();
  ground.createFixture({
    shape: new Planck.Chain([Planck.Vec2(12, 0), Planck.Vec2(-12, 0)]),
    friction: 0.95,
    restitution: 0
  });

  const rig = CharacterRig.createStanceRig(
    world, 0, () => 0, () => 0,
    0.12, 0.95, 0, 0, 0.6, "side", 0.4, 1, -18
  );
  rig.hit(Planck.Vec2(3, 0.8));

  let recoveryStarted = false;
  for (let step = 0; step < 1000; step++) {
    world.step(1 / 50, 180, 60);
    const result = CharacterRig.updateRigRecovery(rig, 1 / 50, () => 0);
    if (result.recovering) {
      recoveryStarted = true;
      break;
    }
  }

  assert.equal(recoveryStarted, true, "settled ragdoll should enter recovery");
  assert.ok(rig.bodies.every(body => body.isAwake()),
    "the entire articulated rig must wake before get-up forces are applied");
  assert.ok(rig.bodies.every(body => !body.isSleepingAllowed()),
    "sleeping must stay disabled while the get-up controller is active");
  const pelvisX = rig.hull.getPosition().x;
  const halfStance = rig.stanceHalfWidth;
  assert.ok(Math.abs(rig.stanceTargets[0] - (pelvisX - halfStance)) < 1e-9);
  assert.ok(Math.abs(rig.stanceTargets[1] - (pelvisX + halfStance)) < 1e-9,
    "recovery foot targets should be rebuilt beneath the displaced pelvis");
});
