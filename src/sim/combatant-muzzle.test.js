"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Combatant = require("./combatant.js");

test("passes the full battlefield width to the active character muzzle", () => {
  let activeOptions;
  const body = {
    snapToGround() {},
    setUserData() {},
    getFixtureList() { return null; }
  };
  const ActiveCharacter = {
    create(_Planck, _world, options) {
      activeOptions = options;
      return {
        body,
        snapToGround() {},
        muzzlePosition() {
          const handX = 50;
          return {
            x: Math.max(0.05, Math.min((options.worldWidth || 24) - 0.05, handX)),
            y: 1
          };
        }
      };
    }
  };

  const actor = Combatant.create(
    { Vec2: (x, y) => ({ x, y }) },
    {},
    {},
    { ActiveCharacter, x: 50, worldWidth: 84 }
  );

  assert.equal(activeOptions.worldWidth, 84);
  assert.deepEqual(actor.muzzlePosition(0), { x: 50, y: 1 });
});
