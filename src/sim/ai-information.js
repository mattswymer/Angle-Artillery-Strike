(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiInformation = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DIFFICULTY = Object.freeze({
    easy: Object.freeze({ observationError: 0.55, staleGrowth: 2.7, confidence: 0.68 }),
    medium: Object.freeze({ observationError: 0.3, staleGrowth: 2.7, confidence: 0.84 }),
    hard: Object.freeze({ observationError: 0.12, staleGrowth: 2.7, confidence: 0.94 })
  });

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function stableRandom(id, turnNumber, seed) {
    let state = (seed ^ Math.imul(turnNumber + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < String(id).length; i++) {
      state = Math.imul(state ^ String(id).charCodeAt(i), 0x45d9f3b) >>> 0;
    }
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function positionOf(value, label) {
    if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) {
      throw new TypeError(label + " must contain finite x and y coordinates");
    }
    return { x: value.x, y: value.y };
  }

  function terrainIsSolid(terrain, x, y) {
    if (x < 0 || x >= terrain.width || y < terrain.originY ||
        y >= terrain.originY + terrain.height) return false;
    const column = Math.floor(x / terrain.cellSize);
    const row = Math.floor((y - terrain.originY) / terrain.cellSize);
    if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) return false;
    return terrain.mask[row * terrain.columns + column] === 1;
  }

  function hasLineOfSight(observer, target, terrain, options = {}) {
    if (!terrain || !terrain.mask || !Number.isFinite(terrain.cellSize)) {
      throw new TypeError("A terrain occupancy snapshot is required");
    }
    const from = positionOf(observer, "observer");
    const to = positionOf(target, "target");
    const observerHeight = Number.isFinite(options.observerHeight) ? options.observerHeight : 1.15;
    const targetHeight = Number.isFinite(options.targetHeight) ? options.targetHeight : 1.15;
    const start = { x: from.x, y: from.y + observerHeight };
    const end = { x: to.x, y: to.y + targetHeight };
    const length = distance(start, end);
    if (length <= 0.7) return true;

    const step = Math.max(0.025, terrain.cellSize * 0.5);
    const steps = Math.ceil(length / step);
    const endpointClearance = Math.min(0.35, length * 0.2);
    for (let index = 1; index < steps; index++) {
      const t = index / steps;
      const travelled = length * t;
      if (travelled < endpointClearance || length - travelled < endpointClearance) continue;
      const x = start.x + (end.x - start.x) * t;
      const y = start.y + (end.y - start.y) * t;
      if (terrainIsSolid(terrain, x, y)) return false;
    }
    return true;
  }

  function create(options = {}) {
    const seed = Number.isInteger(options.seed) ? options.seed >>> 0 : 1;
    const tracks = new Map();
    const ages = new Map();

    function profileFor(difficulty) {
      return DIFFICULTY[String(difficulty || "medium").toLowerCase()] || DIFFICULTY.medium;
    }

    function makeEstimate(enemy, turnNumber, profile) {
      const actual = positionOf(enemy, "opponent");
      const random = stableRandom(enemy.id, turnNumber, seed);
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * profile.observationError;
      return {
        x: actual.x + Math.cos(angle) * radius,
        y: actual.y + Math.sin(angle) * radius
      };
    }

    function observe(enemy, turnNumber, profile) {
      const id = String(enemy.id);
      const previous = tracks.get(id);
      const estimate = makeEstimate(enemy, turnNumber, profile);
      const elapsedTurns = previous
        ? Math.max(1, turnNumber - previous.lastObservedTurn)
        : 1;
      const movement = previous
        ? {
            x: (estimate.x - previous.lastKnown.x) / elapsedTurns,
            y: (estimate.y - previous.lastKnown.y) / elapsedTurns
          }
        : { x: 0, y: 0 };
      tracks.set(id, {
        id,
        team: enemy.team == null ? null : enemy.team,
        lastKnown: estimate,
        lastObservedTurn: turnNumber,
        confidence: profile.confidence,
        uncertaintyRadius: profile.observationError,
        movement,
        currentlyObservable: true
      });
      ages.set(id, 0);
    }

    function initialize(opponents, turnNumber = 0, difficulty = "medium") {
      if (!Array.isArray(opponents)) throw new TypeError("opponents must be an array");
      if (!Number.isInteger(turnNumber)) throw new TypeError("turnNumber must be an integer");
      tracks.clear();
      ages.clear();
      const profile = profileFor(difficulty);
      for (const enemy of opponents) {
        if (!enemy || enemy.alive === false || enemy.eliminated === true) continue;
        if (enemy.id == null) throw new TypeError("Every opponent requires a stable id");
        observe(enemy, turnNumber, profile);
      }
      return getTracks();
    }

    function update({ observers, opponents, terrain, turnNumber, difficulty = "medium" } = {}) {
      if (!Array.isArray(observers)) throw new TypeError("observers must be an array");
      if (!Array.isArray(opponents)) throw new TypeError("opponents must be an array");
      if (!Number.isInteger(turnNumber)) throw new TypeError("turnNumber must be an integer");
      if (!terrain || !terrain.mask) throw new TypeError("terrain occupancy snapshot is required");

      const profile = profileFor(difficulty);
      const livingObservers = observers.filter(observer =>
        observer && observer.alive !== false && observer.eliminated !== true &&
        Number.isFinite(observer.x) && Number.isFinite(observer.y)
      );

      for (const enemy of opponents) {
        if (!enemy || enemy.alive === false || enemy.eliminated === true) continue;
        if (enemy.id == null) throw new TypeError("Every opponent requires a stable id");
        const id = String(enemy.id);
        const visible = livingObservers.some(observer =>
          hasLineOfSight(observer, enemy, terrain)
        );
        if (visible) {
          observe(enemy, turnNumber, profile);
          continue;
        }

        const track = tracks.get(id);
        if (!track) continue;
        const age = (ages.get(id) || 0) + 1;
        ages.set(id, age);
        track.confidence = Math.max(0.03, profile.confidence * Math.exp(-age * 0.32));
        track.uncertaintyRadius = Math.min(
          Math.hypot(terrain.width, terrain.height),
          profile.observationError + age * profile.staleGrowth
        );
        track.currentlyObservable = false;
      }

      for (const [id] of tracks) {
        const stillPresent = opponents.some(enemy => enemy && String(enemy.id) === id &&
          enemy.alive !== false && enemy.eliminated !== true);
        if (!stillPresent) {
          tracks.delete(id);
          ages.delete(id);
        }
      }
      return getTracks();
    }

    function getTracks() {
      return Object.freeze(Array.from(tracks.values(), track => Object.freeze({
        id: track.id,
        team: track.team,
        lastKnown: Object.freeze({ x: track.lastKnown.x, y: track.lastKnown.y }),
        lastObservedTurn: track.lastObservedTurn,
        confidence: track.confidence,
        uncertaintyRadius: track.uncertaintyRadius,
        movement: Object.freeze({ x: track.movement.x, y: track.movement.y }),
        currentlyObservable: track.currentlyObservable
      })));
    }

    return { initialize, update, getTracks, hasLineOfSight };
  }

  return { create, hasLineOfSight, DIFFICULTY };
});
