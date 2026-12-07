"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Draft = require("../src/sim/draft.js");
const CharacterRoster = require("../src/sim/roster.js");

const roster = Array.from({ length: 15 }, (_, index) => ({
  id: "fighter-" + String(index + 1).padStart(2, "0"),
  archetype: ["assault", "demolition", "marksman", "defense", "support"][index % 5]
}));

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("four-per-team snake draft alternates in a 1-2-2-2-1 pattern", () => {
  const draft = Draft.create({ roster, random: seeded(1) });
  const order = [];
  while (!draft.complete) {
    order.push(draft.currentTeam);
    draft.pickRandom();
  }
  assert.deepEqual(order, [0, 1, 1, 0, 0, 1, 1, 0]);
  assert.equal(draft.getState().teams[0].length, 4);
  assert.equal(draft.getState().teams[1].length, 4);
});

test("snake order can start with the red team", () => {
  const draft = Draft.create({ roster, firstTeam: 1, random: seeded(2) });
  assert.equal(draft.currentTeam, 1);
  draft.pickRandom();
  assert.equal(draft.currentTeam, 0);
  draft.pickRandom();
  assert.equal(draft.currentTeam, 0);
});

test("manual picks reject duplicates, unavailable characters, and out-of-turn actions", () => {
  const draft = Draft.create({ roster, random: seeded(3) });
  draft.pick("fighter-01");
  assert.throws(() => draft.pick("fighter-01"), /unavailable or already drafted/);
  assert.throws(() => draft.pick("not-in-roster"), /unavailable or already drafted/);
  draft.finishRandom();
  assert.throws(() => draft.pickRandom(), /already complete/);
});

test("CPU picks favor an archetype not yet represented on its team", () => {
  const balancedRoster = [
    { id: "a1", archetype: "assault" },
    { id: "a2", archetype: "assault" },
    { id: "d1", archetype: "demolition" },
    { id: "d2", archetype: "demolition" },
    { id: "m1", archetype: "marksman" },
    { id: "m2", archetype: "marksman" },
    { id: "s1", archetype: "support" },
    { id: "s2", archetype: "support" },
    { id: "x1", archetype: "defense" }
  ];
  const draft = Draft.create({ roster: balancedRoster, random: () => 0 });
  draft.pick("a1");
  draft.pick("a2");
  const cpuPick = draft.pickCpu();
  assert.notEqual(cpuPick.archetype, "assault");
});

test("CPU, random, and finish-random paths complete without duplicate characters", () => {
  const draft = Draft.create({ roster, random: seeded(9) });
  draft.pickCpu();
  draft.pickRandom();
  draft.finishRandom();
  const state = draft.getState();
  const selected = [...state.teams[0], ...state.teams[1]];
  assert.equal(state.complete, true);
  assert.equal(selected.length, 8);
  assert.equal(new Set(selected.map(character => character.id)).size, 8);
  assert.equal(state.available.length, 7);
});

test("invalid roster definitions are rejected", () => {
  assert.throws(() => Draft.create({ roster: roster.slice(0, 7) }), /enough roster entries/);
  const duplicateRoster = Array.from({ length: 8 }, (_, index) => ({ id: index === 0 ? "same" : index === 1 ? "same" : "fighter-" + index }));
  assert.throws(() => Draft.create({ roster: duplicateRoster }), /unique/);
});


test("uneven teams draft all selected characters in alternating snake order", () => {
  const draft = Draft.create({ roster, picksPerTeam: [4, 1], random: seeded(21) });
  const order = [];
  while (!draft.complete) { order.push(draft.currentTeam); draft.pickRandom(); }
  assert.deepEqual(order, [0, 1, 0, 0, 0]);
  assert.deepEqual(draft.getState().teams.map(team => team.length), [4, 1]);
});

test("one-versus-one and one-versus-three drafts are supported", () => {
  for (const sizes of [[1, 1], [1, 3]]) {
    const draft = Draft.create({ roster, picksPerTeam: sizes, random: seeded(22) });
    draft.finishRandom();
    assert.deepEqual(draft.getState().teams.map(team => team.length), sizes);
  }
});

test("the full sixteen-character roster supports an 8v8 CPU draft", () => {
  const draft = Draft.create({ roster: CharacterRoster, picksPerTeam: [8, 8], random: seeded(808) });
  while (!draft.complete) {
    if (draft.currentTeam === 0) draft.pickRandom();
    else draft.pickCpu();
  }
  const state = draft.getState();
  assert.deepEqual(state.teams.map(team => team.length), [8, 8]);
  assert.equal(state.available.length, 0);
  assert.equal(new Set(state.teams.flat().map(character => character.id)).size, 16);
});

test("finish-random completes a full 8v8 draft rather than stopping at four per team", () => {
  const draft = Draft.create({ roster: CharacterRoster, picksPerTeam: [8, 8], random: seeded(818) });
  const state = draft.finishRandom();
  assert.equal(state.complete, true);
  assert.deepEqual(state.teams.map(team => team.length), [8, 8]);
  assert.equal(state.available.length, 0);
});
