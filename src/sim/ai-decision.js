(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports ? require("./ai-attack-planner.js") : root.AiAttackPlanner,
    typeof module === "object" && module.exports ? require("./ai-movement.js") : root.AiMovement
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiDecision = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AiAttackPlanner, AiMovement) {
  "use strict";

  const PROFILES = Object.freeze({
    easy: Object.freeze({
      attackWeight: 1.05,
      movementWeight: 1.8,
      protectionUrgency: 14.0,
      choiceError: 0.10,
      choiceWindow: 0.20,
      aimAngleErrorDegrees: 4.5,
      aimPowerError: 9
    }),
    medium: Object.freeze({
      attackWeight: 1.10,
      movementWeight: 0.5,
      protectionUrgency: 1.8,
      choiceError: 0.08,
      choiceWindow: 0.15,
      aimAngleErrorDegrees: 2.2,
      aimPowerError: 4.5
    }),
    hard: Object.freeze({
      attackWeight: 1.2,
      movementWeight: 0.8,
      protectionUrgency: 1.0,
      choiceError: 0.05,
      choiceWindow: 0.10,
      aimAngleErrorDegrees: 0.9,
      aimPowerError: 2
    })
  });

  function difficultyProfile(value) {
    return PROFILES[String(value || "medium").toLowerCase()] || PROFILES.medium;
  }

  function hashSeed(seed) {
    const value = String(seed == null ? 0 : seed);
    let hash = 2166136261;
    for (let index = 0; index < value.length; index++) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function randomFromSeed(seed) {
    let state = hashSeed(seed) || 0x6d2b79f5;
    return function () {
      state += 0x6d2b79f5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function applyAimError(action, options = {}) {
    if (!action || action.type !== "attack" ||
        !Number.isFinite(action.angleDegrees)) return action;
    const profile = difficultyProfile(options.difficulty);
    const rng = randomFromSeed(String(options.seed == null ? 0 : options.seed) + ":aim");
    const angleRange = Number.isFinite(options.angleRange)
      ? Math.max(0, options.angleRange) : profile.aimAngleErrorDegrees;
    const powerRange = Number.isFinite(options.powerRange)
      ? Math.max(0, options.powerRange) : profile.aimPowerError;
    const angleError = (rng() * 2 - 1) * angleRange;
    const hasPower = Number.isFinite(action.power);
    const powerError = hasPower ? (rng() * 2 - 1) * powerRange : 0;
    return Object.freeze({
      ...action,
      angleDegrees: ((action.angleDegrees + angleError) % 360 + 360) % 360,
      ...(hasPower ? { power: Math.max(10, Math.min(100, action.power + powerError)) } : {}),
      aimError: Object.freeze({ angleDegrees: angleError, power: powerError })
    });
  }

  function scoreAttack(candidate, profile, difficulty = "medium") {
    if (!candidate || candidate.type !== "attack" || !Number.isFinite(candidate.score)) return -Infinity;
    const direct = Number.isFinite(candidate.expectedDamage) ? candidate.expectedDamage : 0;
    const knockoff = Number.isFinite(candidate.knockoffScore) ? candidate.knockoffScore : 0;
    const indirect = Number.isFinite(candidate.indirectScore) ? candidate.indirectScore : 0;
    const base = candidate.score * profile.attackWeight +
      direct * 0.08 + knockoff * (profile.attackWeight - 1) * 0.35 +
      indirect * (profile.attackWeight - 1) * 0.25;
    // Specials should compete as real tactical options, not lose simply because
    // their evaluator expresses setup/healing value on a different numeric scale.
    // The preference is deliberately modest on Easy and strongest on Hard.
    const specialPreference = { easy: 1.0, medium: 1.1, hard: 1.2 }[difficulty] || 1.1;
    return candidate.attackType === "special" ? base * specialPreference : base;
  }

  function scoreMovement(movement, profile) {
    const action = movement?.action;
    if (!action || action.type !== "move" || !Number.isFinite(action.rawBenefit)) return -Infinity;
    const protection = movement.currentProtection || action.currentProtection || {};
    const urgency = Math.max(
      Number.isFinite(protection.hazardRisk) ? protection.hazardRisk : 0,
      Number.isFinite(protection.edgeRisk) ? protection.edgeRisk : 0,
      Number.isFinite(protection.incomingExposure) ? protection.incomingExposure * 0.5 : 0
    );
    const urgencyBonus = urgency * profile.protectionUrgency;
    return action.score * profile.movementWeight + urgencyBonus;
  }

  function chooseAction(input = {}) {
    const attacks = Array.isArray(input.attacks) ? input.attacks : [];
    const movement = input.movement || null;
    const difficulty = String(input.difficulty || input.snapshot?.settings?.difficulty || "medium").toLowerCase();
    const profile = difficultyProfile(difficulty);
    const rng = randomFromSeed(input.seed);
    const choiceError = Number.isFinite(input.choiceError)
      ? Math.max(0, Math.min(1, input.choiceError))
      : profile.choiceError;
    const choiceWindow = Number.isFinite(input.choiceWindow)
      ? Math.max(0, input.choiceWindow)
      : profile.choiceWindow;

    const candidates = [];
    for (const attack of attacks) {
      const utility = scoreAttack(attack, profile, difficulty);
      if (Number.isFinite(utility)) candidates.push({ action: attack, utility, category: "attack" });
    }
    const protection = movement?.currentProtection || movement?.action?.currentProtection || {};
    const urgentProtection = Math.max(
      Number.isFinite(protection.hazardRisk) ? protection.hazardRisk : 0,
      Number.isFinite(protection.edgeRisk) ? protection.edgeRisk : 0,
      Number.isFinite(protection.incomingExposure) ? protection.incomingExposure * 0.5 : 0
    );
    // Movement policy differs by difficulty, but danger is never ignored.
    // Easy reacts more often; Medium protects a reasonable shot; Hard moves
    // only when the positional gain is substantial enough to justify a turn.
    const movementIsUrgent = urgentProtection >= 0.65;
    const baseMovementUtility = scoreMovement(movement, profile);
    const bestAttackUtility = candidates.reduce((best, candidate) =>
      candidate.category === "attack" ? Math.max(best, candidate.utility) : best, -Infinity);
    const movementAction = movement?.action;
    const tacticalGain = Math.max(
      Number.isFinite(movementAction?.protectionGain) ? movementAction.protectionGain : 0,
      Number.isFinite(movementAction?.hazardRelief) ? movementAction.hazardRelief : 0,
      Number.isFinite(movementAction?.edgeRelief) ? movementAction.edgeRelief : 0,
      Number.isFinite(movementAction?.firingLaneGain) ? movementAction.firingLaneGain : 0,
      Number.isFinite(movementAction?.rangeGain) ? movementAction.rangeGain : 0
    );
    // Movement and attack scores are estimates on different scales. Do not
    // compare their raw numbers directly: a 40-point damage estimate must not
    // automatically erase every useful positional action.
    const movementThreshold = difficulty === "easy" ? 1.4
      : difficulty === "hard" ? 3.5 : 2.8;
    const movementCanCompete = Number.isFinite(baseMovementUtility) &&
      Number.isFinite(movementAction?.rawBenefit) &&
      movementAction.rawBenefit >= movementThreshold &&
      (difficulty === "easy" || tacticalGain >= (difficulty === "hard" ? 0.65 : 0.2));
    const movementUtility = movementIsUrgent && Number.isFinite(baseMovementUtility)
      ? Math.max(baseMovementUtility, bestAttackUtility + 1)
      : movementCanCompete
        ? Math.max(baseMovementUtility, bestAttackUtility + 0.5)
        : baseMovementUtility;
    if (Number.isFinite(movementUtility) &&
        (!Number.isFinite(bestAttackUtility) || movementIsUrgent || movementCanCompete)) {
      candidates.push({ action: movementAction, utility: movementUtility, category: "move" });
    }

    candidates.sort((a, b) => {
      const difference = b.utility - a.utility;
      if (difference) return difference;
      if (a.category === b.category) return 0;
      return a.category === "attack" ? -1 : 1;
    });

    if (!candidates.length) {
      return Object.freeze({
        action: null, candidates: Object.freeze([]), selectedUtility: null,
        difficulty, reason: "No safe, useful action was found."
      });
    }

    const bestUtility = candidates[0].utility;
    const reasonable = candidates.filter(candidate =>
      candidate.utility >= bestUtility - Math.max(0.01, Math.abs(bestUtility) * choiceWindow)
    );
    const mayChooseLower = choiceError > 0 && reasonable.length > 1 && rng() < choiceError;
    const selectedIndex = mayChooseLower
      ? 1 + Math.floor(rng() * (reasonable.length - 1))
      : 0;
    const selected = reasonable[selectedIndex];

    return Object.freeze({
      action: selected.action,
      selectedUtility: selected.utility,
      difficulty,
      reason: selected.category === "move"
        ? selected.action.reason || "Movement offers the best estimated strategic value."
        : selected.action.reason || "Attack offers the best estimated strategic value.",
      candidates: Object.freeze(candidates.map(candidate => Object.freeze({
        type: candidate.category,
        utility: candidate.utility,
        selected: candidate === selected,
        action: candidate.action
      }))),
      choiceVariationApplied: selectedIndex !== 0
    });
  }

  function evaluateTurn(snapshot, options = {}) {
    if (!snapshot || !snapshot.actor || !snapshot.terrain) {
      throw new TypeError("an AI battlefield snapshot is required");
    }
    const difficulty = String(options.difficulty || snapshot.settings?.difficulty || "medium").toLowerCase();
    let attacks = Array.isArray(options.attackCandidates) ? options.attackCandidates : null;
    if (!attacks && options.attackOptions) {
      attacks = AiAttackPlanner.evaluateAttacks(snapshot, options.attackOptions);
    }
    if (!attacks) attacks = [];
    const movement = options.movementResult || AiMovement.evaluateMovement(snapshot, options.movementOptions);
    return chooseAction({
      snapshot, attacks, movement, difficulty,
      seed: options.seed == null ? snapshot.turnNumber : options.seed,
      choiceError: options.choiceError,
      choiceWindow: options.choiceWindow
    });
  }

  return { PROFILES, difficultyProfile, applyAimError, scoreAttack, scoreMovement, chooseAction, evaluateTurn };
});
