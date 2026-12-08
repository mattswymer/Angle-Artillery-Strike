"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiSnapshot = require("../src/sim/ai-snapshot.js");
const AiInformation = require("../src/sim/ai-information.js");
const AiAttackPlanner = require("../src/sim/ai-attack-planner.js");
const AiSpecialPlanner = require("../src/sim/ai-special-planner.js");
const AiMovement = require("../src/sim/ai-movement.js");
const AiDecision = require("../src/sim/ai-decision.js");

function combatTerrain({ wallColumn = null } = {}) {
  const width = 84, height = 15, cellSize = 1, originY = -7.5;
  const columns = width / cellSize, rows = height / cellSize;
  const mask = new Array(columns * rows).fill(0);
  if (wallColumn !== null) {
    for (let row = 0; row < rows; row++) mask[row * columns + wallColumn] = 1;
  }
  return {
    width, height, cellSize, originY, columns, rows, mask,
    materialMask: new Array(columns * rows).fill(0),
    surfaceHeights: new Array(columns).fill(2)
  };
}

function makeCombatScenario({ seed = 1, difficulty = "medium", wall = false, targetX = 25, allies = [] } = {}) {
  const actor = {
    id: "red-1", team: 1, x: 5, y: 3,
    health: 100, maxHealth: 100, active: true, facing: 1
  };
  const opponent = {
    id: "blue-1", team: 0, x: targetX, y: 2.1,
    health: 100, maxHealth: 100, alive: true
  };
  const terrain = combatTerrain({ wallColumn: wall ? 15 : null });
  const information = AiInformation.create({ seed });
  information.initialize([opponent], 0, difficulty);
  for (let turnNumber = 1; turnNumber <= 2; turnNumber++) {
    information.update({
      observers: [actor], opponents: [opponent], terrain,
      turnNumber, difficulty
    });
  }
  const snapshot = AiSnapshot.create({
    turnNumber: 2,
    actor,
    allies,
    terrain,
    hazards: { barrels: [], mines: [], fires: [], constants: {} },
    enemyTracks: information.getTracks(),
    settings: {
      difficulty, worldWidth: terrain.width, worldHeight: terrain.height,
      hazardsEnabled: true
    }
  });
  return { snapshot, information };
}

function makeMovementScenario({ fire = true } = {}) {
  const width = 20, height = 10, cellSize = 0.25, originY = -2.5;
  const columns = width / cellSize, rows = height / cellSize;
  const mask = new Array(columns * rows).fill(0);
  const surfaceRow = Math.floor((0 - originY) / cellSize);
  for (let row = surfaceRow; row < rows; row++) {
    for (let column = 0; column < columns; column++) mask[row * columns + column] = 1;
  }
  return AiSnapshot.create({
    turnNumber: 4,
    actor: { id: "red-1", team: 1, x: 5.2, y: 0.025, health: 100, maxHealth: 100 },
    allies: [],
    terrain: {
      width, height, cellSize, originY, columns, rows, mask,
      materialMask: new Array(columns * rows).fill(0),
      surfaceHeights: new Array(columns).fill(0)
    },
    hazards: {
      barrels: [], mines: [],
      fires: fire ? [{ id: "fire-1", x: 5.2, y: 0, radius: 0.72 }] : [],
      constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
    },
    enemyTracks: [],
    settings: { difficulty: "medium", worldWidth: width, worldHeight: height, hazardsEnabled: true }
  });
}

