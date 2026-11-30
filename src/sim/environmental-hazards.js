(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.EnvironmentalHazards = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BARREL_RADIUS = 0.24;
  const MINE_RADIUS = 0.19;
  const MINE_TRIGGER_RADIUS = 0.72;

  function selectSpawnPositions(random, surfaceAt, combatants, worldWidth, count = 3, hasGroundSupport = () => true, occupied = []) {
    const candidates = [];
    for (let x = 1.25; x <= worldWidth - 1.25; x += 0.25) {
      if (!hasGroundSupport(x)) continue;
      const y = surfaceAt(x) + BARREL_RADIUS;
      const clear = combatants.every(character => {
        const p = character.body.getPosition();
        return Math.hypot(p.x - x, p.y - y) >= 1.15;
      }) && occupied.every(position => Math.abs(position.x - x) >= 1.25);
      if (clear) candidates.push({ x, y: surfaceAt(x) + MINE_RADIUS * 0.45 });
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const selected = [];
    for (const minimumSpacing of [2.5, 1.8]) {
      for (const candidate of candidates) {
        if (selected.length >= count) break;
        if (selected.every(position => Math.abs(position.x - candidate.x) >= minimumSpacing)) selected.push(candidate);
      }
      if (selected.length >= count) break;
    }
    return selected;
  }

  function create(Planck, world) {
    let nextId = 1;
    const hazards = new Map();

    function addType(type, x, y) {
      const id = nextId++;
      const radius = type === "explosive-barrel" ? BARREL_RADIUS : MINE_RADIUS;
      const body = world.createBody({
        type: "static", position: Planck.Vec2(x, y),
        userData: { kind: "hazard", hazardType: type, hazardId: id }
      });
      const fixture = body.createFixture({
        shape: new Planck.Circle(radius),
        isSensor: type === "landmine",
        friction: 0.72, restitution: 0.08
      });
      fixture.setUserData({ kind: "hazard", hazardType: type, hazardId: id });
      const hazard = { id, type, body, radius };
      hazards.set(id, hazard);
      return hazard;
    }

    function get(id) {
      const hazard = hazards.get(id);
      if (!hazard) return null;
      const p = hazard.body.getPosition();
      return { id, x: p.x, y: p.y, hazardType: hazard.type };
    }

    function trigger(id) {
      const position = get(id);
      if (!position) return null;
      const hazard = hazards.get(id);
      hazards.delete(id);
      world.destroyBody(hazard.body);
      return position;
    }

    function triggerWithin(center, radius) {
      const triggered = [];
      for (const [id, hazard] of hazards) {
        const p = hazard.body.getPosition();
        if (Math.hypot(p.x - center.x, p.y - center.y) <= radius + hazard.radius) {
          const result = trigger(id);
          if (result) triggered.push(result);
        }
      }
      return triggered;
    }

    function triggerNearby(combatants) {
      for (const [id, hazard] of hazards) {
        if (hazard.type !== "landmine") continue;
        const p = hazard.body.getPosition();
        const target = combatants.find(character => {
          if (character.eliminated) return false;
          const actor = character.body.getPosition();
          return Math.hypot(actor.x - p.x, actor.y - p.y) <= MINE_TRIGGER_RADIUS;
        });
        if (target) return { ...trigger(id), triggeredBy: target };
      }
      return null;
    }

    function draw(context, worldToScreen) {
      for (const hazard of hazards.values()) {
        const p = hazard.body.getPosition();
        const screen = worldToScreen(p.x, p.y);
        const radius = Math.max(4, Math.hypot(
          worldToScreen(p.x + hazard.radius, p.y).x - screen.x,
          worldToScreen(p.x + hazard.radius, p.y).y - screen.y
        ));
        context.save();
        context.translate(screen.x, screen.y);
        if (hazard.type === "explosive-barrel") {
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
        } else {
          context.fillStyle = "#303b3d";
          context.strokeStyle = "#111b20";
          context.lineWidth = Math.max(1.2, radius * 0.18);
          context.beginPath();
          context.ellipse(0, 0, radius * 1.12, radius * 0.58, 0, 0, Math.PI * 2);
          context.fill();
          context.stroke();
          context.fillStyle = "#c5a65e";
          context.beginPath();
          context.arc(0, 0, Math.max(1.5, radius * 0.19), 0, Math.PI * 2);
          context.fill();
          context.strokeStyle = "#687477";
          context.lineWidth = Math.max(1, radius * 0.1);
          context.beginPath();
          context.moveTo(-radius * 0.72, radius * 0.55);
          context.lineTo(radius * 0.72, radius * 0.55);
          context.stroke();
        }
        context.restore();
      }
    }

    return {
      add: (x, y) => addType("explosive-barrel", x, y),
      addMine: (x, y) => addType("landmine", x, y),
      get, trigger, triggerWithin, triggerNearby, draw,
      get count() { return hazards.size; },
      get barrelCount() { return [...hazards.values()].filter(h => h.type === "explosive-barrel").length; },
      get mineCount() { return [...hazards.values()].filter(h => h.type === "landmine").length; },
      get radius() { return BARREL_RADIUS; },
      get mineTriggerRadius() { return MINE_TRIGGER_RADIUS; }
    };
  }

  return { create, BARREL_RADIUS, MINE_RADIUS, MINE_TRIGGER_RADIUS, selectSpawnPositions };
});
