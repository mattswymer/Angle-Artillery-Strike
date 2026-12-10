"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiDecision = require("./ai-decision.js");

test("Hard gives a worthwhile special a stronger preference than Medium", () => {
  const normal = { type: "attack", attackType: "normal", score: 30, expectedDamage: 30 };
  const special = { type: "attack", attackType: "special", score: 27, expectedDamage: 27 };
  const medium = AiDecision.chooseAction({
    attacks: [normal, special], difficulty: "medium", seed: "special-medium"
  });
  const hard = AiDecision.chooseAction({
    attacks: [normal, special], difficulty: "hard", seed: "special-hard",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(medium.action, normal);
  assert.equal(hard.action, special);
});

test("Easy does not receive an automatic special-attack preference", () => {
  const normal = { type: "attack", attackType: "normal", score: 31, expectedDamage: 31 };
  const special = { type: "attack", attackType: "special", score: 30, expectedDamage: 30 };
  const easy = AiDecision.chooseAction({
    attacks: [normal, special], difficulty: "easy", seed: "special-easy",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(easy.action, normal);
});

test("special preference never makes a negative-value special selectable", () => {
  const normal = { type: "attack", attackType: "normal", score: 5, expectedDamage: 5 };
  const badSpecial = { type: "attack", attackType: "special", score: -2, expectedDamage: 0 };
  const result = AiDecision.chooseAction({
    attacks: [normal, badSpecial], difficulty: "hard", seed: "special-negative",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action, normal);
});

test("equal-value normal attacks retain priority over specials on Easy", () => {
  const normal = { type: "attack", attackType: "normal", score: 30, expectedDamage: 30 };
  const special = { type: "attack", attackType: "special", score: 30, expectedDamage: 30 };
  const result = AiDecision.chooseAction({
    attacks: [normal, special], difficulty: "easy", seed: "stable-equal-actions",
    choiceError: 0, choiceWindow: 0
  });
  assert.equal(result.action, normal);
});