test("seeded open and occluded battle scenarios produce finite, reproducible AI decisions", () => {
  for (const difficulty of ["easy", "medium", "hard"]) {
    for (const seed of [11, 29]) {
      const { snapshot } = makeCombatScenario({
        seed, difficulty, wall: seed === 29, targetX: 25 + (seed % 3) * 2
      });
      const before = JSON.stringify(snapshot);
      const normal = AiAttackPlanner.evaluateAttacks(snapshot, {
        muzzleOrigin: { x: snapshot.actor.x, y: snapshot.actor.y + 0.65 },
        powers: [50, 65, 80, 95, 100],
        angleStepDegrees: 5,
        maxCandidates: 6
      });
      const special = AiSpecialPlanner.evaluateSpecials(snapshot, {
        characterId: "mortar", difficulty, specialCooldown: 0
      });
      const attacks = [...normal, ...special];
      const first = AiDecision.chooseAction({
        snapshot, attacks, movement: null, difficulty,
        seed: "scenario-" + seed + "-" + difficulty,
        choiceError: 0
      });
      const second = AiDecision.chooseAction({
        snapshot, attacks, movement: null, difficulty,
        seed: "scenario-" + seed + "-" + difficulty,
        choiceError: 0
      });

      if (attacks.length > 0) assert.ok(first.action);
      else assert.equal(first.action, null);
      assert.equal(first.action, second.action);
      assert.ok(first.candidates.every(candidate => Number.isFinite(candidate.utility)));
      assert.ok(attacks.every(candidate =>
        Number.isFinite(candidate.score) &&
        (!Number.isFinite(candidate.angleDegrees) ||
          (candidate.angleDegrees >= 0 && candidate.angleDegrees < 360))
      ));
      assert.ok(attacks.every(candidate =>
        !("liveEnemy" in candidate) && !("actualPosition" in candidate)
      ));
      assert.equal(JSON.stringify(snapshot), before);
    }
  }
});

test("occlusion ages enemy information and lowers expected attack value", () => {
  const fresh = makeCombatScenario({
    seed: 77, difficulty: "medium", wall: false, targetX: 25
  }).snapshot;
  const stale = makeCombatScenario({
    seed: 77, difficulty: "medium", wall: true, targetX: 25
  }).snapshot;
  const freshTrack = fresh.enemyTracks[0];
  const staleTrack = stale.enemyTracks[0];
  assert.ok(staleTrack.confidence < freshTrack.confidence);
  assert.ok(staleTrack.uncertaintyRadius > freshTrack.uncertaintyRadius);

  const options = {
    muzzleOrigin: { x: 5, y: 3.65 },
    powers: [50, 65, 80, 95, 100],
    angleStepDegrees: 5,
    maxCandidates: 6
  };
  const freshAttack = AiAttackPlanner.evaluateAttacks(fresh, options)[0];
  const staleAttack = AiAttackPlanner.evaluateAttacks(stale, options)[0];
  assert.ok(freshAttack);
  assert.ok(!staleAttack || staleAttack.expectedDamage < freshAttack.expectedDamage);
});

test("a teammate crossing the straight lane prevents Machine Gun from being proposed", () => {
  const { snapshot } = makeCombatScenario({
    seed: 19, difficulty: "hard", wall: false, targetX: 25,
    allies: [{
      id: "red-2", team: 1, x: 15, y: 2.55,
      health: 100, maxHealth: 100, active: true
    }]
  });
  const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
    characterId: "mortar", difficulty: "hard", specialCooldown: 0
  });
  assert.equal(candidates.some(candidate => candidate.specialBehavior === "machine-gun"), false);
});

test("the full movement evaluator supplies an escape that Easy prioritizes under immediate fire", () => {
  const snapshot = makeMovementScenario({ fire: true });
  const movement = AiMovement.evaluateMovement(snapshot);
  assert.ok(movement.action);
  assert.ok(movement.action.hazardRelief > 0);

  const lowValueAttack = {
    type: "attack", attackType: "normal", score: 8,
    expectedDamage: 8, knockoffScore: 0, indirectScore: 0,
    reason: "Low-value direct shot"
  };
  const easy = AiDecision.chooseAction({
    snapshot, attacks: [lowValueAttack], movement,
    difficulty: "easy", seed: "fire-escape", choiceError: 0
  });
  const hard = AiDecision.chooseAction({
    snapshot, attacks: [lowValueAttack], movement,
    difficulty: "hard", seed: "fire-escape", choiceError: 0
  });
  assert.equal(easy.action.type, "move");
  assert.equal(hard.action.type, "attack");
});

