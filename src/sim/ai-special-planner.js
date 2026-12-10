(function (root, factory) {
  const dependency = typeof module === "object" && module.exports
    ? require("./ai-knockback.js") : root.AiKnockback;
  const trajectory = typeof module === "object" && module.exports
    ? require("./ai-trajectory.js") : root.AiTrajectory;
  const indirect = typeof module === "object" && module.exports
    ? require("./ai-indirect-damage.js") : root.AiIndirectDamage;
  const api = factory(dependency, trajectory, indirect);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiSpecialPlanner = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiKnockback, AiTrajectory, AiIndirectDamage) {
  "use strict";

  const FORTIFY_HEAL = 25;
  const FORTIFY_WEIGHTS = Object.freeze({ easy: 1.65, medium: 1.15, hard: 0.7 });
  const SHOCKWAVE_RADIUS = 6.2;
  const SHOCKWAVE_STRENGTH = 15;
  const SHOCKWAVE_WEIGHTS = Object.freeze({ easy: 0, medium: 35, hard: 220 });
  const FRIENDLY_EDGE_PENALTY = 55;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function difficulty(value) {
    const key = String(value || "medium").toLowerCase();
    return key === "easy" || key === "hard" ? key : "medium";
  }

  function radialImpulse(origin, target, radius, strength, upwardBias) {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const distance = Math.hypot(dx, dy);
    if (distance > radius) return null;
    const safeDistance = Math.max(0.1, distance);
    const falloff = Math.max(0.25, 1 - distance / radius);
    return Object.freeze({
      x: dx / safeDistance * strength * falloff,
      y: dy / safeDistance * strength * falloff + upwardBias,
      falloff,
      distance
    });
  }

  function evaluateFortify(snapshot, options, level) {
    if (options.characterId !== "rook") return null;
    const health = snapshot.actor.health;
    const maxHealth = snapshot.actor.maxHealth;
    if (!Number.isFinite(health) || !Number.isFinite(maxHealth)) return null;
    const healing = Math.min(FORTIFY_HEAL, Math.max(0, maxHealth - health));
    if (healing < 5) return null;
    const score = healing * FORTIFY_WEIGHTS[level];
    return Object.freeze({
      type: "attack",
      attackType: "special",
      specialBehavior: "fortify",
      targetId: snapshot.actor.id,
      score,
      expectedDamage: 0,
      expectedHealing: healing,
      knockoffScore: 0,
      indirectScore: 0,
      reason: "Fortify restores " + healing + " health"
    });
  }

  function evaluateShockwave(snapshot, options, level) {
    if (options.characterId !== "atlas") return null;
    const weight = SHOCKWAVE_WEIGHTS[level];
    if (weight <= 0) return null;
    const origin = { x: snapshot.actor.x, y: snapshot.actor.y };
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let knockoffValue = 0;
    let affectedEnemies = 0;
    let friendlyPenalty = 0;

    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown) continue;
      const impulse = radialImpulse(origin, enemy.lastKnown,
        SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH, 1.2);
      if (!impulse) continue;
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 1;
      if (confidence <= 0) continue;
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: enemy.lastKnown.x,
        worldWidth,
        impulse
      });
      const probability = confidence * edge.opportunity * 0.72;
      if (probability > 0) {
        knockoffValue += probability;
        affectedEnemies++;
      }
    }

    for (const ally of [snapshot.actor, ...snapshot.allies]) {
      if (!ally || ally.eliminated === true || ally.health === 0) continue;
      const impulse = radialImpulse(origin, ally,
        SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH, 1.2);
      if (!impulse) continue;
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: ally.x,
        worldWidth,
        impulse
      });
      friendlyPenalty += edge.opportunity * FRIENDLY_EDGE_PENALTY * impulse.falloff;
    }

    const knockoffScore = knockoffValue * weight;
    const score = knockoffScore - friendlyPenalty;
    if (score < 1) return null;
    return Object.freeze({
      type: "attack",
      attackType: "special",
      specialBehavior: "shockwave",
      targetId: null,
      score,
      expectedDamage: 0,
      expectedHealing: 0,
      knockoffScore,
      indirectScore: 0,
      affectedEnemies,
      expectedFriendlyKnockoffPenalty: friendlyPenalty,
      reason: "Shockwave may push " + affectedEnemies + " enemy target(s) toward a lethal boundary"
    });
  }


  const FLAME_RANGE = 5.4;
  const FLAME_CONE_DEGREES = 55;
  const FLAME_INNER_RANGE = 2.7;
  const FLAME_INNER_DAMAGE = 50;
  const FLAME_OUTER_DAMAGE = 25;
  const FLAME_FRIENDLY_FIRE_WEIGHT = 1.15;

  function terrainBlocks(snapshot, from, to) {
    const terrain = snapshot.terrain;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(distance / Math.max(0.04, terrain.cellSize * 0.45)));
    for (let step = 1; step < steps; step++) {
      const fraction = step / steps;
      const x = from.x + (to.x - from.x) * fraction;
      const y = from.y + (to.y - from.y) * fraction;
      const column = Math.floor(x / terrain.cellSize);
      const row = Math.floor((y - terrain.originY) / terrain.cellSize);
      if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) continue;
      if (terrain.mask[row * terrain.columns + column]) return true;
    }
    return false;
  }

  function evaluateFlamethrower(snapshot, options, level) {
    if (options.characterId !== "torch") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const confidenceOf = track => Number.isFinite(track.confidence)
      ? Math.max(0, Math.min(1, track.confidence)) : 0.5;
    let best = null;
    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      const origin = { x: actor.x, y: actor.y + 0.65 };
      let expectedDamage = 0;
      let expectedFriendlyDamage = 0;
      let affectedEnemies = 0;
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.05 || distance > FLAME_RANGE) continue;
        const dot = (dx * direction.x + dy * direction.y) / distance;
        if (dot < Math.cos(FLAME_CONE_DEGREES * Math.PI / 360)) continue;
        if (terrainBlocks(snapshot, origin, target)) continue;
        const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
          ? Math.max(0, enemy.uncertaintyRadius) : 1.5;
        const confidence = confidenceOf(enemy);
        const spatialCertainty = 1 / (1 + uncertainty * 0.45);
        const expected = distance <= FLAME_INNER_RANGE ? FLAME_INNER_DAMAGE : FLAME_OUTER_DAMAGE;
        expectedDamage += expected * confidence * spatialCertainty;
        affectedEnemies++;
      }
      for (const ally of allies) {
        const target = { x: ally.x, y: ally.y + 0.65 };
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.05 || distance > FLAME_RANGE) continue;
        const dot = (dx * direction.x + dy * direction.y) / distance;
        if (dot < Math.cos(FLAME_CONE_DEGREES * Math.PI / 360)) continue;
        if (terrainBlocks(snapshot, origin, target)) continue;
        expectedFriendlyDamage += (distance <= FLAME_INNER_RANGE
          ? FLAME_INNER_DAMAGE : FLAME_OUTER_DAMAGE);
      }
      const score = expectedDamage - expectedFriendlyDamage * FLAME_FRIENDLY_FIRE_WEIGHT;
      if (affectedEnemies && score > (best?.score ?? 0)) {
        best = Object.freeze({
          type: "attack",
          attackType: "special",
          specialBehavior: "flamethrower",
          targetId: null,
          angleDegrees,
          score,
          expectedDamage,
          expectedFriendlyDamage,
          affectedEnemies,
          expectedHealing: 0,
          knockoffScore: 0,
          indirectScore: 0,
          reason: "Flamethrower can reach " + affectedEnemies + " enemy target(s)"
        });
      }
    }
    if (!best || best.score < (level === "easy" ? 12 : 8)) return null;
    return best;
  }


  const SNIPER_TORSO_DAMAGE = 50;
  const SNIPER_HEADSHOT_BONUS = 5;
  const SNIPER_FRIENDLY_FIRE_PENALTY = 65;

  function pointSegmentDistance(point, start, end) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared <= 1e-9) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
  }

  function evaluateSniper(snapshot, options, level) {
    if (options.characterId !== "viper") return null;
    const actor = snapshot.actor;
    const maxRange = Math.max(snapshot.settings?.worldWidth || snapshot.terrain.width, snapshot.terrain.width);
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    let best = null;
    for (const enemy of snapshot.enemyTracks) {
      if (!enemy?.lastKnown || !Number.isFinite(enemy.lastKnown.x) ||
          !Number.isFinite(enemy.lastKnown.y)) continue;
      const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
      let angleDegrees = (Math.atan2(target.y - (actor.y + 0.65), target.x - actor.x) * 180 / Math.PI + 360) % 360;
      let origin = muzzleForAngle(snapshot, options, angleDegrees);
      let dx = target.x - origin.x, dy = target.y - origin.y;
      angleDegrees = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      origin = muzzleForAngle(snapshot, options, angleDegrees);
      dx = target.x - origin.x;
      dy = target.y - origin.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.1 || distance > maxRange) continue;
      if (terrainBlocks(snapshot, origin, target)) continue;

      const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
        ? Math.max(0, enemy.uncertaintyRadius) : 2;
      const confidence = Number.isFinite(enemy.confidence)
        ? Math.max(0, Math.min(1, enemy.confidence)) : 0.5;
      const hitProbability = confidence / (1 + uncertainty * 0.8);
      if (hitProbability < (level === "easy" ? 0.22 : 0.12)) continue;

      const friendlyRisk = allies.reduce((risk, ally) => {
        const point = { x: ally.x, y: ally.y + 0.65 };
        const separation = pointSegmentDistance(point, origin, target);
        if (separation > 0.28) return risk;
        return risk + (1 - separation / 0.28);
      }, 0);
      const expectedDamage = hitProbability * (SNIPER_TORSO_DAMAGE + SNIPER_HEADSHOT_BONUS);
      const friendlyPenalty = friendlyRisk * SNIPER_FRIENDLY_FIRE_PENALTY;
      const score = expectedDamage - friendlyPenalty;
      if (score <= 0 || score <= (best?.score ?? 0)) continue;
      best = Object.freeze({
        type: "attack",
        attackType: "special",
        specialBehavior: "sniper",
        targetId: enemy.id || null,
        angleDegrees,
        score,
        expectedDamage,
        hitProbability,
        expectedHealing: 0,
        knockoffScore: 0,
        indirectScore: 0,
        expectedFriendlyDamage: friendlyPenalty,
        reason: "Sniper has a clear line to an observed target"
      });
    }
    return best;
  }


  const MACHINE_GUN_RANGE = 24;
  const MACHINE_GUN_DAMAGE = 10;
  const MACHINE_GUN_SHOTS = 5;
  const SHOTGUN_RANGE = 5;
  const SHOTGUN_PELLETS = 25;
  const SHOTGUN_SPREAD_DEGREES = 40;
  const SHOTGUN_DAMAGE_PER_PELLET = 2;
  const SCATTER_PELLETS = 5;
  const SCATTER_ANGLE_OFFSETS = Object.freeze([-2, -1, 0, 1, 2]);
  const SCATTER_POWER_OFFSETS = Object.freeze([-10, -5, 0, 5, 10]);
  const MULTI_KNOCKOFF_WEIGHTS = Object.freeze({ easy: 0, medium: 20, hard: 55 });
  const MULTI_FRIENDLY_FIRE_WEIGHT = 1.25;

  function trackConfidence(track) {
    return Number.isFinite(track?.confidence)
      ? Math.max(0, Math.min(1, track.confidence)) : 0.5;
  }

  function muzzleForAngle(snapshot, options, angleDegrees) {
    const angle = ((Math.round(angleDegrees) % 360) + 360) % 360;
    const point = options.muzzleByAngle?.get(angle);
    return point ? { x: point.x, y: point.y } :
      { x: snapshot.actor.x, y: snapshot.actor.y + 0.65 };
  }

  function projectOnRay(origin, direction, point) {
    const dx = point.x - origin.x, dy = point.y - origin.y;
    return {
      along: dx * direction.x + dy * direction.y,
      lateral: Math.abs(dx * direction.y - dy * direction.x)
    };
  }

  function evaluateMachineGun(snapshot, options, level) {
    if (options.characterId !== "mortar") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 2) {
      const origin = muzzleForAngle(snapshot, options, angleDegrees);
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      let targetChoice = null;
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
        const projection = projectOnRay(origin, direction, target);
        if (projection.along <= 0 || projection.along > MACHINE_GUN_RANGE ||
            projection.lateral > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
        if (terrainBlocks(snapshot, origin, target)) continue;
        const hitProbability = AiTrajectory.hitProbability(
          projection.lateral,
          Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
          0.46
        ) * trackConfidence(enemy);
        if (hitProbability <= 0.02) continue;
        if (!targetChoice || projection.along < targetChoice.along) {
          targetChoice = { enemy, target, along: projection.along, lateral: projection.lateral, hitProbability };
        }
      }
      if (!targetChoice) continue;

      const allyBlocks = allies.some(ally => {
        const projection = projectOnRay(origin, direction, { x: ally.x, y: ally.y + 0.65 });
        return projection.along > 0 && projection.along < targetChoice.along &&
          projection.along <= MACHINE_GUN_RANGE && projection.lateral <= 0.5 &&
          !terrainBlocks(snapshot, origin, { x: ally.x, y: ally.y + 0.65 });
      });
      if (allyBlocks) continue;

      const expectedDamage = MACHINE_GUN_SHOTS * MACHINE_GUN_DAMAGE * targetChoice.hitProbability;
      const impulseStrength = Math.min(6.5, 3.5 + expectedDamage * 0.06);
      const impulse = {
        x: direction.x * impulseStrength,
        y: direction.y * impulseStrength + 1.8
      };
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: targetChoice.enemy.lastKnown.x, worldWidth, impulse
      });
      const knockoffScore = targetChoice.hitProbability *
        edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
      const score = expectedDamage + knockoffScore;
      if (!best || score > best.score) {
        best = Object.freeze({
          type: "attack", attackType: "special", specialBehavior: "machine-gun",
          targetId: targetChoice.enemy.id || null, angleDegrees, score,
          expectedDamage, hitProbability: targetChoice.hitProbability,
          expectedHealing: 0, knockoffScore, indirectScore: 0,
          expectedFriendlyDamage: 0, affectedEnemies: 1,
          reason: "Machine Gun has a clear five-round lane to an observed target"
        });
      }
    }
    return best;
  }

  function evaluateShotgun(snapshot, options, level) {
    if (options.characterId !== "slingshot") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 2) {
      const origin = muzzleForAngle(snapshot, options, angleDegrees);
      const damageByEnemy = new Map();
      const hitProbabilities = new Map();
      let expectedFriendlyDamage = 0;
      for (let pelletIndex = 0; pelletIndex < SHOTGUN_PELLETS; pelletIndex++) {
        const offset = (pelletIndex / (SHOTGUN_PELLETS - 1) - 0.5) * SHOTGUN_SPREAD_DEGREES;
        const radians = (angleDegrees + offset) * Math.PI / 180;
        const direction = { x: Math.cos(radians), y: Math.sin(radians) };
        let nearest = null;
        for (const enemy of enemies) {
          const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
          const projection = projectOnRay(origin, direction, target);
          if (projection.along <= 0 || projection.along > SHOTGUN_RANGE ||
              projection.lateral > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
          if (terrainBlocks(snapshot, origin, target)) continue;
          const probability = AiTrajectory.hitProbability(
            projection.lateral,
            Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
            0.46
          ) * trackConfidence(enemy);
          if (probability <= 0.02) continue;
          if (!nearest || projection.along < nearest.along) {
            nearest = { enemy, along: projection.along, probability };
          }
        }
        const blockingAlly = allies.some(ally => {
          const target = { x: ally.x, y: ally.y + 0.65 };
          const projection = projectOnRay(origin, direction, target);
          return projection.along > 0 && projection.along <= SHOTGUN_RANGE &&
            projection.lateral <= 0.5 && (!nearest || projection.along < nearest.along) &&
            !terrainBlocks(snapshot, origin, target);
        });
        if (blockingAlly) {
          expectedFriendlyDamage += SHOTGUN_DAMAGE_PER_PELLET;
          continue;
        }
        if (!nearest) continue;
        damageByEnemy.set(nearest.enemy,
          (damageByEnemy.get(nearest.enemy) || 0) +
          SHOTGUN_DAMAGE_PER_PELLET * nearest.probability);
        const previousMiss = hitProbabilities.get(nearest.enemy) ?? 1;
        hitProbabilities.set(nearest.enemy, previousMiss * (1 - nearest.probability));
      }

      let expectedDamage = 0;
      let knockoffScore = 0;
      let affectedEnemies = 0;
      for (const [enemy, damage] of damageByEnemy) {
        expectedDamage += Math.min(50, damage);
        const anyHitProbability = 1 - (hitProbabilities.get(enemy) ?? 1);
        if (anyHitProbability > 0.02) affectedEnemies++;
        const radians = angleDegrees * Math.PI / 180;
        const impulse = { x: Math.cos(radians) * 10, y: Math.sin(radians) * 10 + 3 };
        const edge = AiKnockback.scoreEdgeKnockoff({
          targetX: enemy.lastKnown.x, worldWidth, impulse
        });
        knockoffScore += anyHitProbability * edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
      }
      const score = expectedDamage + knockoffScore -
        expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
      if (affectedEnemies && score > (best?.score ?? 0)) {
        best = Object.freeze({
          type: "attack", attackType: "special", specialBehavior: "shotgun",
          targetId: null, angleDegrees, score, expectedDamage, knockoffScore,
          indirectScore: 0, expectedHealing: 0, expectedFriendlyDamage,
          affectedEnemies,
          reason: "Shotgun spread covers " + affectedEnemies + " observed target(s)"
        });
      }
    }
    return best;
  }

  function evaluateScatter(snapshot, options, level) {
    if (options.characterId !== "sprocket") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      for (const centerPower of [35, 50, 65, 80, 95, 100]) {
        const damageByEnemy = new Map();
        const hitProbabilities = new Map();
        const impactByEnemy = new Map();
        let expectedFriendlyDamage = 0;
        let validPellets = 0;
        for (let pelletIndex = 0; pelletIndex < SCATTER_PELLETS; pelletIndex++) {
          const pelletAngle = angleDegrees + SCATTER_ANGLE_OFFSETS[pelletIndex];
          const power = Math.max(10, Math.min(100, centerPower + SCATTER_POWER_OFFSETS[pelletIndex]));
          const launch = AiTrajectory.findClearLaunchOrigin(
            muzzle, pelletAngle, snapshot.terrain, 0.13, 1.8
          );
          if (!launch) continue;
          const path = AiTrajectory.simulate({
            origin: launch, angle: pelletAngle, power, terrain: snapshot.terrain,
            worldWidth, gravity: 10, timeStep: 1 / 50, maxTime: 6,
            projectileRadius: 0.075
          });
          validPellets++;
          let nearest = null;
          for (const enemy of enemies) {
            const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72 };
            const closest = AiTrajectory.closestApproach(path.points, target);
            if (closest.time > path.impact.time ||
                closest.distance > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
            const probability = AiTrajectory.hitProbability(
              closest.distance,
              Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
              0.46
            ) * trackConfidence(enemy);
            if (probability <= 0.02) continue;
            if (!nearest || closest.time < nearest.time) {
              nearest = { enemy, closest, time: closest.time, probability };
            }
          }
          const blockingAlly = allies.some(ally => {
            const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
            return closest.time <= path.impact.time && closest.time <= (nearest?.time ?? Infinity) &&
              closest.distance <= 0.5;
          });
          if (blockingAlly) {
            expectedFriendlyDamage += 10;
            continue;
          }
          if (!nearest) continue;
          damageByEnemy.set(nearest.enemy,
            (damageByEnemy.get(nearest.enemy) || 0) + 10 * nearest.probability);
          const previousMiss = hitProbabilities.get(nearest.enemy) ?? 1;
          hitProbabilities.set(nearest.enemy, previousMiss * (1 - nearest.probability));
          impactByEnemy.set(nearest.enemy, { x: nearest.closest.x, y: nearest.closest.y });
        }
        if (!validPellets) continue;

        let expectedDamage = 0;
        let knockoffScore = 0;
        let affectedEnemies = 0;
        for (const [enemy, damage] of damageByEnemy) {
          expectedDamage += Math.min(50, damage);
          const anyHitProbability = 1 - (hitProbabilities.get(enemy) ?? 1);
          if (anyHitProbability > 0.02) affectedEnemies++;
          const estimatedImpulse = AiKnockback.estimateDirectHitImpulse({
            target: { x: enemy.lastKnown.x, y: enemy.lastKnown.y },
            impact: impactByEnemy.get(enemy) || { x: enemy.lastKnown.x, y: enemy.lastKnown.y }
          });
          const edge = AiKnockback.scoreEdgeKnockoff({
            targetX: enemy.lastKnown.x, worldWidth, impulse: estimatedImpulse
          });
          knockoffScore += anyHitProbability * edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
        }
        const score = expectedDamage + knockoffScore -
          expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
        if (affectedEnemies && score > (best?.score ?? 0)) {
          best = Object.freeze({
            type: "attack", attackType: "special", specialBehavior: "scatter",
            targetId: null, angleDegrees, power: centerPower, score,
            expectedDamage, knockoffScore, indirectScore: 0, expectedHealing: 0,
            expectedFriendlyDamage, affectedEnemies,
            reason: "Scatter Shot places multiple ballistic rounds along a tight spread"
          });
        }
      }
    }
    return best;
  }


  const HOMING_DAMAGE = 20;
  const HOMING_TURN_RATE_DEGREES = 85;
  const HOMING_TIME_STEP = 1 / 50;
  const HOMING_MAX_TIME = 5;
  const HOMING_HIT_RADIUS = 0.46;
  const HOMING_FRIENDLY_RADIUS = 0.42;

  function simulateHomingPath(snapshot, launch, angleDegrees, power, target, worldWidth) {
    const gravity = 10;
    const radians = angleDegrees * Math.PI / 180;
    const speed = Math.sqrt(worldWidth * gravity) * (power / 100);
    const initialVx = Math.cos(radians) * speed;
    const initialVy = Math.sin(radians) * speed;
    const apexTime = initialVy > 0 ? initialVy / gravity : 0;

    if (apexTime > 0) {
      const ascent = AiTrajectory.simulate({
        origin: launch, angle: angleDegrees, power, terrain: snapshot.terrain,
        worldWidth, gravity, timeStep: HOMING_TIME_STEP,
        maxTime: apexTime, projectileRadius: 0.105
      });
      if (ascent.impact.type !== "timeout" &&
          ascent.impact.time < apexTime - HOMING_TIME_STEP * 0.5) return null;
    }

    let x = launch.x + initialVx * apexTime;
    let y = launch.y + initialVy * apexTime - 0.5 * gravity * apexTime * apexTime;
    let vx = initialVx;
    let vy = apexTime > 0 ? 0 : initialVy;
    const points = [{ x, y, time: apexTime }];
    const maxTurn = HOMING_TURN_RATE_DEGREES * Math.PI / 180 * HOMING_TIME_STEP;

    for (let step = 0; step < HOMING_MAX_TIME / HOMING_TIME_STEP; step++) {
      vy -= gravity * HOMING_TIME_STEP;
      const currentSpeed = Math.hypot(vx, vy);
      const currentAngle = Math.atan2(vy, vx);
      const desired = Math.atan2(target.y - y, target.x - x);
      let delta = Math.atan2(Math.sin(desired - currentAngle), Math.cos(desired - currentAngle));
      delta = Math.max(-maxTurn, Math.min(maxTurn, delta));
      const nextAngle = currentAngle + delta;
      vx = Math.cos(nextAngle) * currentSpeed;
      vy = Math.sin(nextAngle) * currentSpeed;
      const next = {
        x: x + vx * HOMING_TIME_STEP,
        y: y + vy * HOMING_TIME_STEP
      };
      if (next.x < 0 || next.x > worldWidth ||
          next.y < snapshot.terrain.originY - 1) break;
      if (terrainBlocks(snapshot, { x, y }, next)) break;
      const time = apexTime + (step + 1) * HOMING_TIME_STEP;
      points.push({ x: next.x, y: next.y, time });
      if (Math.hypot(next.x - target.x, next.y - target.y) <= HOMING_HIT_RADIUS) break;
      x = next.x;
      y = next.y;
    }
    return points;
  }

  function evaluateHoming(snapshot, options, level) {
    if (options.characterId !== "flint") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      for (const power of [35, 50, 65, 80, 95, 100]) {
        const launch = AiTrajectory.findClearLaunchOrigin(
          muzzle, angleDegrees, snapshot.terrain, 0.13, 1.8
        );
        if (!launch) continue;
        const radians = angleDegrees * Math.PI / 180;
        const speed = Math.sqrt(worldWidth * 10) * (power / 100);
        const apexTime = Math.max(0, Math.sin(radians) * speed / 10);
        const apex = {
          x: launch.x + Math.cos(radians) * speed * apexTime,
          y: launch.y + Math.sin(radians) * speed * apexTime -
            5 * apexTime * apexTime
        };
        const targetTrack = enemies
          .map(enemy => ({
            enemy,
            acquisitionPoint: { x: enemy.lastKnown.x, y: enemy.lastKnown.y },
            point: { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.55 }
          }))
          .sort((a, b) =>
            Math.hypot(a.acquisitionPoint.x - apex.x, a.acquisitionPoint.y - apex.y) -
            Math.hypot(b.acquisitionPoint.x - apex.x, b.acquisitionPoint.y - apex.y)
          )[0];
        if (!targetTrack) continue;

        const path = simulateHomingPath(
          snapshot, launch, angleDegrees, power, targetTrack.point, worldWidth
        );
        if (!path || path.length < 2) continue;
        const closest = AiTrajectory.closestApproach(path, targetTrack.point);
        const confidence = trackConfidence(targetTrack.enemy);
        const uncertainty = Number.isFinite(targetTrack.enemy.uncertaintyRadius)
          ? Math.max(0, targetTrack.enemy.uncertaintyRadius) : 2;
        const hitProbability = AiTrajectory.hitProbability(
          closest.distance, uncertainty, HOMING_HIT_RADIUS
        ) * confidence;
        if (hitProbability < (level === "easy" ? 0.16 : 0.1)) continue;

        const friendlyRisk = allies.reduce((risk, ally) => {
          const approach = AiTrajectory.closestApproach(path, { x: ally.x, y: ally.y + 0.55 });
          if (approach.time > closest.time || approach.distance > HOMING_FRIENDLY_RADIUS) return risk;
          return risk + Math.max(0, 1 - approach.distance / HOMING_FRIENDLY_RADIUS);
        }, 0);
        const expectedFriendlyDamage = friendlyRisk * HOMING_DAMAGE;
        const expectedDamage = HOMING_DAMAGE * hitProbability;
        const score = expectedDamage - expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
        if (score <= 0 || score <= (best?.score ?? 0)) continue;
        best = Object.freeze({
          type: "attack", attackType: "special", specialBehavior: "homing",
          targetId: targetTrack.enemy.id || null, angleDegrees, power, score,
          expectedDamage, hitProbability, expectedFriendlyDamage,
          expectedHealing: 0, knockoffScore: 0, indirectScore: 0,
          affectedEnemies: 1,
          reason: "Homing Shot can acquire the nearest observed target at its apex"
        });
      }
    }
    return best;
  }


  const CLUSTER_BOMBLETS = 5;
  const CLUSTER_BOUNCE_LIMIT = 3;
  const CLUSTER_BLAST_RADIUS = 2.7;
  const CLUSTER_MAX_DAMAGE = 34;
  const CLUSTER_GRAVITY_SCALE = 0.72;
  const CLUSTER_TIME_STEP = 1 / 50;
  const CLUSTER_MAX_TIME = 4.2;
  const CLUSTER_KNOCKOFF_WEIGHT = 0.15;

  function simulateClusterBomblet(snapshot, origin, velocity, sampleIndex, allies, enemies) {
    let x = origin.x, y = origin.y;
    let vx = velocity.x, vy = velocity.y;
    let bounces = 0;
    const sampleOffsets = [-0.06, 0, 0.06];
    const sampleSpeeds = [5.6, 6.4, 7.2];
    const sampleLifts = [0.4, 0.9, 1.4];
    const dt = CLUSTER_TIME_STEP;
    let elapsed = 0;

    while (elapsed < CLUSTER_MAX_TIME) {
      vy -= 10 * CLUSTER_GRAVITY_SCALE * dt;
      const next = { x: x + vx * dt, y: y + vy * dt };
      const terrainContact = terrainBlocks(snapshot, { x, y }, next);
      let enemyContact = false;
      let allyContact = false;
      for (const enemy of enemies) {
        if (Math.hypot(enemy.lastKnown.x - next.x, enemy.lastKnown.y - next.y) <= 0.52) {
          enemyContact = true;
          break;
        }
      }
      for (const ally of allies) {
        if (Math.hypot(ally.x - next.x, ally.y - next.y) <= 0.52) {
          allyContact = true;
          break;
        }
      }
      const hazardContact = snapshot.settings?.hazardsEnabled !== false &&
        [...snapshot.hazards.barrels, ...snapshot.hazards.mines.filter(mine => mine.armed)]
          .some(hazard => Math.hypot(hazard.x - next.x, hazard.y - next.y) <= hazard.radius + 0.14);

      if (enemyContact || allyContact || hazardContact) {
        return Object.freeze({ x: next.x, y: next.y, contact: enemyContact ? "enemy" : allyContact ? "ally" : hazardContact ? "hazard" : null });
      }
      if (terrainContact) {
        bounces++;
        if (bounces >= CLUSTER_BOUNCE_LIMIT) {
          return Object.freeze({ x, y, contact: null });
        }
        vy = Math.abs(vy) * 0.92;
      } else {
        x = next.x;
        y = next.y;
      }
      elapsed += dt;
      if (x < 0 || x > snapshot.terrain.width ||
          y < snapshot.terrain.originY - 1) break;
    }
    return Object.freeze({ x, y, contact: null });
  }

  function evaluateCluster(snapshot, options, level) {
    if (options.characterId !== "quarry") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 10) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      const launch = AiTrajectory.findClearLaunchOrigin(
        muzzle, angleDegrees, snapshot.terrain, 0.13, 1.8
      );
      if (!launch) continue;
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      for (const power of [40, 60, 80, 100]) {
        const path = AiTrajectory.simulate({
          origin: launch, angle: angleDegrees, power, terrain: snapshot.terrain,
          worldWidth, gravity: 10, timeStep: CLUSTER_TIME_STEP,
          maxTime: 6, projectileRadius: 0.13
        });
        if (path.impact.type === "timeout") continue;

        let clusterPoint = { x: path.impact.x, y: path.impact.y };
        let directDamage = 0;
        let directFriendlyPenalty = 0;
        let directTarget = null;
        let directTime = Infinity;
        for (const enemy of enemies) {
          const closest = AiTrajectory.closestApproach(path.points, {
            x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72
          });
          if (closest.time > path.impact.time || closest.distance > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
          const probability = AiTrajectory.hitProbability(
            closest.distance,
            Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
            0.46
          ) * trackConfidence(enemy);
          if (probability > 0.02 && closest.time < directTime) {
            directTime = closest.time;
            directTarget = enemy;
            clusterPoint = { x: closest.x, y: closest.y };
            directDamage = 8 * probability;
          }
        }
        let directAlly = null;
        for (const ally of allies) {
          const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
          if (closest.time <= path.impact.time && closest.distance <= 0.5 &&
              closest.time < directTime && (!directAlly || closest.time < directAlly.time)) {
            directAlly = { ally, closest, time: closest.time };
          }
        }
        if (directAlly) {
          directTarget = null;
          directDamage = 0;
          clusterPoint = { x: directAlly.closest.x, y: directAlly.closest.y };
          directFriendlyPenalty = 8;
        }

        const launchPoint = { x: clusterPoint.x, y: clusterPoint.y + 0.22 };
        const baseAngle = Math.atan2(direction.y, direction.x);
        const damageByEnemy = new Map();
        if (directTarget && directDamage > 0) damageByEnemy.set(directTarget, directDamage);
        let expectedFriendlyDamage = directFriendlyPenalty;
        let knockoffScore = 0;
        const sampleCount = 3;

        for (let bombletIndex = 0; bombletIndex < CLUSTER_BOMBLETS; bombletIndex++) {
          const fanCenter = (bombletIndex - 2) * 0.48;
          for (let sample = 0; sample < sampleCount; sample++) {
            const fan = fanCenter + [-0.09, 0, 0.09][sample];
            const speed = [5.6, 6.4, 7.2][sample];
            const extraLift = [0.4, 0.9, 1.4][sample];
            const bombletAngle = baseAngle + fan;
            const velocity = {
              x: Math.cos(bombletAngle) * speed,
              y: Math.max(2.2, Math.sin(bombletAngle) * speed + 2 + extraLift)
            };
            const blast = simulateClusterBomblet(
              snapshot, launchPoint, velocity, sample, allies, enemies
            );

            for (const enemy of enemies) {
              const dx = enemy.lastKnown.x - blast.x;
              const dy = enemy.lastKnown.y - blast.y;
              const distance = Math.hypot(dx, dy);
              if (distance > CLUSTER_BLAST_RADIUS) continue;
              const rawDamage = Math.max(0, Math.round(
                CLUSTER_MAX_DAMAGE * (1 - distance / CLUSTER_BLAST_RADIUS)
              ));
              if (rawDamage <= 0) continue;
              const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
                ? Math.max(0, enemy.uncertaintyRadius) : 1.5;
              const probability = AiTrajectory.hitProbability(
                distance, uncertainty, CLUSTER_BLAST_RADIUS
              ) * trackConfidence(enemy);
              const expected = rawDamage * probability / sampleCount;
              damageByEnemy.set(enemy, (damageByEnemy.get(enemy) || 0) + expected);

              const falloff = Math.max(0, 1 - distance / CLUSTER_BLAST_RADIUS);
              const safeDistance = Math.max(0.1, distance);
              const impulse = {
                x: dx / safeDistance * 11.5 * falloff,
                y: dy / safeDistance * 11.5 * falloff + 2.2
              };
              const edge = AiKnockback.scoreEdgeKnockoff({
                targetX: enemy.lastKnown.x, worldWidth, impulse
              });
              knockoffScore += probability * edge.opportunity *
                MULTI_KNOCKOFF_WEIGHTS[level] * CLUSTER_KNOCKOFF_WEIGHT / sampleCount;
            }

            for (const ally of allies) {
              const distance = Math.hypot(ally.x - blast.x, ally.y - blast.y);
              if (distance > CLUSTER_BLAST_RADIUS) continue;
              expectedFriendlyDamage += Math.max(0, Math.round(
                CLUSTER_MAX_DAMAGE * (1 - distance / CLUSTER_BLAST_RADIUS)
              )) / sampleCount;
            }
          }
        }

        let expectedDamage = 0;
        let affectedEnemies = 0;
        for (const damage of damageByEnemy.values()) {
          expectedDamage += Math.min(100, damage);
          if (damage > 1) affectedEnemies++;
        }
        const score = expectedDamage + knockoffScore -
          expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
        if (affectedEnemies && score > (best?.score ?? 0)) {
          best = Object.freeze({
            type: "attack", attackType: "special", specialBehavior: "cluster",
            targetId: directTarget?.id || null, angleDegrees, power, score,
            expectedDamage, expectedFriendlyDamage, knockoffScore,
            indirectScore: 0, expectedHealing: 0, affectedEnemies,
            estimatedImpact: Object.freeze({ x: clusterPoint.x, y: clusterPoint.y }),
            reason: "Cluster releases five bouncing bomblets across the estimated impact area"
          });
        }
      }
    }
    return best;
  }


  function terrainSolidAt(snapshot, x, y, radius = 0.13) {
    const terrain = snapshot.terrain;
    const cellAt = (px, py) => {
      if (px < 0 || px >= terrain.width || py < terrain.originY ||
          py >= terrain.originY + terrain.height) return false;
      const column = Math.floor(px / terrain.cellSize);
      const row = Math.floor((py - terrain.originY) / terrain.cellSize);
      return column >= 0 && column < terrain.columns &&
        row >= 0 && row < terrain.rows &&
        terrain.mask[row * terrain.columns + column] === 1;
    };
    if (cellAt(x, y)) return true;
    const diagonal = radius * Math.SQRT1_2;
    return [
      [radius, 0], [-radius, 0], [0, radius], [0, -radius],
      [diagonal, diagonal], [diagonal, -diagonal],
      [-diagonal, diagonal], [-diagonal, -diagonal]
    ].some(([dx, dy]) => cellAt(x + dx, y + dy));
  }

  function firstTerrainPoint(snapshot, from, to, radius = 0.13) {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const spacing = Math.max(0.0125, snapshot.terrain.cellSize * 0.45);
    const samples = Math.max(1, Math.ceil(distance / spacing));
    for (let index = 1; index <= samples; index++) {
      const fraction = index / samples;
      const point = {
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction
      };
      if (terrainSolidAt(snapshot, point.x, point.y, radius)) return point;
    }
    return null;
  }

  function simulateBunkerBuster(snapshot, origin, angleDegrees, power, worldWidth) {
    const gravity = 10;
    const radians = angleDegrees * Math.PI / 180;
    const speed = Math.sqrt(worldWidth * gravity) * (power / 100);
    const vx = Math.cos(radians) * speed;
    let vy = Math.sin(radians) * speed;
    let x = origin.x, y = origin.y, elapsed = 0;
    let penetrationRemaining = 3;
    const points = [{ x, y, time: 0 }];
    const dt = 1 / 50;

    while (elapsed < 6) {
      const nextVy = vy - gravity * dt;
      const next = { x: x + vx * dt, y: y + nextVy * dt };
      const collision = firstTerrainPoint(snapshot, { x, y }, next, 0.13);
      elapsed += dt;
      if (collision && penetrationRemaining > 0) {
        const currentSpeed = Math.max(0.001, Math.hypot(vx, nextVy));
        const direction = { x: vx / currentSpeed, y: nextVy / currentSpeed };
        points.push({ x: collision.x, y: collision.y, time: elapsed });
        const tunnelDistance = penetrationRemaining + 0.38;
        x = collision.x + direction.x * tunnelDistance;
        y = collision.y + direction.y * tunnelDistance;
        vy = nextVy;
        points.push({ x, y, time: elapsed });
        penetrationRemaining = 0;
        continue;
      }
      if (collision) {
        points.push({ x: collision.x, y: collision.y, time: elapsed });
        return Object.freeze({
          points: Object.freeze(points.map(point => Object.freeze(point))),
          impact: Object.freeze({ type: "terrain", x: collision.x, y: collision.y, time: elapsed })
        });
      }
      x = next.x;
      y = next.y;
      vy = nextVy;
      points.push({ x, y, time: elapsed });
      if (x < 0 || x > worldWidth || y < snapshot.terrain.originY - 1) {
        return Object.freeze({
          points: Object.freeze(points.map(point => Object.freeze(point))),
          impact: Object.freeze({ type: "boundary", x, y, time: elapsed })
        });
      }
    }
    return Object.freeze({
      points: Object.freeze(points.map(point => Object.freeze(point))),
      impact: Object.freeze({ type: "timeout", x, y, time: elapsed })
    });
  }

  function evaluateExplosiveSpecial(snapshot, options, level, behavior) {
    const isGrenade = behavior === "grenade";
    const expectedCharacter = isGrenade ? "grenade" : "tank";
    if (options.characterId !== expectedCharacter) return null;
    const blastRadius = isGrenade ? 5.2 : 6.5;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      const launch = AiTrajectory.findClearLaunchOrigin(
        muzzle, angleDegrees, snapshot.terrain, 0.13, 1.8
      );
      if (!launch) continue;
      for (const basePower of [35, 50, 65, 80, 95, 100]) {
        const launchPower = isGrenade ? basePower * Math.sqrt(0.5) : basePower;
        const path = isGrenade
          ? AiTrajectory.simulate({
              origin: launch, angle: angleDegrees, power: launchPower,
              terrain: snapshot.terrain, worldWidth, gravity: 10,
              timeStep: 1 / 50, maxTime: 6, projectileRadius: 0.105
            })
          : simulateBunkerBuster(snapshot, launch, angleDegrees, launchPower, worldWidth);

        let blastPoint = { x: path.impact.x, y: path.impact.y };
        let directTarget = null;
        let directProbability = 0;
        let directTime = Infinity;
        for (const enemy of enemies) {
          const closest = AiTrajectory.closestApproach(path.points, {
            x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72
          });
          if (closest.time > path.impact.time ||
              closest.distance > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
          const probability = AiTrajectory.hitProbability(
            closest.distance,
            Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
            0.46
          ) * trackConfidence(enemy);
          if (probability > 0.02 && closest.time < directTime) {
            directTime = closest.time;
            directTarget = enemy;
            directProbability = probability;
            blastPoint = { x: closest.x, y: closest.y };
          }
        }

        let directFriendlyDamage = 0;
        let directAlly = null;
        for (const ally of allies) {
          const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
          if (closest.time <= path.impact.time && closest.distance <= 0.5 &&
              closest.time < directTime && (!directAlly || closest.time < directAlly.time)) {
            directAlly = { closest, time: closest.time };
          }
        }
        if (directAlly) {
          directTarget = null;
          directProbability = 0;
          blastPoint = { x: directAlly.closest.x, y: directAlly.closest.y };
          directFriendlyDamage = 11;
        }
        if (path.impact.type === "timeout" && !directTarget && !directAlly) continue;

        const blast = AiIndirectDamage.scoreBlast({
          point: blastPoint, enemyTracks: enemies, allies, blastRadius
        });
        const directBonus = directTarget ? 11 * directProbability : 0;
        const expectedDamage = blast.expectedEnemyDamage + directBonus;
        const expectedFriendlyDamage = blast.expectedFriendlyDamage + directFriendlyDamage;
        let knockoffScore = 0;
        for (const enemy of enemies) {
          const estimate = AiIndirectDamage.estimateBlastDamage({
            point: blastPoint, track: enemy, blastRadius
          });
          if (estimate.probability <= 0 || estimate.distance > blastRadius) continue;
          const dx = enemy.lastKnown.x - blastPoint.x;
          const dy = enemy.lastKnown.y - blastPoint.y;
          const distance = Math.max(0.1, estimate.distance);
          const falloff = Math.max(0, 1 - distance / blastRadius);
          const impulse = {
            x: dx / distance * 11 * falloff,
            y: dy / distance * 11 * falloff + 0.5
          };
          const edge = AiKnockback.scoreEdgeKnockoff({
            targetX: enemy.lastKnown.x, worldWidth, impulse
          });
          knockoffScore += estimate.probability * edge.opportunity *
            MULTI_KNOCKOFF_WEIGHTS[level] * 0.25;
        }
        const score = expectedDamage + knockoffScore -
          expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
        const affectedEnemies = blast.enemies.filter(item => item.expectedDamage > 1).length;
        if ((affectedEnemies || directTarget) && score > (best?.score ?? 0)) {
          best = Object.freeze({
            type: "attack", attackType: "special", specialBehavior: behavior,
            targetId: directTarget?.id || null, angleDegrees, power: basePower,
            score, expectedDamage, expectedFriendlyDamage, knockoffScore,
            indirectScore: 0, expectedHealing: 0,
            affectedEnemies: Math.max(affectedEnemies, directTarget ? 1 : 0),
            estimatedImpact: Object.freeze({ x: blastPoint.x, y: blastPoint.y }),
            reason: isGrenade
              ? "Grenade blast covers the observed target area"
              : "Bunker Buster penetrates terrain before its large blast"
          });
        }
      }
    }
    return best;
  }

  function evaluateGrenade(snapshot, options, level) {
    return evaluateExplosiveSpecial(snapshot, options, level, "grenade");
  }

  function evaluateBunkerBuster(snapshot, options, level) {
    return evaluateExplosiveSpecial(snapshot, options, level, "bunker-buster");
  }


  function evaluateTerrainSaw(snapshot, options, level) {
    if (options.characterId !== "butcher") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    const maxRange = Math.hypot(worldWidth, snapshot.terrain.height) * 1.5;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 2) {
      const origin = muzzleForAngle(snapshot, options, angleDegrees);
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      let nearest = null;
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
        const projection = projectOnRay(origin, direction, target);
        if (projection.along <= 0 || projection.along > maxRange ||
            projection.lateral > 0.48 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
        const probability = AiTrajectory.hitProbability(
          projection.lateral,
          Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
          0.48
        ) * trackConfidence(enemy);
        if (probability <= 0.02) continue;
        if (!nearest || projection.along < nearest.along) {
          nearest = { enemy, along: projection.along, probability };
        }
      }
      if (!nearest) continue;
      const allyBlocks = allies.some(ally => {
        const projection = projectOnRay(origin, direction, { x: ally.x, y: ally.y + 0.65 });
        return projection.along > 0 && projection.along < nearest.along &&
          projection.lateral <= 0.5;
      });
      if (allyBlocks) continue;

      const expectedDamage = 40 * nearest.probability;
      const impulse = { x: direction.x * 16, y: direction.y * 16 + 2.5 };
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: nearest.enemy.lastKnown.x, worldWidth, impulse
      });
      const knockoffScore = nearest.probability *
        edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
      const score = expectedDamage + knockoffScore;
      if (!best || score > best.score) {
        best = Object.freeze({
          type: "attack", attackType: "special", specialBehavior: "terrain-saw",
          targetId: nearest.enemy.id || null, angleDegrees, score,
          expectedDamage, hitProbability: nearest.probability,
          expectedFriendlyDamage: 0, knockoffScore, indirectScore: 0,
          expectedHealing: 0, affectedEnemies: 1,
          reason: "Saw cuts through terrain along a straight line to the observed target"
        });
      }
    }
    return best;
  }

  function simulateRicochet(snapshot, origin, angleDegrees, worldWidth) {
    const radians = angleDegrees * Math.PI / 180;
    const speed = Math.sqrt(worldWidth * 10) * 0.65;
    let vx = Math.cos(radians) * speed;
    let vy = Math.sin(radians) * speed;
    let x = origin.x, y = origin.y, elapsed = 0;
    let bouncesRemaining = 1;
    const points = [{ x, y, time: 0 }];
    const dt = 1 / 50;

    while (elapsed < 6) {
      const nextVy = vy - 10 * dt;
      const next = { x: x + vx * dt, y: y + nextVy * dt };
      const collision = firstTerrainPoint(snapshot, { x, y }, next, 0.19);
      elapsed += dt;
      if (collision) {
        if (bouncesRemaining > 0) {
          const heights = snapshot.terrain.surfaceHeights || [];
          const column = Math.max(1, Math.min(heights.length - 2,
            Math.floor(collision.x / snapshot.terrain.cellSize)));
          const slope = heights.length > 2
            ? Math.atan2(heights[column + 1] - heights[column - 1],
              2 * snapshot.terrain.cellSize) : 0;
          let normal = { x: -Math.sin(slope), y: Math.cos(slope) };
          const dot = vx * normal.x + nextVy * normal.y;
          if (dot > 0) normal = { x: -normal.x, y: -normal.y };
          const adjustedDot = vx * normal.x + nextVy * normal.y;
          const reflected = {
            x: (vx - 2 * adjustedDot * normal.x) * 0.82,
            y: (nextVy - 2 * adjustedDot * normal.y) * 0.82
          };
          points.push({ x: collision.x, y: collision.y, time: elapsed });
          x = collision.x + normal.x * 0.24;
          y = collision.y + normal.y * 0.24;
          vx = reflected.x;
          vy = reflected.y;
          points.push({ x, y, time: elapsed });
          bouncesRemaining--;
          continue;
        }
        points.push({ x: collision.x, y: collision.y, time: elapsed });
        return Object.freeze({
          points: Object.freeze(points.map(point => Object.freeze(point))),
          impact: Object.freeze({ type: "terrain", x: collision.x, y: collision.y, time: elapsed })
        });
      }
      x = next.x;
      y = next.y;
      vy = nextVy;
      points.push({ x, y, time: elapsed });
      if (x < 0 || x > worldWidth || y < snapshot.terrain.originY - 1) {
        return Object.freeze({
          points: Object.freeze(points.map(point => Object.freeze(point))),
          impact: Object.freeze({ type: "boundary", x, y, time: elapsed })
        });
      }
    }
    return Object.freeze({
      points: Object.freeze(points.map(point => Object.freeze(point))),
      impact: Object.freeze({ type: "timeout", x, y, time: elapsed })
    });
  }

  function evaluateRicochet(snapshot, options, level) {
    if (options.characterId !== "buzzsaw") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      const launch = AiTrajectory.findClearLaunchOrigin(
        muzzle, angleDegrees, snapshot.terrain, 0.19, 1.8
      );
      if (!launch) continue;
      const path = simulateRicochet(snapshot, launch, angleDegrees, worldWidth);
      let nearest = null;
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72 };
        const closest = AiTrajectory.closestApproach(path.points, target);
        if (closest.time > path.impact.time ||
            closest.distance > 0.46 + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
        const probability = AiTrajectory.hitProbability(
          closest.distance,
          Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
          0.46
        ) * trackConfidence(enemy);
        if (probability > 0.02 && (!nearest || closest.time < nearest.closest.time)) {
          nearest = { enemy, closest, probability };
        }
      }
      if (!nearest) continue;
      const allyBlocks = allies.some(ally => {
        const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
        return closest.time <= nearest.closest.time && closest.distance <= 0.5;
      });
      if (allyBlocks) continue;

      const expectedDamage = 40 * nearest.probability;
      const impulse = AiKnockback.estimateDirectHitImpulse({
        target: { x: nearest.enemy.lastKnown.x, y: nearest.enemy.lastKnown.y },
        impact: { x: nearest.closest.x, y: nearest.closest.y }
      });
      const edge = AiKnockback.scoreEdgeKnockoff({
        targetX: nearest.enemy.lastKnown.x, worldWidth, impulse
      });
      const knockoffScore = nearest.probability *
        edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
      const score = expectedDamage + knockoffScore;
      if (!best || score > best.score) {
        best = Object.freeze({
          type: "attack", attackType: "special", specialBehavior: "ricochet",
          targetId: nearest.enemy.id || null, angleDegrees, score,
          expectedDamage, hitProbability: nearest.probability,
          expectedFriendlyDamage: 0, knockoffScore, indirectScore: 0,
          expectedHealing: 0, affectedEnemies: 1,
          reason: "Ricochet can strike an observed target after its terrain bounce"
        });
      }
    }
    return best;
  }


  function evaluateMine(snapshot, options, level) {
    if (options.characterId !== "fuse") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      const launch = AiTrajectory.findClearLaunchOrigin(
        muzzle, angleDegrees, snapshot.terrain, 0.105, 1.8
      );
      if (!launch) continue;
      for (const power of [35, 50, 65, 80, 95, 100]) {
        const path = AiTrajectory.simulate({
          origin: launch, angle: angleDegrees, power, terrain: snapshot.terrain,
          worldWidth, gravity: 10, timeStep: 1 / 50, maxTime: 6,
          projectileRadius: 0.105
        });
        let minePoint = { x: path.impact.x, y: path.impact.y };
        let directTime = Infinity;
        let directContact = false;
        for (const enemy of enemies) {
          const closest = AiTrajectory.closestApproach(path.points, {
            x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72
          });
          if (closest.time <= path.impact.time && closest.distance <= 0.46 &&
              closest.time < directTime) {
            directTime = closest.time;
            minePoint = { x: closest.x, y: closest.y };
            directContact = true;
          }
        }
        for (const ally of allies) {
          const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
          if (closest.time <= path.impact.time && closest.distance <= 0.5 &&
              closest.time < directTime) {
            directTime = closest.time;
            minePoint = { x: closest.x, y: closest.y };
            directContact = true;
          }
        }
        if (path.impact.type === "timeout" && !directContact) continue;
        // The owner must be far enough away for the mine to arm on the next turn.
        if (Math.hypot(minePoint.x - actor.x, minePoint.y - actor.y) <= 1.5) continue;
        const hazardCollision = [...snapshot.hazards.barrels, ...snapshot.hazards.mines]
          .some(hazard => Math.hypot(hazard.x - minePoint.x, hazard.y - minePoint.y) <= hazard.radius + 0.14);
        if (hazardCollision) continue;

        let bestTarget = null;
        let bestTriggerProbability = 0;
        let expectedDamage = 0;
        let knockoffScore = 0;
        for (const enemy of enemies) {
          const movement = enemy.movement || { x: 0, y: 0 };
          let moveX = Number.isFinite(movement.x) ? movement.x : 0;
          let moveY = Number.isFinite(movement.y) ? movement.y : 0;
          const movementLength = Math.hypot(moveX, moveY);
          if (movementLength > 1.5) {
            moveX *= 1.5 / movementLength;
            moveY *= 1.5 / movementLength;
          }
          const predicted = {
            x: enemy.lastKnown.x + moveX,
            y: enemy.lastKnown.y + moveY
          };
          const triggerDistance = pointSegmentDistance(
            minePoint, enemy.lastKnown, predicted
          );
          const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
            ? Math.max(0, enemy.uncertaintyRadius) : 1.5;
          const triggerProbability = AiTrajectory.hitProbability(
            triggerDistance, uncertainty, 1.05
          ) * trackConfidence(enemy);
          if (triggerProbability <= 0.02) continue;
          const blastDamage = triggerDistance >= 2.25 ? 0 : Math.min(25,
            1 + Math.round(28 * (1 - triggerDistance / 2.25)));
          const targetDamage = blastDamage * triggerProbability;
          if (targetDamage > expectedDamage) {
            expectedDamage = targetDamage;
            bestTarget = enemy;
            bestTriggerProbability = triggerProbability;
            const falloff = Math.max(0, 1 - triggerDistance / 2.25);
            const dx = enemy.lastKnown.x - minePoint.x;
            const dy = enemy.lastKnown.y - minePoint.y;
            const distance = Math.max(0.1, Math.hypot(dx, dy));
            const impulse = {
              x: dx / distance * 11 * falloff,
              y: dy / distance * 11 * falloff + 0.5
            };
            const edge = AiKnockback.scoreEdgeKnockoff({
              targetX: enemy.lastKnown.x, worldWidth, impulse
            });
            knockoffScore = triggerProbability *
              edge.opportunity * MULTI_KNOCKOFF_WEIGHTS[level];
          }
        }
        if (!bestTarget || expectedDamage <= 0) continue;

        let expectedFriendlyDamage = 0;
        for (const ally of allies) {
          const distance = Math.hypot(ally.x - minePoint.x, ally.y - minePoint.y);
          if (distance > 2.25) continue;
          const blastDamage = Math.min(25,
            1 + Math.round(28 * (1 - distance / 2.25)));
          const enemyTriggeredDamage = blastDamage * bestTriggerProbability;
          const allyTriggerProbability = AiTrajectory.hitProbability(distance, 0, 1.05);
          const allyTriggeredDamage = distance <= 1.05
            ? blastDamage * allyTriggerProbability : 0;
          expectedFriendlyDamage = Math.max(
            expectedFriendlyDamage, enemyTriggeredDamage, allyTriggeredDamage
          );
        }
        const score = expectedDamage + knockoffScore -
          expectedFriendlyDamage * MULTI_FRIENDLY_FIRE_WEIGHT;
        if (score > (best?.score ?? 0)) {
          best = Object.freeze({
            type: "attack", attackType: "special", specialBehavior: "mine",
            targetId: bestTarget.id || null, angleDegrees, power, score,
            expectedDamage, expectedFriendlyDamage, knockoffScore,
            indirectScore: 0, expectedHealing: 0, affectedEnemies: 1,
            estimatedImpact: Object.freeze({ x: minePoint.x, y: minePoint.y }),
            reason: "Mine placement intersects an observed enemy's likely movement path"
          });
        }
      }
    }
    return best;
  }

  function evaluateBlastwave(snapshot, options, level) {
    if (options.characterId !== "ricochet") return null;
    const actor = snapshot.actor;
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const allies = [snapshot.actor, ...snapshot.allies].filter(ally => ally && ally.eliminated !== true && ally.health !== 0);
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : snapshot.terrain.width;
    const blastRadius = 4.2;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 5) {
      const muzzle = muzzleForAngle(snapshot, options, angleDegrees);
      const launch = AiTrajectory.findClearLaunchOrigin(
        muzzle, angleDegrees, snapshot.terrain, 0.105, 1.8
      );
      if (!launch) continue;
      for (const power of [35, 50, 65, 80, 95, 100]) {
        const path = AiTrajectory.simulate({
          origin: launch, angle: angleDegrees, power, terrain: snapshot.terrain,
          worldWidth, gravity: 10, timeStep: 1 / 50, maxTime: 6,
          projectileRadius: 0.105
        });
        let blastPoint = { x: path.impact.x, y: path.impact.y };
        let directTime = Infinity;
        let directTarget = null;
        for (const enemy of enemies) {
          const closest = AiTrajectory.closestApproach(path.points, {
            x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.72
          });
          if (closest.time <= path.impact.time && closest.distance <= 0.46 &&
              closest.time < directTime) {
            directTime = closest.time;
            directTarget = enemy;
            blastPoint = { x: closest.x, y: closest.y };
          }
        }
        let directAlly = null;
        for (const ally of allies) {
          const closest = AiTrajectory.closestApproach(path.points, { x: ally.x, y: ally.y + 0.65 });
          if (closest.time <= path.impact.time && closest.distance <= 0.5 &&
              closest.time < directTime && (!directAlly || closest.time < directAlly.time)) {
            directAlly = { closest, time: closest.time };
          }
        }
        if (directAlly) {
          directTarget = null;
          blastPoint = { x: directAlly.closest.x, y: directAlly.closest.y };
        }
        if (path.impact.type === "timeout" && !directTarget && !directAlly) continue;

        const shotAngle = angleDegrees * Math.PI / 180;
        let knockoffScore = 0;
        let friendlyKnockoffPenalty = 0;
        for (const enemy of enemies) {
          const dx = enemy.lastKnown.x - blastPoint.x;
          const dy = enemy.lastKnown.y - blastPoint.y;
          const distance = Math.hypot(dx, dy);
          if (distance > blastRadius + Math.max(0, enemy.uncertaintyRadius || 0)) continue;
          const probability = AiTrajectory.hitProbability(
            distance,
            Number.isFinite(enemy.uncertaintyRadius) ? enemy.uncertaintyRadius : 1.5,
            blastRadius
          ) * trackConfidence(enemy);
          if (probability <= 0.02) continue;
          const falloff = Math.max(0, 1 - distance / blastRadius);
          const direction = distance < 0.2
            ? { x: -Math.cos(shotAngle), y: -Math.sin(shotAngle) }
            : { x: dx / distance, y: dy / distance };
          const impulse = {
            x: direction.x * 15 * falloff,
            y: direction.y * 15 * falloff + 0.5
          };
          const edge = AiKnockback.scoreEdgeKnockoff({
            targetX: enemy.lastKnown.x, worldWidth, impulse
          });
          knockoffScore += probability * edge.opportunity *
            MULTI_KNOCKOFF_WEIGHTS[level];
        }
        for (const ally of allies) {
          const dx = ally.x - blastPoint.x;
          const dy = ally.y - blastPoint.y;
          const distance = Math.hypot(dx, dy);
          if (distance > blastRadius) continue;
          const falloff = Math.max(0, 1 - distance / blastRadius);
          const direction = distance < 0.2
            ? { x: -Math.cos(shotAngle), y: -Math.sin(shotAngle) }
            : { x: dx / Math.max(0.1, distance), y: dy / Math.max(0.1, distance) };
          const impulse = {
            x: direction.x * 15 * falloff,
            y: direction.y * 15 * falloff + 0.5
          };
          const edge = AiKnockback.scoreEdgeKnockoff({
            targetX: ally.x, worldWidth, impulse
          });
          friendlyKnockoffPenalty += edge.opportunity *
            MULTI_KNOCKOFF_WEIGHTS[level];
        }
        const score = knockoffScore - friendlyKnockoffPenalty * MULTI_FRIENDLY_FIRE_WEIGHT;
        if (score > (best?.score ?? 0) && score > 0) {
          best = Object.freeze({
            type: "attack", attackType: "special", specialBehavior: "blastwave",
            targetId: directTarget?.id || null, angleDegrees, power, score,
            expectedDamage: 0, expectedFriendlyDamage: 0,
            knockoffScore, friendlyKnockoffPenalty,
            indirectScore: 0, expectedHealing: 0,
            affectedEnemies: enemies.filter(enemy =>
              Math.hypot(enemy.lastKnown.x - blastPoint.x, enemy.lastKnown.y - blastPoint.y) <= blastRadius
            ).length,
            estimatedImpact: Object.freeze({ x: blastPoint.x, y: blastPoint.y }),
            reason: "Blastwave can drive an observed target toward a lethal boundary"
          });
        }
      }
    }
    return best;
  }

  function evaluateDisintegrationRay(snapshot, options, level) {
    if (options.characterId !== "eraser") return null;
    const actor = snapshot.actor;
    const origin = { x: actor.x, y: actor.y + 0.65 };
    const enemies = snapshot.enemyTracks.filter(enemy => enemy?.lastKnown &&
      Number.isFinite(enemy.lastKnown.x) && Number.isFinite(enemy.lastKnown.y));
    if (!enemies.length) return null;
    const range = 9;
    const halfCone = 20 * Math.PI / 180;
    let best = null;

    for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 2) {
      const radians = angleDegrees * Math.PI / 180;
      const direction = { x: Math.cos(radians), y: Math.sin(radians) };
      let terrainClearedValue = 0;
      let affectedEnemies = 0;
      const targetIds = [];
      for (const enemy of enemies) {
        const target = { x: enemy.lastKnown.x, y: enemy.lastKnown.y + 0.65 };
        const dx = target.x - origin.x, dy = target.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance <= 0.05 || distance > range) continue;
        const dot = (dx * direction.x + dy * direction.y) / distance;
        if (dot < Math.cos(halfCone)) continue;
        if (!terrainBlocks(snapshot, origin, target)) continue;
        const uncertainty = Number.isFinite(enemy.uncertaintyRadius)
          ? enemy.uncertaintyRadius : 2;
        const confidence = trackConfidence(enemy);
        const value = 18 * confidence *
          Math.max(0.2, 1 - uncertainty / (range * 1.5)) *
          Math.max(0.35, 1 - distance / (range * 1.5));
        terrainClearedValue += value;
        affectedEnemies++;
        targetIds.push(enemy.id);
      }
      if (affectedEnemies && terrainClearedValue > (best?.score ?? 0)) {
        best = Object.freeze({
          type: "attack", attackType: "special",
          specialBehavior: "disintegration-ray", targetId: targetIds[0] || null,
          angleDegrees, score: terrainClearedValue,
          expectedDamage: 0, expectedFriendlyDamage: 0,
          knockoffScore: 0, indirectScore: 0, expectedHealing: 0,
          terrainClearedValue, affectedEnemies,
          reason: "Disintegration Ray opens a firing lane through obstructing terrain"
        });
      }
    }
    return best;
  }

  function evaluateSpecials(snapshot, options = {}) {
    if (!snapshot || !snapshot.actor || !snapshot.terrain ||
        !Array.isArray(snapshot.enemyTracks) || !Array.isArray(snapshot.allies)) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    const characterId = String(options.characterId || "");
    const cooldown = Number.isFinite(options.specialCooldown) ? options.specialCooldown : 0;
    if (cooldown > 0 || !characterId) return Object.freeze([]);
    const level = difficulty(options.difficulty || snapshot.settings?.difficulty);
    const muzzleByAngle = new Map();
    for (const point of options.muzzleOrigins || []) {
      if (Number.isFinite(point?.angleDegrees) && Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
        muzzleByAngle.set(((Math.round(point.angleDegrees) % 360) + 360) % 360, point);
      }
    }
    const preparedOptions = { ...options, muzzleByAngle };
    const candidates = [
      evaluateFortify(snapshot, { ...preparedOptions, characterId }, level),
      evaluateShockwave(snapshot, { ...preparedOptions, characterId }, level),
      evaluateFlamethrower(snapshot, { ...preparedOptions, characterId }, level),
      evaluateSniper(snapshot, { ...preparedOptions, characterId }, level),
      evaluateMachineGun(snapshot, { ...preparedOptions, characterId }, level),
      evaluateScatter(snapshot, { ...preparedOptions, characterId }, level),
      evaluateShotgun(snapshot, { ...preparedOptions, characterId }, level),
      evaluateHoming(snapshot, { ...preparedOptions, characterId }, level),
      evaluateCluster(snapshot, { ...preparedOptions, characterId }, level),
      evaluateGrenade(snapshot, { ...preparedOptions, characterId }, level),
      evaluateBunkerBuster(snapshot, { ...preparedOptions, characterId }, level),
      evaluateTerrainSaw(snapshot, { ...preparedOptions, characterId }, level),
      evaluateRicochet(snapshot, { ...preparedOptions, characterId }, level),
      evaluateMine(snapshot, { ...preparedOptions, characterId }, level),
      evaluateBlastwave(snapshot, { ...preparedOptions, characterId }, level),
      evaluateDisintegrationRay(snapshot, { ...preparedOptions, characterId }, level)
    ].filter(Boolean);
    candidates.sort((a, b) => b.score - a.score);
    return Object.freeze(candidates);
  }

  return {
    FORTIFY_HEAL, FORTIFY_WEIGHTS, SHOCKWAVE_RADIUS, SHOCKWAVE_STRENGTH,
    SHOCKWAVE_WEIGHTS, FRIENDLY_EDGE_PENALTY, FLAME_RANGE, FLAME_CONE_DEGREES,
    terrainBlocks, pointSegmentDistance, radialImpulse, muzzleForAngle, evaluateSpecials,
    evaluateMachineGun, evaluateScatter, evaluateShotgun,
    simulateHomingPath, evaluateHoming, simulateClusterBomblet, evaluateCluster,
    terrainSolidAt, firstTerrainPoint, simulateBunkerBuster,
    evaluateGrenade, evaluateBunkerBuster, evaluateTerrainSaw,
    simulateRicochet, evaluateRicochet, evaluateMine,
    evaluateBlastwave, evaluateDisintegrationRay
  };
});
