"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiDecision = require("../src/sim/ai-decision.js");

function makeSnapshot(difficulty = "medium") {
  const width = 20, height = 10, cellSize = 0.25, originY = -2.5;
  const columns = width / cellSize, rows = height / cellSize;
  const mask = new Array(columns * rows).fill(0);
  const surfaceRow = Math.floor((0 - originY) / cellSize);
  for (let row = surfaceRow; row < rows; row++) {
    for (let column = 0; column < columns; column++) mask[row * columns + column] = 1;
  }
  return AiSnapshot.create({
    turnNumber: 17,
    actor: { id: "red-1", team: 1, x: 5, y: 0.025, health: 100, maxHealth: 100 },
    allies: [],
    terrain: {
      width, height, cellSize, originY, columns, rows, mask,
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: new Array(80).fill(0)
    },
    hazards: { barrels: [], mines: [], fires: [], constants: { mineTriggerRadius: 1.05 } },
    enemyTracks: [],
    settings: { difficulty, worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

function attack(score = 10) {
  return Object.freeze({
    type: "attack", attackType: "normal", targetId: "blue-1",
    score, expectedDamage: score, knockoffScore: 0, indirectScore: 0,
    reason: "Reliable direct damage"
  });
}

function movement(score = 9) {
  return {
    currentProtection: { hazardRisk: 0, edgeRisk: 0, incomingExposure: 0 },
    action: {
      type: "move", score, rawBenefit: score + 1,
      reason: "Reach better cover", destination: { x: 7, y: 0.025 }
    }
  };
}

test("difficulty profiles change the balance between attacking and protective movement", () => {
  const easy = AiDecision.chooseAction({
    attacks: [attack(10)], movement: movement(9.2),
    difficulty: "easy", seed: 1, choiceError: 0
  });
  const hard = AiDecision.chooseAction({
    attacks: [attack(10)], movement: movement(9.2),
    difficulty: "hard", seed: 1, choiceError: 0
  });
  assert.equal(easy.action.type, "move");
  assert.equal(hard.action.type, "attack");
});

test("Easy, Medium, and Hard can select meaningful weapon-range positioning", () => {
  const move = {
    currentProtection: { hazardRisk: 0, edgeRisk: 0, incomingExposure: 0 },
    action: {
      type: "move", score: 2.8, rawBenefit: 3.8, rangeGain: 1.2,
      reason: "Move toward effective weapon range",
      destination: { x: 7, y: 0.025 }
    }
  };
  for (const difficulty of ["easy", "medium", "hard"]) {
    const result = AiDecision.chooseAction({
      attacks: [attack(30)], movement: move, difficulty,
      seed: "range-move-" + difficulty, choiceError: 0
    });
    assert.equal(result.action.type, "move", difficulty);
  }
});

test("Medium prefers a safe direct attack over a modest positioning move", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(10)], movement: movement(7),
    difficulty: "medium", seed: 9, choiceError: 0
  });
  assert.equal(result.action.type, "attack");
});

test("Hard rejects movement that has no meaningful tactical gain", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(30)],
    movement: {
      currentProtection: { hazardRisk: 0, edgeRisk: 0, incomingExposure: 0 },
      action: {
        type: "move", score: 2.5, rawBenefit: 2.9, rangeGain: 0.1,
        protectionGain: 0, hazardRelief: 0, edgeRelief: 0, firingLaneGain: 0
      }
    },
    difficulty: "hard", seed: "hard-no-move", choiceError: 0
  });
  assert.equal(result.action.type, "attack");
});

test("a plausible attack takes priority over non-urgent positioning", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(0.2)],
    movement: movement(100),
    difficulty: "hard", seed: 22, choiceError: 0
  });
  assert.equal(result.action.type, "attack");
  assert.equal(result.candidates.some(candidate => candidate.type === "move"), false);
});

test("urgent danger can make protective movement preferable on Easy", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(12)],
    movement: {
      ...movement(10),
      currentProtection: { hazardRisk: 1, edgeRisk: 0.2, incomingExposure: 0.5 }
    },
    difficulty: "easy", seed: 2, choiceError: 0
  });
  assert.equal(result.action.type, "move");
});

test("Hard still values a credible knock-off opportunity", () => {
  const ordinary = attack(12);
  const knockoff = { ...attack(10), score: 14, expectedDamage: 10, knockoffScore: 20 };
  const result = AiDecision.chooseAction({
    attacks: [ordinary, knockoff], difficulty: "hard", seed: 3, choiceError: 0
  });
  assert.equal(result.action, knockoff);
});

test("choice variation is reproducible for a fixed seed", () => {
  const input = {
    attacks: [attack(10), attack(9.5), attack(9.2)],
    difficulty: "medium", seed: "turn-17", choiceError: 1, choiceWindow: 0.2
  };
  const first = AiDecision.chooseAction(input);
  const second = AiDecision.chooseAction(input);
  assert.equal(first.action, second.action);
  assert.equal(first.choiceVariationApplied, second.choiceVariationApplied);
});