test("without an urgent hazard or positional gain, the AI does not waste a turn moving", () => {
  const snapshot = makeMovementScenario({ fire: false });
  const movement = AiMovement.evaluateMovement(snapshot);
  assert.equal(movement.action, null);
  const attack = {
    type: "attack", attackType: "normal", score: 12,
    expectedDamage: 12, knockoffScore: 0, indirectScore: 0
  };
  const decision = AiDecision.chooseAction({
    snapshot, attacks: [attack], movement,
    difficulty: "medium", seed: "no-wasted-move", choiceError: 0
  });
  assert.equal(decision.action, attack);
});


test("all 16 character specials remain valid across team sizes, hazards, and difficulty levels", () => {
  const characterIds = [
    "butcher", "rook", "torch", "grenade",
    "fuse", "tank", "buzzsaw", "atlas",
    "viper", "sprocket", "flint", "quarry",
    "slingshot", "mortar", "ricochet", "eraser"
  ];
  const scenarios = [
    { difficulty: "easy", seed: 101, wall: false, teamSize: 1 },
    { difficulty: "medium", seed: 202, wall: true, teamSize: 4 },
    { difficulty: "hard", seed: 303, wall: false, teamSize: 8 }
  ];

  for (const scenario of scenarios) {
    const base = makeCombatScenario({
      seed: scenario.seed, difficulty: scenario.difficulty,
      wall: scenario.wall, targetX: 25
    }).snapshot;
    const allies = Array.from({ length: scenario.teamSize - 1 }, (_, index) => ({
      id: "red-" + (index + 2), team: 1,
      x: 7 + index * 1.4, y: 3,
      health: 100, maxHealth: 100, active: true
    }));
    const enemyTracks = base.enemyTracks.concat([{
      id: "blue-2", team: 0,
      lastKnown: { x: 34, y: 2.6 },
      lastObservedTurn: base.turnNumber,
      confidence: scenario.difficulty === "easy" ? 0.68 : scenario.difficulty === "medium" ? 0.84 : 0.94,
      uncertaintyRadius: scenario.difficulty === "easy" ? 0.55 : scenario.difficulty === "medium" ? 0.3 : 0.12,
      movement: { x: -0.4, y: 0.05 },
      currentlyObservable: true
    }]);
    const snapshot = AiSnapshot.create({
      turnNumber: base.turnNumber, actor: base.actor, allies,
      terrain: base.terrain,
      hazards: {
        barrels: [{ id: "barrel-1", x: 22, y: 1.5, radius: 0.7, health: 100 }],
        mines: [{ id: "mine-1", x: 12, y: 1, radius: 0.19, armed: true }],
        fires: [{ id: "fire-1", x: 8, y: 1, radius: 0.72 }],
        constants: { mineTriggerRadius: 1.05, fireRadius: 0.72 }
      },
      enemyTracks,
      settings: base.settings
    });
    const muzzleOrigins = Array.from({ length: 360 }, (_, angleDegrees) => ({
      angleDegrees,
      x: snapshot.actor.x,
      y: snapshot.actor.y + 0.65
    }));
    const before = JSON.stringify(snapshot);

    for (const characterId of characterIds) {
      const candidates = AiSpecialPlanner.evaluateSpecials(snapshot, {
        characterId, difficulty: scenario.difficulty,
        specialCooldown: 0, muzzleOrigins
      });
      assert.ok(Array.isArray(candidates));
      assert.ok(candidates.every(candidate =>
        Number.isFinite(candidate.score) &&
        (!Number.isFinite(candidate.angleDegrees) ||
          (candidate.angleDegrees >= 0 && candidate.angleDegrees < 360))
      ), characterId + " produced an invalid candidate");
    }
    assert.equal(JSON.stringify(snapshot), before);
  }
});
