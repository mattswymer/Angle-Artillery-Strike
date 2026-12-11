(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports ? require("./ai-trajectory.js") : root.AiTrajectory,
    typeof module === "object" && module.exports ? require("./ai-knockback.js") : root.AiKnockback,
    typeof module === "object" && module.exports ? require("./ai-indirect-damage.js") : root.AiIndirectDamage
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiAttackPlanner = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiTrajectory, AiKnockback, AiIndirectDamage) {
  "use strict";

  const DEFAULT_POWERS = Object.freeze([35, 50, 65, 80, 95, 100]);
  const DEFAULT_ANGLE_STEP = 5;
  const TARGET_HEIGHT = 0.72;
  const TARGET_HIT_RADIUS = 0.46;
  const FRIENDLY_HIT_RADIUS = 0.5;
  const CHEST_DAMAGE = 40;
  const KNOCKOFF_EDGE_RANGE = 6;
  const KNOCKOFF_CONFIDENCE = 0.65;
  const KNOCKOFF_WEIGHTS = Object.freeze({ easy: 0, medium: 30, hard: 220 });
  const INDIRECT_WEIGHTS = Object.freeze({ easy: 0.35, medium: 0.85, hard: 1 });

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function living(combatant) {
    return combatant && combatant.eliminated !== true && combatant.health !== 0;
  }

  function isDirectionTowardTarget(actorX, targetX, angleDegrees, tolerance = 0.15) {
    if (![actorX, targetX, angleDegrees, tolerance].every(Number.isFinite)) return false;
    const horizontalDelta = targetX - actorX;
    const horizontalAim = Math.cos(angleDegrees * Math.PI / 180);
    // Require a meaningful horizontal component toward the opponent. A tiny
    // cosine multiplied by a large battlefield distance used to let almost
    // vertical shots pass the direction gate.
    if (Math.abs(horizontalDelta) <= 0.9) return false;
    const towardTarget = Math.sign(horizontalDelta) * horizontalAim;
    return towardTarget >= Math.max(0.35, tolerance);
  }

  function predictedTrackPosition(track, turnNumber, maxLeadTurns = 4, worldWidth = Infinity) {
    const lastKnown = track.lastKnown;
    const age = Number.isInteger(turnNumber) && Number.isInteger(track.lastObservedTurn)
      ? Math.max(0, turnNumber - track.lastObservedTurn) : 0;
    const lead = Math.min(maxLeadTurns, age);
    const movement = track.movement || {};
    let dx = Number.isFinite(movement.x) ? movement.x * lead : 0;
    let dy = Number.isFinite(movement.y) ? movement.y * lead : 0;
    const length = Math.hypot(dx, dy);
    const maximumLead = 5.5;
    if (length > maximumLead) {
      dx *= maximumLead / length;
      dy *= maximumLead / length;
    }
    const predictedX = lastKnown.x + dx;
    const x = Number.isFinite(worldWidth) && worldWidth > 0
      ? Math.max(0, Math.min(worldWidth, predictedX))
      : predictedX;
    return { x, y: lastKnown.y + dy };
  }

  function scoreUncertainTrackSearch(points, target, uncertaintyRadius, hitRadius, confidence = 1) {
    if (!Array.isArray(points) || !target ||
        ![target.x, target.y, uncertaintyRadius, hitRadius, confidence].every(Number.isFinite) ||
        uncertaintyRadius <= 1.2 || hitRadius <= 0 || confidence <= 0) return 0;
    const samples = [{ x: target.x, y: target.y, weight: 0.4 }];
    const ringRadius = uncertaintyRadius * 0.62;
    for (let index = 0; index < 8; index++) {
      const angle = index * Math.PI / 4;
      samples.push({
        x: target.x + Math.cos(angle) * ringRadius,
        y: target.y + Math.sin(angle) * ringRadius,
        weight: 0.075
      });
    }
    const residualUncertainty = Math.max(0.35, Math.min(0.55, uncertaintyRadius * 0.12));
    const probability = samples.reduce((total, sample) => {
      const closest = AiTrajectory.closestApproach(points, sample);
      return total + sample.weight * AiTrajectory.hitProbability(
        closest.distance, residualUncertainty, hitRadius
      );
    }, 0);
    return probability * Math.max(0, Math.min(1, confidence));
  }

  function scoreRepeatMissPenalty(impact, turnNumber, recentMisses, basePenalty = 80) {
    if (!impact || !Number.isFinite(impact.x) || !Number.isFinite(impact.y) ||
        !Array.isArray(recentMisses) || !Number.isFinite(basePenalty) || basePenalty <= 0) return 0;
    return recentMisses.reduce((penalty, miss) => {
      if (!miss || !Number.isFinite(miss.x) || !Number.isFinite(miss.y)) return penalty;
      const age = Number.isFinite(turnNumber) && Number.isFinite(miss.turnNumber)
        ? Math.max(0, turnNumber - miss.turnNumber) : 0;
      const distance = Math.hypot(impact.x - miss.x, impact.y - miss.y);
      if (distance > 4.5 || age > 10) return penalty;
      const value = basePenalty * Math.exp(-distance / 1.8) * Math.exp(-age / 9);
      return Math.max(penalty, value);
    }, 0);
  }

  function isShooterBlastSafe(actor, impact, blastRadius = AiIndirectDamage.DEFAULT_BLAST_RADIUS) {
    if (!actor || !impact || ![actor.x, actor.y, impact.x, impact.y, blastRadius].every(Number.isFinite) ||
        blastRadius <= 0) return false;
    const shooterX = actor.x;
    const shooterY = actor.y + TARGET_HEIGHT;
    return Math.hypot(impact.x - shooterX, impact.y - shooterY) >= blastRadius;
  }

  function friendlyBlocksPath(points, friendlies, targetTime, friendlyRadius, shooterId) {
    return friendlies.some(ally => {
      // The projectile starts near the shooter's body. Remove only the initial
      // muzzle-clearance segment before finding the closest later approach.
      // Filtering after closestApproach would hide a later return if the
      // muzzle was itself the mathematically closest point.
      const minimumTime = ally.id === shooterId ? 0.14 : 0;
      const checkedPath = minimumTime > 0
        ? points.filter(point => point.time >= minimumTime)
        : points;
      if (!checkedPath.length) return false;
      const approach = AiTrajectory.closestApproach(checkedPath, {
        x: ally.x,
        y: ally.y + TARGET_HEIGHT
      });
      return approach.distance <= friendlyRadius &&
        approach.time <= targetTime;
    });
  }

  function evaluateAttacks(snapshot, options = {}) {
    if (!snapshot || !snapshot.actor || !snapshot.terrain) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    if (!Array.isArray(snapshot.enemyTracks) || !Array.isArray(snapshot.allies)) {
      throw new TypeError("snapshot enemyTracks and allies must be arrays");
    }
    const muzzle = options.muzzleOrigin;
    if (muzzle && (!Number.isFinite(muzzle.x) || !Number.isFinite(muzzle.y))) {
      throw new TypeError("muzzleOrigin must contain finite coordinates");
    }
    const muzzleByAngle = new Map();
    if (options.muzzleOrigins != null) {
      if (!Array.isArray(options.muzzleOrigins)) {
        throw new TypeError("muzzleOrigins must be an array");
      }
      for (const entry of options.muzzleOrigins) {
        if (!entry || !Number.isFinite(entry.angleDegrees) ||
            !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) {
          throw new TypeError("each muzzle origin requires finite angleDegrees, x, and y");
        }
        muzzleByAngle.set(((entry.angleDegrees % 360) + 360) % 360, {
          x: entry.x, y: entry.y
        });
      }
    }
    if (!muzzle && muzzleByAngle.size === 0) {
      throw new TypeError("muzzleOrigin or angle-specific muzzleOrigins are required");
    }

    const angleStep = Number.isFinite(options.angleStepDegrees)
      ? options.angleStepDegrees : DEFAULT_ANGLE_STEP;
    const powers = Array.isArray(options.powers) ? options.powers.slice() : DEFAULT_POWERS.slice();
    const targetHeight = Number.isFinite(options.targetHeight) ? options.targetHeight : TARGET_HEIGHT;
    const hitRadius = Number.isFinite(options.hitRadius) ? options.hitRadius : TARGET_HIT_RADIUS;
    const friendlyRadius = Number.isFinite(options.friendlyHitRadius)
      ? options.friendlyHitRadius : FRIENDLY_HIT_RADIUS;
    const directDamage = Number.isFinite(options.directDamage) ? options.directDamage : CHEST_DAMAGE;
    const maxCandidates = Number.isInteger(options.maxCandidates)
      ? Math.max(1, options.maxCandidates) : 12;
    const recentMisses = Array.isArray(options.recentMisses) ? options.recentMisses : [];
    const repeatMissPenalty = Number.isFinite(options.repeatMissPenalty)
      ? Math.max(0, options.repeatMissPenalty) : 80;

    if (!(angleStep > 0 && angleStep <= 45) || !powers.length ||
        powers.some(power => !Number.isFinite(power) || power < 10 || power > 100) ||
        !(hitRadius > 0) || !(friendlyRadius > 0) || !(directDamage > 0)) {
      throw new RangeError("invalid attack-planning parameters");
    }

    const terrain = snapshot.terrain;
    const worldWidth = Number.isFinite(snapshot.settings?.worldWidth)
      ? snapshot.settings.worldWidth : terrain.width;
    const includeFallbackCandidates = options.includeFallbackCandidates === true;
    const enemies = snapshot.enemyTracks.filter(track =>
      track && track.lastKnown && Number.isFinite(track.lastKnown.x) &&
      Number.isFinite(track.lastKnown.y) && track.uncertaintyRadius >= 0
    ).map(track => ({
      ...track,
      lastKnown: predictedTrackPosition(track, snapshot.turnNumber, 4, worldWidth)
    }));
    if (!enemies.length) return Object.freeze([]);

    const allies = snapshot.allies.filter(living);
    const candidates = [];
    for (let angle = 0; angle < 360; angle += angleStep) {
      const angleMuzzle = muzzleByAngle.get(angle) || muzzle;
      if (!angleMuzzle) continue;
      const launch = AiTrajectory.findClearLaunchOrigin(angleMuzzle, angle, terrain, 0.13, 1.8);
      if (!launch) continue;

      for (const power of powers) {
        const path = AiTrajectory.simulate({
          origin: launch,
          angle,
          power,
          terrain,
          worldWidth,
          gravity: Number.isFinite(options.gravity) ? options.gravity : 10,
          timeStep: Number.isFinite(options.timeStep) ? options.timeStep : 1 / 50,
          maxTime: Number.isFinite(options.maxTime) ? options.maxTime : 6,
          projectileRadius: 0.105
        });

        const impact = path.impact;
        const blastRadius = Number.isFinite(options.blastRadius)
          ? options.blastRadius : AiIndirectDamage.DEFAULT_BLAST_RADIUS;
        // Never consider a terrain impact that can blast the shooter. A
        // player would not deliberately fire into the ground at their own feet.
        if (impact.type === "terrain" &&
            !isShooterBlastSafe(snapshot.actor, impact, blastRadius)) continue;
        const friendlies = [snapshot.actor, ...allies];
        const splash = impact.type === "terrain"
          ? AiIndirectDamage.scoreBlast({
              point: { x: impact.x, y: impact.y },
              enemyTracks: enemies,
              allies: friendlies,
              blastRadius,
              friendlyFirePenalty: Number.isFinite(options.friendlyFirePenalty)
                ? options.friendlyFirePenalty : AiIndirectDamage.FRIENDLY_FIRE_PENALTY
            })
          : null;
        // Friendly damage is a hard safety constraint, not merely a score
        // deduction that can be outweighed by a speculative enemy hit.
        if (splash?.friendlies.some(item => item.expectedDamage > 0)) continue;
        const indirectWeight = INDIRECT_WEIGHTS[
          String(snapshot.settings?.difficulty || "medium").toLowerCase()
        ] ?? INDIRECT_WEIGHTS.medium;
        const rawIndirectScore = splash
          ? (splash.expectedEnemyDamage - splash.collateralPenalty) * indirectWeight
          : 0;
        const bestSplashTarget = splash
          ? splash.enemies.slice().sort((a, b) => b.expectedDamage - a.expectedDamage)[0]
          : null;

        for (const enemy of enemies) {
          // A normal shell cannot bend around behind the shooter. When the
          // tracked opponent is clearly to one side, discard aim directions
          // that launch away from that opponent before scoring splash damage.
          if (!isDirectionTowardTarget(
            snapshot.actor.x, enemy.lastKnown.x, angle
          )) continue;
          const target = {
            x: enemy.lastKnown.x,
            y: enemy.lastKnown.y + targetHeight
          };
          const closest = AiTrajectory.closestApproach(path.points, target);
          const rawProbability = AiTrajectory.hitProbability(
            closest.distance, enemy.uncertaintyRadius, hitRadius
          );
          const confidence = Number.isFinite(enemy.confidence)
            ? Math.max(0, Math.min(1, enemy.confidence)) : 1;
          const probability = rawProbability * confidence;
          // Terrain-impact splash is a separate payoff. Do not erase it merely
          // because the same path passes near the target before reaching terrain.
          const indirectScore = impact.type === "terrain"
            ? rawIndirectScore
            : rawIndirectScore * (1 - probability);
          // A stale but still credible track should remain targetable. Large
          // uncertainty lowers expected payoff; it must not erase every shot.
          if (!includeFallbackCandidates &&
              (confidence < 0.02 || (probability <= 0.000001 && !(indirectScore > 0)))) continue;

          // Never let a low estimated enemy-hit probability bypass friendly
          // interception. Also check the shooter after the projectile has cleared
          // the muzzle; same-team collision filtering does not protect against blasts.
          const shooterBlock = friendlyBlocksPath(
            path.points, [snapshot.actor], path.duration, friendlyRadius, snapshot.actor.id
          );
          const allyBlock = friendlyBlocksPath(
            path.points, allies, closest.time, friendlyRadius, snapshot.actor.id
          );
          if (shooterBlock || allyBlock) continue;

          const expectedDamage = directDamage * probability;
          // A shell that strikes terrain just short of an enemy can still be
          // a worthwhile risk. Give close, target-directed terrain impacts a
          // small proximity value even when the direct-hit model returns zero.
          // This is not counted as damage; it simply prevents the planner from
          // treating every obstructed-but-near shot as equivalent to no shot.
          const terrainTargetDistance = impact.type === "terrain"
            ? Math.hypot(impact.x - target.x, impact.y - target.y)
            : Infinity;
          const searchScore = !enemy.currentlyObservable
            ? scoreUncertainTrackSearch(
                path.points, target, enemy.uncertaintyRadius, hitRadius, confidence
              ) * 42
            : 0;
          const terrainSearchRadius = Math.max(3.5, Math.min(11, enemy.uncertaintyRadius + 2));
          const terrainProximityScore = impact.type === "terrain"
            ? Math.max(0, 1 - closest.distance / terrainSearchRadius) * confidence * 4.5
            : 0;
          const missPenalty = impact.type === "terrain"
            ? scoreRepeatMissPenalty(impact, snapshot.turnNumber, recentMisses, repeatMissPenalty)
            : 0;
          const splashTarget = splash?.enemies.find(item => item.targetId === enemy.id);
          const expectedIndirectDamage = splashTarget
            ? splashTarget.expectedDamage * (impact.type === "terrain" ? 1 : (1 - probability))
            : 0;
          const estimatedImpulse = AiKnockback.estimateDirectHitImpulse({
            target: { x: enemy.lastKnown.x, y: enemy.lastKnown.y },
            impact: { x: closest.x, y: closest.y }
          });
          const edgeOpportunity = AiKnockback.scoreEdgeKnockoff({
            targetX: enemy.lastKnown.x,
            worldWidth,
            impulse: estimatedImpulse,
            edgeRange: KNOCKOFF_EDGE_RANGE
          });
          const knockoffProbability = probability *
            edgeOpportunity.opportunity * KNOCKOFF_CONFIDENCE;
          const difficulty = String(snapshot.settings?.difficulty || "medium").toLowerCase();
          const knockoffWeight = KNOCKOFF_WEIGHTS[difficulty] ?? KNOCKOFF_WEIGHTS.medium;
          const knockoffScore = knockoffProbability * knockoffWeight;
          const grossAttackScore = expectedDamage + indirectScore +
            knockoffScore + terrainProximityScore + searchScore;
          // A miss-history penalty should steer the AI toward a different
          // trajectory, not make every attack disappear and consume the turn.
          const appliedMissPenalty = Math.min(missPenalty, grossAttackScore * 0.65);
          candidates.push(Object.freeze({
            type: "attack",
            attackType: "normal",
            targetId: enemy.id,
            angleDegrees: angle,
            power,
            score: grossAttackScore - appliedMissPenalty,
            repeatMissPenalty: missPenalty,
            appliedMissPenalty,
            expectedDamage,
            expectedIndirectDamage,
            indirectScore,
            terrainProximityScore,
            searchScore,
            expectedFriendlyDamage: splash?.expectedFriendlyDamage || 0,
            collateralPenalty: splash?.collateralPenalty || 0,
            splashTargetId: bestSplashTarget?.targetId || null,
            splashImpact: splash ? Object.freeze({ x: impact.x, y: impact.y }) : null,
            hitProbability: probability,
            knockoffProbability,
            knockoffScore,
            estimatedImpulse,
            knockoffDirection: edgeOpportunity.direction,
            knockoffEdgeDistance: edgeOpportunity.edgeDistance,
            closestApproach: closest.distance,
            estimatedImpact: Object.freeze({
              type: path.impact.type,
              x: path.impact.x,
              y: path.impact.y,
              time: path.impact.time
            }),
            reason: knockoffScore > expectedDamage + indirectScore
              ? "Estimated direct hit also creates a strong knock-off opportunity"
              : indirectScore > expectedDamage
                ? "Terrain impact creates the strongest estimated splash opportunity"
                : "Best estimated direct-hit opportunity against last-known target position"
          }));
        }
      }
    }

    // Keep the best target-directed low-probability options available. The
    // decision layer can then choose the most credible shot instead of
    // silently skipping a turn whenever confidence or aim resolution is low.
    const usefulCandidates = candidates.filter(candidate =>
      includeFallbackCandidates || (candidate.score > 0.00001 &&
      (candidate.expectedDamage > 0.00001 ||
        candidate.indirectScore > 0.00001 ||
        candidate.knockoffScore > 0.00001 ||
        candidate.terrainProximityScore > 0.00001 ||
        candidate.searchScore > 0.00001))
    );
    usefulCandidates.sort((a, b) =>
      b.score - a.score ||
      b.hitProbability - a.hitProbability ||
      a.power - b.power ||
      a.angleDegrees - b.angleDegrees
    );

    return Object.freeze(usefulCandidates.slice(0, maxCandidates));
  }

  function chooseAttack(snapshot, options = {}) {
    return evaluateAttacks(snapshot, { ...options, maxCandidates: 1 })[0] || null;
  }

  return {
    evaluateAttacks, chooseAttack, friendlyBlocksPath, predictedTrackPosition, scoreUncertainTrackSearch, isDirectionTowardTarget, scoreRepeatMissPenalty, isShooterBlastSafe,
    DEFAULT_POWERS, DEFAULT_ANGLE_STEP,
    TARGET_HEIGHT, TARGET_HIT_RADIUS, FRIENDLY_HIT_RADIUS, CHEST_DAMAGE,
    KNOCKOFF_EDGE_RANGE, KNOCKOFF_WEIGHTS, INDIRECT_WEIGHTS
  };
});
