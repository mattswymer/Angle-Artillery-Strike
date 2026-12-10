"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const AiInformation = require("../src/sim/ai-information.js");

function terrain(withWall = true) {
  const width = 40, height = 12, cellSize = 1, columns = 40, rows = 12, originY = -4;
  const mask = new Array(columns * rows).fill(0);
  for (let row = 5; row < rows; row++) {
    for (let column = 0; column < columns; column++) mask[row * columns + column] = 1;
  }
  if (withWall) {
    for (let row = 0; row < rows; row++) mask[row * columns + 15] = 1;
  }
  return { width, height, cellSize, columns, rows, originY, mask };
}

test("unseen enemy tracks lose confidence and gain uncertainty without becoming unusable", () => {
  for (const difficulty of ["easy", "medium", "hard"]) {
    const memory = AiInformation.create({ seed: 17 });
    memory.initialize([
      { id: "blue-1", team: 0, x: 30, y: 0.1, alive: true }
    ], 0, difficulty);
    let tracks = memory.getTracks();
    const initialRadius = tracks[0].uncertaintyRadius;
    for (let turn = 1; turn <= 10; turn++) {
      tracks = memory.update({
        observers: [{ id: "red-1", team: 1, x: 5, y: 0.1, alive: true }],
        opponents: [{ id: "blue-1", team: 0, x: 30 + turn * 0.2, y: 0.1, alive: true }],
        terrain: terrain(),
        turnNumber: turn,
        difficulty
      });
    }
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].currentlyObservable, false);
    assert.ok(tracks[0].confidence >= 0.12);
    assert.ok(tracks[0].uncertaintyRadius > initialRadius);
    assert.ok(tracks[0].uncertaintyRadius <= 8.5);
  }
});

test("a fresh line-of-sight observation resets stale uncertainty", () => {
  const memory = AiInformation.create({ seed: 19 });
  const opponents = [{ id: "blue-1", team: 0, x: 10, y: 0.1, alive: true }];
  memory.initialize(opponents, 0, "medium");
  memory.update({
    observers: [{ id: "red-1", team: 1, x: 2, y: 0.1, alive: true }],
    opponents, terrain: terrain(false), turnNumber: 1, difficulty: "medium"
  });
  const fresh = memory.getTracks()[0];
  assert.equal(fresh.currentlyObservable, true);
  assert.equal(fresh.confidence, AiInformation.DIFFICULTY.medium.confidence);
  assert.equal(fresh.uncertaintyRadius, AiInformation.DIFFICULTY.medium.observationError);
});
