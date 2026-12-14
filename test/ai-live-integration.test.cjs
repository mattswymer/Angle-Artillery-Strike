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
    "src/sim/ai-target-solver.js",
    "src/sim/ai-aim-controller.js",
    "src/sim/ai-decision.js",
    "src/sim/ai-snapshot.js",
    "src/sim/ai-adapter.js",
    "src/main.js"
  ];
  const positions = ordered.map(script => html.indexOf('src="' + script + '"'));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions, positions.slice().sort((a, b) => a - b));
});

test("CPU setup exposes all three supported difficulty selections", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /id="ai-difficulty"/);
  for (const difficulty of ["easy", "medium", "hard"]) {
    assert.match(html, new RegExp('<option value="' + difficulty + '"'));
  }
});

test("live CPU supplies exact current opponent positions to the target solver", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /lastKnown: \{ x: position\.x, y: position\.y \}/);
  assert.match(source, /AiTargetSolver\.solve\(snapshot,[\s\S]{0,300}muzzleOrigins/);
  assert.doesNotMatch(source, /aiInformation\.update\(/);
  assert.ok(source.includes("aiAimController.getAimPoint("));
  assert.ok(source.includes("aiAimController.recordShot("));
  assert.ok(source.includes("aiAimController.recordImpact("));
});

test("live CPU fires the solver's integer angle and power without random personality actions", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /angleInput\.value = String\(Math\.round\(shot\.angleDegrees\)\)/);
  assert.match(source, /powerInput\.value = String\(Math\.round\(shot\.power\)\)/);
  assert.match(source, /fire\("normal"\)/);
  assert.doesNotMatch(source, /AiDecision\.applyAimError/);
  assert.match(source, /AiMovement\.evaluateMovement\(snapshot,\s*\{\s*preferredRange\s*\}\)/);
  assert.match(source, /AiDecision\.chooseAction\(/);
  assert.match(source, /decision\.action\?\.type === "move"/);
  assert.match(source, /aiMoveNoProgress >= 2/);
});


test("live CPU selects a physics-verified hit or controlled near miss from the angle-power map", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /AiTargetSolver\.selectSolution\(solutions/);
  assert.match(source, /lastKnown: \{ x: position\.x, y: position\.y \}/);
  assert.doesNotMatch(source, /lastKnown: \{ x: aimPlan\.x/);
  const solver = fs.readFileSync(path.join(root, "src/sim/ai-target-solver.js"), "utf8");
  assert.match(solver, /AiTrajectory\.closestApproach\(path\.points, target\)/);
  assert.match(solver, /maxNearMissDistance/);
  assert.match(solver, /terminatedAtTerrainBeforePassing/);
  assert.match(solver, /function selectSolution\(/);
  assert.match(solver, /item\.hit === true \|\| item\.closestApproach <= 2\.25/);
});


test("live CPU evaluates ready special attacks and can execute a selected special", () => {
  const source = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  assert.match(source, /AiSpecialPlanner\.evaluateSpecials\(snapshot/);
  assert.match(source, /characterId: character\.characterId/);
  assert.match(source, /specialCooldown: character\.weaponState\?\.specialCooldown/);
  assert.match(source, /decision\.action\?\.type === "attack" &&\s*decision\.action\.attackType === "special"/);
  assert.match(source, /fire\("special"\)/);
  assert.match(source, /normalExpectedDamage/);
});
