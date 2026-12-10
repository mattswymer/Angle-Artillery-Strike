"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("browser entrypoint parses after CPU turn integration", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.doesNotThrow(() => new vm.Script(source, { filename: "src/main.js" }));
});

test("AI browser modules load before the live game entrypoint in dependency order", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const ordered = [
    "src/sim/ai-information.js",
    "src/sim/ai-trajectory.js",
    "src/sim/ai-knockback.js",
    "src/sim/ai-indirect-damage.js",
    "src/sim/ai-special-planner.js",
    "src/sim/ai-protection.js",
    "src/sim/ai-movement.js",
    "src/sim/ai-attack-planner.js",
    "src/sim/ai-decision.js",
    "src/sim/ai-snapshot.js",
    "src/sim/ai-adapter.js",
    "src/main.js"
  ];
  const positions = ordered.map(script => html.indexOf('src="' + script + '"'));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions, positions.slice().sort((a, b) => a - b));
});

test("CPU setup exposes all three supported difficulty profiles", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /id="ai-difficulty"/);
  for (const difficulty of ["easy", "medium", "hard"]) {
    assert.match(html, new RegExp('<option value="' + difficulty + '"'));
  }
});


test("live CPU passes pose-specific muzzle origins into both attack planners", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /for \(let angleDegrees = 0; angleDegrees < 360; angleDegrees \+= 1\)/);
  assert.match(source, /AiAttackPlanner\.evaluateAttacks\(snapshot,[\s\S]{0,500}muzzleOrigins/);
  assert.match(source, /AiSpecialPlanner\\.evaluateSpecials\\(specialSnapshot,[\\s\\S]{0,500}muzzleOrigins/);
});

test("live CPU applies difficulty-scaled aim error to every action with an aim angle", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /Number\.isFinite\(decision\.action\.angleDegrees\)[\s\S]{0,250}AiDecision\.applyAimError/);
  assert.doesNotMatch(source, /attackType === "special"\s*\?\s*decision\.action/);
});
