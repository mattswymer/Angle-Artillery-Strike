"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiTargetSolver = require("./ai-target-solver.js");

test("selectSolution prefers a safe full-power straight shot over a lob", () => {
  const straight = {
    targetId: "0-1", targetDistance: 12,
    angleDegrees: 0, power: 100, directFire: true,
    hit: true, closestApproach: 0, robustness: 8
  };
  const lob = {
    targetId: "0-1", targetDistance: 12,
    angleDegrees: 48, power: 70, directFire: false,
    hit: true, closestApproach: 0, robustness: 12
  };

  const selected = AiTargetSolver.selectSolution([lob, straight], {
    difficulty: "medium", errorBand: 0, seed: "direct-shot"
  });

  assert.equal(selected, straight);
});

test("selectSolution prioritizes the nearest opponent in close quarters", () => {
  const nearby = {
    targetId: "0-1", targetDistance: 2.2,
    angleDegrees: 0, power: 100, directFire: true,
    hit: true, closestApproach: 0, robustness: 8
  };
  const farther = {
    targetId: "0-2", targetDistance: 4.6,
    angleDegrees: 0, power: 100, directFire: true,
    hit: true, closestApproach: 0, robustness: 12
  };

  const selected = AiTargetSolver.selectSolution([farther, nearby], {
    difficulty: "medium", errorBand: 0, seed: "close-target"
  });

  assert.equal(selected, nearby);
});

test("solver rejects a direct hit whose blast would damage a teammate", () => {
  const columns = 840;
  const rows = 200;
  const mask = Array(columns * rows).fill(0);
  for (let column = 0; column < columns; column++) mask[column] = 1;

  const terrain = {
    mask, width: 84, height: 20, originY: 0,
    cellSize: 0.1, columns, rows
  };
  const muzzleOrigins = Array.from({ length: 360 }, (_, angleDegrees) => ({
    angleDegrees, x: 11.5, y: 2.1
  }));
  const snapshot = {
    actor: { id: "1-1", x: 10, y: 1.5 },
    allies: [{ id: "1-2", x: 20.5, y: 1.5 }],
    terrain,
    enemyTracks: [{
      id: "0-1", lastKnown: { x: 20, y: 1.5 }
    }],
    settings: { worldWidth: 84 }
  };

  const solutions = AiTargetSolver.solve(snapshot, {
    muzzleOrigins, gravity: 10, timeStep: 1 / 50,
    maxTime: 6, maxNearMissDistance: 2.25
  });

  assert.equal(
    solutions.some(item => item.angleDegrees === 0 && item.power === 100),
    false,
    "the direct shot must be rejected because its blast overlaps the teammate"
  );
});

test("selectSolution avoids repeating an unproductive terrain impact when an alternative exists", () => {
  const repeated = {
    targetId: "0-1", targetDistance: 18,
    angleDegrees: 42, power: 70, directFire: false,
    hit: false, closestApproach: 0.4, robustness: 8,
    repeatImpact: true
  };
  const alternative = {
    targetId: "0-1", targetDistance: 18,
    angleDegrees: 51, power: 76, directFire: false,
    hit: false, closestApproach: 0.45, robustness: 5,
    repeatImpact: false
  };

  const selected = AiTargetSolver.selectSolution([repeated, alternative], {
    difficulty: "medium", errorBand: 0.5, seed: "valley"
  });

  assert.equal(selected, alternative);
});

test("selectSolution applies a separate honing error band to each target", () => {
  const firstTargetMiss = {
    targetId: "0-1", targetDistance: 14,
    angleDegrees: 38, power: 72, directFire: false,
    hit: false, closestApproach: 1.0, robustness: 8
  };
  const secondTargetMiss = {
    targetId: "0-2", targetDistance: 15,
    angleDegrees: 42, power: 74, directFire: false,
    hit: false, closestApproach: 0.5, robustness: 8
  };

  const selected = AiTargetSolver.selectSolution(
    [firstTargetMiss, secondTargetMiss],
    {
      difficulty: "medium",
      errorBands: { "0-1": 1.4, "0-2": 0.2 },
      seed: "independent-honing"
    }
  );

  assert.equal(selected, firstTargetMiss);
});

test("terrain between shooter and target invalidates a direct near miss", () => {
  const blocked = AiTargetSolver.terrainBlocksTargetForShot(
    { x: 30, y: 2 },
    { x: 52, y: 4 },
    { x: 51.2, y: 2.2, type: "terrain" }
  );
  const clear = AiTargetSolver.terrainBlocksTargetForShot(
    { x: 30, y: 2 },
    { x: 52, y: 4 },
    { x: 52.4, y: 2.2, type: "terrain" }
  );
  const nonTerrain = AiTargetSolver.terrainBlocksTargetForShot(
    { x: 30, y: 2 },
    { x: 52, y: 4 },
    { x: 51.2, y: 2.2, type: "boundary" }
  );
  assert.equal(blocked, true);
  assert.equal(clear, false);
  assert.equal(nonTerrain, false);
});

test("target selection distributes comparable viable shots across opponents", () => {
  const solutions = [];
  for (const targetId of ["blue-1", "blue-2", "blue-3"]) {
    for (let index = 0; index < 20; index++) {
      solutions.push({
        targetId,
        hit: true,
        closestApproach: 0,
        targetDistance: 18 + index * 0.1,
        directFire: false,
        power: 70 + index,
        robustness: 8
      });
    }
  }
  const selectedTargets = new Set();
  for (let seed = 0; seed < 30; seed++) {
    const selected = AiTargetSolver.selectSolution(solutions, {
      difficulty: "medium",
      seed: "target-balance-" + seed
    });
    selectedTargets.add(selected.targetId);
  }
  assert.equal(selectedTargets.size, 3);
});
