(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Combatant = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function create(Planck, world, CharacterRig, options = {}) {
    const Vec2 = Planck.Vec2;
    const heightAt = options.heightAt || (() => 0);
    const terrainAngleAt = options.terrainAngleAt || (() => 0);
    const settingsForX = options.settingsForX || (() => ({}));
    const isOccupied = options.isOccupied || (() => false);
    const team = options.team ?? 0;
    const number = options.number ?? 1;
    const collisionGroup = options.collisionGroup ?? -1;
    const maxRecoverySeconds = options.maxRecoverySeconds ?? 6;

    const state = {
      team, number, collisionGroup,
      active: null, rig: null, body: null,
      mode: "active", grounded: false, stableTime: 0,
      ragdollElapsed: 0, recoveryReason: null, relocatedOnce: false,
      getUpAnimation: null, gettingUp: false
    };

    function tagRagdoll(rig) {
      for (const piece of rig.pieces) {
        const part = piece.name;
        piece.body.setUserData({ kind: "character", team, number, part });
        const location = part === "head" ? "head" :
          part.includes("leg") || part.includes("foot") ? "legs" : "chest";
        for (let fixture = piece.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
          fixture.setUserData({ kind: "character", location, part });
        }
      }
      rig.settings = settingsForX(rig.hull.getPosition().x);
    }

    function createActive(x, surfaceReferenceY = null) {
      const localHeightAt = Number.isFinite(surfaceReferenceY)
        ? sampleX => heightAt(sampleX, surfaceReferenceY)
        : heightAt;
      state.active = options.ActiveCharacter.create(Planck, world, {
        x, heightAt: localHeightAt, collisionGroup, team, number,
        worldWidth: options.worldWidth
      });
      state.body = state.active.body;
      state.active.snapToGround(0);
      state.body.setUserData({ kind: "character", team, number, part: "active-body" });
      for (let fixture = state.body.getFixtureList(); fixture; fixture = fixture.getNext()) {
        const data = fixture.getUserData() || {};
        fixture.setUserData({
          kind: "character", location: data.location || "chest",
          part: data.part || "active-body"
        });
      }
      state.rig = null;
      state.mode = "active";
      state.grounded = false;
      state.stableTime = 0;
    }

    createActive(options.x ?? 0);

    function findStandableX(originX) {
      const center = Math.max(0.35, Math.min((options.worldWidth || 24) - 0.35, originX));
      const offsets = [0];
      for (let i = 1; i <= 20; i++) offsets.push(i * 0.15, -i * 0.15);
      for (const offset of offsets) {
        const x = center + offset;
        if (x < 0.35 || x > (options.worldWidth || 24) - 0.35) continue;
        if (Math.abs(terrainAngleAt(x)) > 50 * Math.PI / 180) continue;
        if (isOccupied(x, state)) continue;
        return x;
      }
      return center;
    }

    function hasOtherCharacterSupport(rig) {
      if (!rig) return false;
      const ownBodies = new Set(rig.bodies);
      for (const body of rig.bodies) {
        for (let edge = body.getContactList(); edge; edge = edge.next) {
          const contact = edge.contact;
          if (!contact.isTouching()) continue;
          const fixtureA = contact.getFixtureA().getBody();
          const fixtureB = contact.getFixtureB().getBody();
          const other = fixtureA === body ? fixtureB : fixtureA;
          if (!other || ownBodies.has(other)) continue;
          const otherData = other.getUserData() || {};
          const ownData = body.getUserData() || {};
          if (otherData.kind !== "character" ||
              (otherData.team === ownData.team && otherData.number === ownData.number)) continue;
          // Only count a different combatant beneath this segment as support;
          // side-by-side contact must not keep a falling ragdoll suspended.
          if (other.getPosition().y < body.getPosition().y - 0.05) return true;
        }
      }
      return false;
    }

    function poseFromRig(rig) {
      const joint = name => {
        const point = rig.jointMap[name].getAnchorA();
        return { x: point.x, y: point.y };
      };
      const head = rig.head.getPosition();
      const headRadius = 0.135;
      const headBottom = { x: head.x, y: head.y - headRadius };
      const hipsLeft = joint("leftHip");
      const hipsRight = joint("rightHip");
      const hips = {
        x: (hipsLeft.x + hipsRight.x) / 2,
        y: (hipsLeft.y + hipsRight.y) / 2
      };
      const torsoTop = {
        x: headBottom.x + (hips.x - headBottom.x) * 0.36,
        y: headBottom.y + (hips.y - headBottom.y) * 0.36
      };
      const neckTop = {
        x: headBottom.x + (torsoTop.x - headBottom.x) * 0.45,
        y: headBottom.y + (torsoTop.y - headBottom.y) * 0.45
      };
      const leftHand = rig.byName["left-lower-arm"].body.getWorldPoint(Vec2(0, -0.17));
      const rightHand = rig.byName["right-lower-arm"].body.getWorldPoint(Vec2(0, -0.17));
      const leftFoot = rig.byName["left-foot"].body.getWorldPoint(Vec2(0.12, 0));
      const rightFoot = rig.byName["right-foot"].body.getWorldPoint(Vec2(0.12, 0));
      const highestPiece = Math.max(...rig.pieces.map(piece => {
        const point = piece.body.getPosition();
        return point.y + (piece.circle ? piece.halfWidth : piece.halfHeight);
      }));
      return {
        head: { x: head.x, y: head.y }, headRadius, neckTop, torsoTop, hips,
        leftElbow: joint("leftElbow"), rightElbow: joint("rightElbow"),
        leftKnee: joint("leftKnee"), rightKnee: joint("rightKnee"),
        leftHand: { x: leftHand.x, y: leftHand.y },
        rightHand: { x: rightHand.x, y: rightHand.y },
        leftFoot: { x: leftFoot.x, y: leftFoot.y },
        rightFoot: { x: rightFoot.x, y: rightFoot.y },
        healthBarY: highestPiece + 0.28
      };
    }

    function interpolatePose(from, to, progress) {
      const pose = {};
      for (const key of Object.keys(to)) {
        const start = from[key];
        if (typeof to[key] === "number" && typeof start === "number") {
          pose[key] = start + (to[key] - start) * progress;
        } else if (to[key] && typeof to[key] === "object" &&
            start && typeof start === "object") {
          pose[key] = {
            x: start.x + (to[key].x - start.x) * progress,
            y: start.y + (to[key].y - start.y) * progress
          };
        } else {
          // Some standing-pose aliases (such as both shoulders) share a
          // point and are not separate landmarks in the physical ragdoll.
          pose[key] = to[key];
        }
      }
      return pose;
    }

    function rotatePoseAroundHips(pose, angle) {
      if (!angle) return pose;
      const pivot = pose.hips;
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const rotated = { ...pose };
      for (const [key, value] of Object.entries(pose)) {
        if (!value || typeof value !== "object" ||
            typeof value.x !== "number" || typeof value.y !== "number") continue;
        const x = value.x - pivot.x;
        const y = value.y - pivot.y;
        rotated[key] = {
          x: pivot.x + x * cosine - y * sine,
          y: pivot.y + x * sine + y * cosine
        };
      }
      rotated.healthBarY = rotated.head.y + 0.23;
      return rotated;
    }

    function relocateRigToTerrain(rig) {
      const centerX = rig.hull.getPosition().x;
      const maxX = (options.worldWidth || 24) - 0.35;
      const minX = 0.35;
      const originX = Math.max(minX, Math.min(maxX, centerX));
      const candidates = [0];
      for (let i = 1; i <= 60; i++) candidates.push(i * 0.15, -i * 0.15);
      let targetX = null;
      for (const offset of candidates) {
        const x = originX + offset;
        if (x < minX || x > maxX) continue;
        if (Math.abs(terrainAngleAt(x)) > 50 * Math.PI / 180) continue;
        if (isOccupied(x, state)) continue;
        targetX = x;
        break;
      }
      if (targetX === null) return false;

      let lowestY = Infinity;
      for (const piece of rig.pieces) {
        const body = piece.body;
        const position = body.getPosition();
        const extentY = piece.circle
          ? piece.halfWidth
          : Math.abs(Math.sin(body.getAngle())) * piece.halfWidth +
            Math.abs(Math.cos(body.getAngle())) * piece.halfHeight;
        lowestY = Math.min(lowestY, position.y - extentY);
      }
      const delta = Vec2(
        targetX - centerX,
        heightAt(targetX, lowestY) + 0.35 - lowestY
      );
      // Translate every connected segment by the same amount. Joints and
      // relative limb positions remain intact while the rig drops onto terrain.
      for (const body of rig.bodies) {
        const position = body.getPosition();
        body.setTransform(Vec2(position.x + delta.x, position.y + delta.y), body.getAngle());
        body.setLinearVelocity(Vec2(0, 0));
        body.setAngularVelocity(0);
        body.setAwake(true);
      }
      return true;
    }

    function recover(forceRelocate = false) {
      if (!state.rig) return false;
      const rig = state.rig;
      const currentX = rig.hull.getPosition().x;
      const fromPose = poseFromRig(rig);
      let lowestY = Infinity;
      for (const piece of rig.pieces) {
        const body = piece.body;
        const position = body.getPosition();
        const extentY = piece.circle
          ? piece.halfWidth
          : Math.abs(Math.sin(body.getAngle())) * piece.halfWidth +
            Math.abs(Math.cos(body.getAngle())) * piece.halfHeight;
        lowestY = Math.min(lowestY, position.y - extentY);
      }
      // A natural get-up stays on the floor where the ragdoll settled,
      // including cave floors. Only the explicit timeout recovery relocates
      // to the upper surface of a standable area.
      const x = forceRelocate ? findStandableX(currentX) : currentX;
      for (const body of rig.bodies) world.destroyBody(body);
      // For ordinary get-ups, look for the floor below the fallen character.
      // Forced recovery remains a deliberate relocation to the upper surface.
      createActive(x, forceRelocate ? null : lowestY + 0.35);
      state.getUpAnimation = {
        from: fromPose,
        to: { ...state.active.pose(), healthBarY: state.active.pose().head.y + 0.23 },
        terrainAngle: terrainAngleAt(x),
        elapsed: 0,
        duration: 0.9
      };
      state.gettingUp = true;
      state.ragdollElapsed = 0;
      state.relocatedOnce = false;
      state.recoveryReason = forceRelocate ? "timeout-relocation" : "natural";
      return true;
    }

    function enterRagdoll(impulse = Vec2(0, 0), hitPoint = null) {
      if (state.mode !== "active") {
        if (state.rig) state.rig.hit(impulse, state.rig.hull, hitPoint);
        return false;
      }
      const active = state.active;
      const sourcePosition = active.body.getPosition();
      const sourceVelocity = active.body.getLinearVelocity();
      const settings = settingsForX(sourcePosition.x);
      active.destroy();
      state.active = null;

      const rig = CharacterRig.createStanceRig(
        world, sourcePosition.x, heightAt, terrainAngleAt,
        settings.stanceHalfWidth, settings.pelvisRatio, 0, 0, 0.6,
        settings.bendMode, settings.highSideBend, settings.lowSideBend, collisionGroup
      );
      // rig.hit() switches the articulated body parts to solid terrain collision.
      const target = Vec2(sourcePosition.x, sourcePosition.y + 0.95);
      const original = rig.hull.getPosition();
      const offset = Vec2(target.x - original.x, target.y - original.y);
      for (const body of rig.bodies) {
        const p = body.getPosition();
        body.setTransform(Vec2(p.x + offset.x, p.y + offset.y), body.getAngle());
        body.setLinearVelocity(sourceVelocity);
        body.setAngularVelocity(0);
      }
      tagRagdoll(rig);
      state.rig = rig;
      state.body = rig.hull;
      state.mode = "ragdoll";
      state.ragdollElapsed = 0;
      state.relocatedOnce = false;
      state.stableTime = 0;
      state.grounded = false;
      state.recoveryReason = null;
      rig.hit(impulse, rig.hull, hitPoint);
      return true;
    }

    function update(dt = 1 / 50, direction = null) {
      if (state.mode === "active") {
        state.active.update(dt, state.gettingUp ? 0 : direction);
        state.grounded = state.active.grounded();
        if (state.getUpAnimation) {
          const animation = state.getUpAnimation;
          animation.elapsed += dt;
          const t = Math.max(0, Math.min(1, animation.elapsed / animation.duration));
          const eased = t * t * (3 - 2 * t);
          if (t >= 1) {
            state.getUpAnimation = null;
            state.gettingUp = false;
          }
        }
        return;
      }
      state.ragdollElapsed += dt;
      const rig = state.rig;
      // Preserve the initial loose impact, then add damping as the whole
      // assembly slows so small residual motion can settle instead of hunting.
      // Keep the initial impact loose, then progressively absorb energy.
      // Do not gate damping on current speed: a fast-flailing limb otherwise
      // receives the least damping precisely when it needs the most.
      const settleBlend = Math.max(0, Math.min(1, (state.ragdollElapsed - 0.35) / 1.35));
      const linearDamping = 0.08 + 1.9 * settleBlend;
      const angularDamping = 0.08 + 3.2 * settleBlend;
      for (const body of rig.bodies) {
        body.setLinearDamping(linearDamping);
        body.setAngularDamping(angularDamping);
      }
      CharacterRig.updateRigRecovery(rig, dt, heightAt);
      if (rig.recovering) {
        // Physics owns impact and settling. Once every segment has rested on
        // terrain, hand the captured pose to the deterministic get-up animation.
        recover(false);
        return;
      }
      if (rig.mode === "active" && CharacterRig.rigIsStable(rig)) {
        state.stableTime += dt;
        if (state.stableTime >= 0.3) recover(false);
      } else {
        state.stableTime = 0;
      }
      if (state.ragdollElapsed >= maxRecoverySeconds) {
        const hasTerrainSupport = CharacterRig.hasRigGroundContact(rig);
        const hasCharacterSupport = hasOtherCharacterSupport(rig);
        if (!hasTerrainSupport && hasCharacterSupport) {
          // Another combatant can temporarily catch a falling ragdoll. Do not
          // mistake that support for a fall through the map and teleport it
          // to the highest terrain; let it resume falling if that player moves.
          state.ragdollElapsed = 0;
        } else if (!hasTerrainSupport && !state.relocatedOnce && relocateRigToTerrain(rig)) {
          state.ragdollElapsed = 0;
          state.relocatedOnce = true;
          state.recoveryReason = "terrain-relocation";
          state.stableTime = 0;
        } else {
          recover(true);
        }
      }
    }

    function destroy() {
      if (state.active) state.active.destroy();
      if (state.rig) for (const body of state.rig.bodies) world.destroyBody(body);
      state.active = null;
      state.rig = null;
      state.body = null;
      state.mode = "eliminated";
    }

    return Object.assign(state, {
      enterRagdoll, recover, update, destroy,
      hasOtherCharacterSupport: () => hasOtherCharacterSupport(state.rig),
      setMove(direction, dt) {
        if (state.active) return state.active.setMove(direction, dt);
        return false;
      },
      jump() {
        return state.active ? state.active.jump() : false;
      },
      applyImpulse(impulse) {
        if (state.active) state.active.applyImpulse(impulse);
        else if (state.rig) state.rig.hull.applyLinearImpulse(impulse, state.rig.hull.getWorldCenter(), true);
      },
      muzzlePosition(angle = 0) {
        let shoulder;
        if (state.active) return state.active.muzzlePosition(angle);
        if (state.rig) {
          const pose = poseFromRig(state.rig);
          const hand = Math.cos(angle) >= 0
            ? (pose.rightHand.x >= pose.leftHand.x ? pose.rightHand : pose.leftHand)
            : (pose.rightHand.x <= pose.leftHand.x ? pose.rightHand : pose.leftHand);
          const dx = Math.cos(angle), dy = Math.sin(angle);
          return {
            x: Math.max(0.05, Math.min((options.worldWidth || 24) - 0.05, hand.x + dx * 0.08)),
            y: hand.y + dy * 0.08
          };
        }
        const position = state.body?.getPosition() || Vec2(0, 0);
        return { x: position.x, y: position.y + 0.72 };
      },
      pose() {
        if (!state.active) return null;
        const target = { ...state.active.pose(), healthBarY: state.active.pose().head.y + 0.23 };
        if (!state.getUpAnimation) return target;
        const animation = state.getUpAnimation;
        const t = Math.max(0, Math.min(1, animation.elapsed / animation.duration));
        const eased = t * t * (3 - 2 * t);
        // Start the standing target aligned to the local slope, then smoothly
        // blend back to the normal upright stance as the get-up completes.
        const slopeAlignedTarget = rotatePoseAroundHips(
          target, animation.terrainAngle * (1 - eased)
        );
        return interpolatePose(animation.from, slopeAlignedTarget, eased);
      }
    });
  }

  return { create };
});