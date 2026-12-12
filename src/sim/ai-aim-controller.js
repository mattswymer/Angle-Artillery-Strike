(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiAimController = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PROFILES = Object.freeze({
    easy: Object.freeze({ initialError: 1.8, decay: 0.84, minimumError: 0.18 }),
    medium: Object.freeze({ initialError: 1.45, decay: 0.82, minimumError: 0.14 }),
    hard: Object.freeze({ initialError: 1.1, decay: 0.78, minimumError: 0.1 })
  });

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function hash(value) {
    let result = 2166136261;
    for (const character of String(value)) {
      result ^= character.charCodeAt(0);
      result = Math.imul(result, 16777619);
    }
    return result >>> 0;
  }

  function random(seed) {
    let state = hash(seed) || 0x6d2b79f5;
    return function () {
      state += 0x6d2b79f5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function terrainFingerprint(terrain) {
    if (!terrain || (!Array.isArray(terrain.mask) && !ArrayBuffer.isView(terrain.mask))) return "none";
    let value = 2166136261;
    for (let index = 0; index < terrain.mask.length; index++) {
      value ^= terrain.mask[index] ? 1 : 0;
      value = Math.imul(value, 16777619);
    }
    return value >>> 0;
  }

  function create(options = {}) {
    const displacementThreshold = Number.isFinite(options.displacementThreshold)
      ? Math.max(0.05, options.displacementThreshold) : 0.45;
    const states = new Map();

    function keyFor(shooterId, targetId) {
      if (shooterId == null || targetId == null) {
        throw new TypeError("Shooter and target IDs are required");
      }
      return String(shooterId) + "->" + String(targetId);
    }

    function getAimPoint(input = {}) {
      const shooter = input.shooter;
      const target = input.target;
      if (!shooter || !target ||
          ![shooter.x, shooter.y, target.x, target.y].every(Number.isFinite)) {
        throw new TypeError("Shooter and target positions must be finite");
      }
      const key = keyFor(shooter.id, target.id);
      const difficulty = String(input.difficulty || "medium").toLowerCase();
      const profile = PROFILES[difficulty] || PROFILES.medium;
      const fingerprint = terrainFingerprint(input.terrain);
      let state = states.get(key);
      const moved = state && (
        distance(shooter, state.shooterPosition) > displacementThreshold ||
        distance(target, state.targetPosition) > displacementThreshold
      );
      const terrainChanged = state && state.terrainFingerprint !== fingerprint;
      const reset = !state || moved;

      if (reset) {
        state = {
          shooterPosition: { x: shooter.x, y: shooter.y },
          targetPosition: { x: target.x, y: target.y },
          terrainFingerprint: fingerprint,
          shots: 0,
          lastImpact: null
        };
        states.set(key, state);
      } else if (terrainChanged) {
        // The ballistic solution is recalculated every turn. Keep the
        // stationary-target accuracy progression, but discard impact feedback
        // learned against the previous terrain shape.
        state.terrainFingerprint = fingerprint;
        state.lastImpact = null;
      }

      const errorBand = Math.max(
        profile.minimumError,
        profile.initialError * Math.pow(profile.decay, state.shots)
      );
      const rng = random([
        input.seed ?? 0, key, state.shots, difficulty
      ].join(":"));
      const sign = rng() < 0.5 ? -1 : 1;
      const magnitude = errorBand * (0.55 + rng() * 0.45);
      let correction = 0;
      if (state.lastImpact && !state.lastImpact.hit) {
        correction = clamp(
          (target.x - state.lastImpact.x) * 0.55,
          -errorBand * 0.8,
          errorBand * 0.8
        );
      }
      const requestedOffset = clamp(
        sign * magnitude + correction,
        -errorBand,
        errorBand
      );
      const minimumX = Number.isFinite(input.worldWidth) ? 0.4 : -Infinity;
      const maximumX = Number.isFinite(input.worldWidth) ? input.worldWidth - 0.4 : Infinity;
      const x = clamp(target.x + requestedOffset, minimumX, maximumX);
      const offsetX = x - target.x;

      return Object.freeze({
        key,
        x,
        y: target.y,
        offsetX,
        errorBand,
        shots: state.shots,
        reset,
        terrainChanged: Boolean(terrainChanged)
      });
    }

    function recordShot(key) {
      const state = states.get(String(key));
      if (!state) return false;
      state.shots += 1;
      return true;
    }

    function recordImpact(input = {}) {
      const state = states.get(String(input.key));
      if (!state || !input.impact ||
          !Number.isFinite(input.impact.x) || !Number.isFinite(input.impact.y)) return false;
      state.lastImpact = {
        x: input.impact.x,
        y: input.impact.y,
        hit: input.hit === true
      };
      return true;
    }

    function inspect(shooterId, targetId) {
      const state = states.get(keyFor(shooterId, targetId));
      if (!state) return null;
      return Object.freeze({
        shots: state.shots,
        shooterPosition: Object.freeze({ ...state.shooterPosition }),
        targetPosition: Object.freeze({ ...state.targetPosition }),
        terrainFingerprint: state.terrainFingerprint,
        lastImpact: state.lastImpact ? Object.freeze({ ...state.lastImpact }) : null
      });
    }

    function clear() {
      states.clear();
    }

    return { getAimPoint, recordShot, recordImpact, inspect, clear };
  }

  return { create, PROFILES, terrainFingerprint };
});
