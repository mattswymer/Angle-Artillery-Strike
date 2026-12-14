"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiDecision = require("./ai-decision.js");

function movement(overrides = {}, protection = {}) {
  const action = {
    type: "move",
    score: 14,
    rawBenefit: 16,
    protectionGain: 0.1,
    hazardRelief: 0,
    edgeRelief: 0,
    firingLaneGain: 0.1,
    reason: "Improve position",
    ...overrides
  };
  return {
    action,
    currentProtection: {
      hazardRisk: 0,
      edgeRisk: 0,
      incomingExposure: 0,
      ...protection
    }
  };
}

function attack(score = 20) {
  return { type: "attack", attackType: "normal", score, expectedDamage: score };
}

test("Easy accepts a modest positional move instead of always taking a reasonable shot", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(20)], movement: movement(), difficulty: "easy",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action.type, "move");
});

test("Medium keeps a reasonable shot over a modest positional improvement", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(20)], movement: movement(), difficulty: "medium",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action.type, "attack");
});

test("Hard does not move for a small positional improvement", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(20)], movement: movement(), difficulty: "hard",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action.type, "attack");
});

test("Hard takes a strategically meaningful move when it competes with an attack", () => {
  const result = AiDecision.chooseAction({
    attacks: [attack(20)],
    movement: movement({ score: 34, rawBenefit: 36, firingLaneGain: 0.8 }),
    difficulty: "hard", choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action.type, "move");
});

test("Every difficulty moves when the actor faces imminent hazard danger", () => {
  for (const difficulty of ["easy", "medium", "hard"]) {
    const result = AiDecision.chooseAction({
      attacks: [attack(100)],
      movement: movement({ score: -10, rawBenefit: 0, hazardRelief: 0.8 }, { hazardRisk: 0.8 }),
      difficulty, choiceError: 0, choiceWindow: 0
    });
    assert.equal(result.action.type, "move", difficulty);
  }
});
