(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.EnvironmentalHazards = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BARREL_RADIUS = 0.24;
  const MINE_RADIUS = 0.19;
  const MINE_TRIGGER_RADIUS = 1.05;
  const FIRE_RADIUS = 0.72;
  const FIRE_DAMAGE_INTERVAL = 0.9;
  const FIRE_DAMAGE = 5;

  function selectSpawnPositions(random, surfaceAt, combatants, worldWidth, count = 3, hasGroundSupport = () => true, occupied = []) {
    const candidates = [];
    for (let x = 1.25; x <= worldWidth - 1.25; x += 0.25) {
      if (!hasGroundSupport(x)) continue;
      const y = surfaceAt(x) + BARREL_RADIUS;
      const clear = combatants.every(character => {
        const p = character.body.getPosition();
        return Math.hypot(p.x - x, p.y - y) >= 1.15;
      }) && occupied.every(position => Math.abs(position.x - x) >= 1.25);
      if (clear) candidates.push({ x, y });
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
    const fires = new Map();

    function addType(type, x, y, owner = null) {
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
      const hazard = { id, type, body, radius, owner, armed: type !== "landmine" || !owner, inside: new Set() };
      hazards.set(id, hazard);
      return hazard;
    }

    function addFire(x, y) {
      const id = nextId++;
      const body = world.createBody({ type: "static", position: Planck.Vec2(x, y), userData: { kind: "fire", fireId: id } });
      fires.set(id, { id, body, radius: FIRE_RADIUS, damagedTurn: new Map() });
      return fires.get(id);
    }

    function tickFire(activeCharacter, turnNumber) {
      if (!activeCharacter || activeCharacter.eliminated) return [];
      const events = [];
      const actor = activeCharacter.body.getPosition();
      for (const [id, fire] of fires) {
        const p = fire.body.getPosition();
        if (Math.hypot(actor.x - p.x, actor.y - p.y) > fire.radius + 0.28) continue;
        if (fire.damagedTurn.get(activeCharacter) === turnNumber) continue;
        events.push({ character: activeCharacter, damage: FIRE_DAMAGE, x: p.x, y: p.y, fireId: id });
        fire.damagedTurn.set(activeCharacter, turnNumber);
      }
      return events;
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

    function triggerTypeWithin(center, radius, type) {
      const triggered = [];
      for (const [id, hazard] of hazards) {
        if (hazard.type !== type) continue;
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
        if (!hazard.armed) {
          const ownerPosition = hazard.owner && !hazard.owner.eliminated ? hazard.owner.body.getPosition() : null;
          if (ownerPosition && Math.hypot(ownerPosition.x - p.x, ownerPosition.y - p.y) <= MINE_TRIGGER_RADIUS * 1.35) {
            for (const character of combatants) {
              if (character.eliminated) continue;
              const actor = character.body.getPosition();
              if (Math.hypot(actor.x - p.x, actor.y - p.y) <= MINE_TRIGGER_RADIUS) hazard.inside.add(character);
            }
            continue;
          }
          hazard.armed = true;
        }
        let enteredTarget = null;
        for (const character of combatants) {
          if (character.eliminated) continue;
          const actor = character.body.getPosition();
          const inside = Math.hypot(actor.x - p.x, actor.y - p.y) <= MINE_TRIGGER_RADIUS;
          if (!inside) hazard.inside.delete(character);
          else if (!hazard.inside.has(character)) {
            hazard.inside.add(character);
            enteredTarget ||= character;
          }
        }
        if (enteredTarget) return { ...trigger(id), triggeredBy: enteredTarget };
      }
      return null;
    }

  function snapshot() {
      const barrels = [];
      const mines = [];
      const firePatches = [];

      for (const hazard of hazards.values()) {
        const position = hazard.body.getPosition();
        const record = Object.freeze({
          id: hazard.id,
          x: position.x,
          y: position.y,
          radius: hazard.radius,
          armed: hazard.type !== "landmine" || hazard.armed
        });
        if (hazard.type === "landmine") mines.push(record);
        else if (hazard.type === "explosive-barrel") barrels.push(record);
      }

      for (const fire of fires.values()) {
        const position = fire.body.getPosition();
        firePatches.push(Object.freeze({
          id: fire.id,
          x: position.x,
          y: position.y,
          radius: fire.radius
        }));
      }

      return Object.freeze({
        barrels: Object.freeze(barrels),
        mines: Object.freeze(mines),
        fires: Object.freeze(firePatches),
        constants: Object.freeze({
          mineTriggerRadius: MINE_TRIGGER_RADIUS,
          fireRadius: FIRE_RADIUS
        })
      });
    }

    function draw(context, worldToScreen, time = 0) {
      for (const fire of fires.values()) {
        const p = fire.body.getPosition();
        const screen = worldToScreen(p.x, p.y);
        const radius = Math.max(9, Math.abs(worldToScreen(p.x + fire.radius, p.y).x - screen.x) * 1.45);
        context.save();
        context.translate(screen.x, screen.y);
        context.globalAlpha = 1;
        context.shadowColor = "#ff6a24";
        context.shadowBlur = radius * 0.9;
        context.fillStyle = "#c9431f";
        context.beginPath();
        context.ellipse(0, radius * 0.12, radius * 1.15, radius * 0.34, 0, 0, Math.PI * 2);
        context.fill();
        context.shadowBlur = radius * 0.25;
        for (let flame = 0; flame < 5; flame++) {
          const x = (flame - 2) * radius * 0.38;
          const flicker = Math.sin(time * 0.018 + flame * 1.7 + fire.id);
          const height = radius * (0.85 + 0.22 * flicker);
          context.fillStyle = flame % 2 === 0 ? "#ff7130" : "#ffad43";
          context.beginPath();
          context.moveTo(x - radius * 0.19, radius * 0.18);
          context.quadraticCurveTo(x - radius * 0.32, -height * 0.38, x, -height);
          context.quadraticCurveTo(x + radius * 0.3, -height * 0.38, x + radius * 0.19, radius * 0.18);
          context.closePath();
          context.fill();
          context.fillStyle = "#fff0a8";
          context.beginPath();
          context.ellipse(x, radius * 0.03, radius * 0.075, radius * 0.18, 0, 0, Math.PI * 2);
          context.fill();
        }
        context.restore();
      }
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
      addMine: (x, y, owner = null) => addType("landmine", x, y, owner),
      addFire, tickFire,
      get, snapshot, trigger, triggerWithin, triggerTypeWithin, triggerNearby, draw,
      get count() { return hazards.size; },
      get barrelCount() { return [...hazards.values()].filter(h => h.type === "explosive-barrel").length; },
      get mineCount() { return [...hazards.values()].filter(h => h.type === "landmine").length; },
      get fireCount() { return fires.size; },
      get radius() { return BARREL_RADIUS; },
      get mineTriggerRadius() { return MINE_TRIGGER_RADIUS; }
    };
  }

  return { create, BARREL_RADIUS, MINE_RADIUS, MINE_TRIGGER_RADIUS, FIRE_RADIUS, FIRE_DAMAGE, FIRE_DAMAGE_INTERVAL, selectSpawnPositions };
});
