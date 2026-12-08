"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const TeamTurnOrder = require("../src/sim/team-turn-order.js");

const player = (team, number) => ({ team, number, eliminated: false, id: String(team) + String(number) });

test("team turns alternate even when one team has only one survivor", () => {
  const blue = [player(0, 1), player(0, 2), player(0, 3), player(0, 4)];
  const red = [player(1, 1), player(1, 2), player(1, 3), player(1, 4)];
  blue[1].eliminated = true;
  blue[2].eliminated = true;
  blue[3].eliminated = true;
  const order = TeamTurnOrder.create([blue, red], 0);
  const sequence = [order.start()];
  for (let i = 0; i < 5; i++) sequence.push(order.advance());
  assert.deepEqual(sequence.map(p => p && p.id), ["01", "11", "01", "12", "01", "13"]);
});

test("each team's randomized roster order advances independently and skips eliminations", () => {
  const blue = [player(0, 3), player(0, 1), player(0, 2)];
  const red = [player(1, 2), player(1, 3), player(1, 1)];
  const order = TeamTurnOrder.create([blue, red], 1);
  assert.equal(order.start(), red[0]);
  blue[0].eliminated = true;
  assert.equal(order.advance(), blue[1]);
  red[1].eliminated = true;
  assert.equal(order.advance(), red[2]);
  assert.equal(order.advance(), blue[2]);
});

test("turn scheduler ends the match instead of giving the surviving team consecutive turns", () => {
  const blue = [player(0, 1)];
  const red = [player(1, 1)];
  const order = TeamTurnOrder.create([blue, red], 0);
  assert.equal(order.start(), blue[0]);
  red[0].eliminated = true;
  assert.equal(order.advance(), null);
});


test("coin flip selects Blue or Red from a fair random result", () => {
  assert.equal(TeamTurnOrder.flipCoin(() => 0), 0);
  assert.equal(TeamTurnOrder.flipCoin(() => 0.499999), 0);
  assert.equal(TeamTurnOrder.flipCoin(() => 0.5), 1);
  assert.equal(TeamTurnOrder.flipCoin(() => 0.999999), 1);
});

test("coin flip rejects a non-function random source", () => {
  assert.throws(() => TeamTurnOrder.flipCoin(null), /random function/);
});