test("decision selection never returns a candidate outside the reasonable choice window", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(10), attack(1)],
    difficulty: "medium", seed: 4, choiceError: 1, choiceWindow: 0.1
  });
  assert.equal(result.action.score, 10);
  assert.equal(result.candidates.some(candidate => candidate.selected), true);
});

test("no available safe action returns a deliberate no-op result", () => {
  const result = AiDecision.chooseAction({ attacks: [], movement: null, seed: 5 });
  assert.equal(result.action, null);
  assert.match(result.reason, /No safe, useful action/);
});

test("turn evaluation combines supplied attack candidates with movement evaluation", () => {
  const snapshot = makeSnapshot();
  const result = AiDecision.evaluateTurn(snapshot, {
    attackCandidates: [attack(10)],
    movementResult: movement(3),
    seed: 17,
    choiceError: 0
  });
  assert.equal(result.action.type, "attack");
  assert.equal(result.difficulty, "medium");
  assert.equal(result.candidates.length, 1);
});

test("decision evaluation does not mutate its input snapshot", () => {
  const snapshot = makeSnapshot();
  const before = JSON.stringify(snapshot);
  AiDecision.evaluateTurn(snapshot, {
    attackCandidates: [attack(10)],
    movementResult: movement(3),
    choiceError: 0
  });
  assert.equal(JSON.stringify(snapshot), before);
});

test("difficulty lookup safely falls back to Medium for unknown values", () => {
  assert.equal(AiDecision.difficultyProfile("unknown"), AiDecision.PROFILES.medium);
});

test("aim error is reproducible, bounded, and smaller at higher difficulty", () => {
  const candidate = { type: "attack", angleDegrees: 358, power: 98, score: 20 };
  const easy = AiDecision.applyAimError(candidate, { difficulty: "easy", seed: "match-7-turn-12" });
  const easyAgain = AiDecision.applyAimError(candidate, { difficulty: "easy", seed: "match-7-turn-12" });
  const medium = AiDecision.applyAimError(candidate, { difficulty: "medium", seed: "match-7-turn-12" });
  const hard = AiDecision.applyAimError(candidate, { difficulty: "hard", seed: "match-7-turn-12" });

  assert.deepEqual(easy, easyAgain);
  assert.ok(Math.abs(easy.aimError.angleDegrees) <= 4.5);
  assert.ok(Math.abs(easy.aimError.power) <= 9);
  assert.ok(Math.abs(medium.aimError.angleDegrees) <= 2.2);
  assert.ok(Math.abs(medium.aimError.power) <= 4.5);
  assert.ok(Math.abs(hard.aimError.angleDegrees) <= 0.9);
  assert.ok(Math.abs(hard.aimError.power) <= 2);
  assert.ok(easy.angleDegrees >= 0 && easy.angleDegrees < 360);
  assert.ok(easy.power >= 10 && easy.power <= 100);
  assert.ok(AiDecision.PROFILES.easy.aimAngleErrorDegrees >
    AiDecision.PROFILES.medium.aimAngleErrorDegrees);
  assert.ok(AiDecision.PROFILES.medium.aimAngleErrorDegrees >
    AiDecision.PROFILES.hard.aimAngleErrorDegrees);
  assert.notEqual(easy.angleDegrees, candidate.angleDegrees);
});

test("aim error leaves movement proposals unchanged", () => {
  const movementAction = { type: "move", direction: 1, distance: 1.25 };
  assert.equal(AiDecision.applyAimError(movementAction, { difficulty: "easy", seed: 1 }), movementAction);
});


test("angle-only special attacks receive reproducible aim error without adding a power value", () => {
  const candidate = {
    type: "attack", attackType: "special", specialBehavior: "sniper",
    angleDegrees: 90, score: 20
  };
  const first = AiDecision.applyAimError(candidate, {
    difficulty: "easy", seed: "special-aim-4"
  });
  const second = AiDecision.applyAimError(candidate, {
    difficulty: "easy", seed: "special-aim-4"
  });
  assert.deepEqual(first, second);
  assert.notEqual(first.angleDegrees, candidate.angleDegrees);
  assert.ok(Math.abs(first.aimError.angleDegrees) <= 4.5);
  assert.equal(first.aimError.power, 0);
  assert.equal("power" in first, false);
});

test("non-aimed special actions remain unchanged by aim error", () => {
  const fortify = { type: "attack", attackType: "special", specialBehavior: "fortify" };
  assert.equal(AiDecision.applyAimError(fortify, {
    difficulty: "easy", seed: "special-aim-5"
  }), fortify);
});
