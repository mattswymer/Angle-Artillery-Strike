(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.EnvironmentalHazards = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BARREL_RADIUS = 0.24;


  function selectSpawnPositions(random, surfaceAt, combatants, worldWidth, count = 3, hasGroundSupport = () => true) {
    const candidates = [];
    for (let x = 1.25; x <= worldWidth - 1.25; x += 0.25) {
      if (!hasGroundSupport(x)) continue;
      const y = surfaceAt(x) + BARREL_RADIUS;
      const clear = combatants.every(character => {
        const p = character.body.getPosition();
        return Math.hypot(p.x - x, p.y - y) >= 1.15;
      });
      if (clear) candidates.push({ x, y });
    }

    // Shuffle candidate ground locations, then spread barrels across the map.
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const selected = [];
    for (const minimumSpacing of [2.5, 1.8]) {
      for (const candidate of candidates) {
        if (selected.length >= count) break;
        if (selected.every(position => Math.abs(position.x - candidate.x) >= minimumSpacing)) {
          selected.push(candidate);
        }
      }
      if (selected.length >= count) break;
    }
    return selected;
  }

  function create(Planck, world) {
    let nextId = 1;
    const barrels = new Map();

    function add(x, y) {
      const id = nextId++;
      const body = world.createBody({
        type: "static",
        position: Planck.Vec2(x, y),
        userData: { kind: "hazard", hazardType: "explosive-barrel", hazardId: id }
      });
      const fixture = body.createFixture({
        shape: new Planck.Circle(BARREL_RADIUS),
        friction: 0.72,
        restitution: 0.08
      });
      fixture.setUserData({ kind: "hazard", hazardType: "explosive-barrel", hazardId: id });
      const barrel = { id, body, radius: BARREL_RADIUS };
      barrels.set(id, barrel);
      return barrel;
    }

    function get(id) {
      const barrel = barrels.get(id);
      if (!barrel) return null;
      const position = barrel.body.getPosition();
      return { id, x: position.x, y: position.y };
    }

    function trigger(id) {
      const position = get(id);
      if (!position) return null;
      const barrel = barrels.get(id);
      barrels.delete(id);
      world.destroyBody(barrel.body);
      return position;
    }

    function triggerWithin(center, radius) {
      const triggered = [];
      for (const [id, barrel] of barrels) {
        const position = barrel.body.getPosition();
        if (Math.hypot(position.x - center.x, position.y - center.y) <= radius + BARREL_RADIUS) {
          const result = trigger(id);
          if (result) triggered.push(result);
        }
      }
      return triggered;
    }

    function draw(context, worldToScreen) {
      for (const barrel of barrels.values()) {
        const p = barrel.body.getPosition();
        const screen = worldToScreen(p.x, p.y);
        const radius = Math.max(4, Math.hypot(
          worldToScreen(p.x + BARREL_RADIUS, p.y).x - screen.x,
          worldToScreen(p.x + BARREL_RADIUS, p.y).y - screen.y
        ));
        context.save();
        context.translate(screen.x, screen.y);
        context.fillStyle = "#a83f32";
        context.strokeStyle = "#542b28";
        context.lineWidth = Math.max(1.5, radius * 0.13);
        context.beginPath();
        context.roundRect(-radius * 0.78, -radius, radius * 1.56, radius * 2, radius * 0.24);
        context.fill();
        context.stroke();
        context.strokeStyle = "#d9a15d";
        context.lineWidth = Math.max(1, radius * 0.16);
        for (const y of [-0.48, 0.48]) {
          context.beginPath();
          context.moveTo(-radius * 0.72, y * radius);
          context.lineTo(radius * 0.72, y * radius);
          context.stroke();
        }
        context.fillStyle = "#f0c77d";
        context.font = `bold ${Math.max(7, radius * 0.92)}px system-ui`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText("!", 0, 0);
        context.restore();
      }
    }

    return {
      add, get, trigger, triggerWithin, draw,
      get count() { return barrels.size; },
      get radius() { return BARREL_RADIUS; }
    };
  }

  return { create, BARREL_RADIUS, selectSpawnPositions };
});
