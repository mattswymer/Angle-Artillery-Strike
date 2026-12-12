(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AiTrajectory = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_GRAVITY = 10;
  const DEFAULT_STEP = 1 / 50;
  const DEFAULT_PROJECTILE_RADIUS = 0.105;

  function finite(value, label) {
    if (!Number.isFinite(value)) throw new TypeError(label + " must be finite");
    return value;
  }

  function cellAt(terrain, x, y) {
    if (x < 0 || x >= terrain.width || y < terrain.originY ||
        y >= terrain.originY + terrain.height) return false;
    const column = Math.floor(x / terrain.cellSize);
    const row = Math.floor((y - terrain.originY) / terrain.cellSize);
    if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) return false;
    return terrain.mask[row * terrain.columns + column] === 1;
  }

  function overlapsTerrain(terrain, x, y, radius) {
    if (cellAt(terrain, x, y)) return true;
    if (radius <= 0) return false;
    const diagonal = radius * Math.SQRT1_2;
    const offsets = [
      [radius, 0], [-radius, 0], [0, radius], [0, -radius],
      [diagonal, diagonal], [diagonal, -diagonal],
      [-diagonal, diagonal], [-diagonal, -diagonal]
    ];
    return offsets.some(([dx, dy]) => cellAt(terrain, x + dx, y + dy));
  }

  function segmentHitsTerrain(terrain, from, to, radius) {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const sampleSpacing = Math.max(0.0125, terrain.cellSize * 0.45);
    const samples = Math.max(1, Math.ceil(length / sampleSpacing));
    for (let index = 1; index <= samples; index++) {
      const t = index / samples;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      if (overlapsTerrain(terrain, x, y, radius)) return { x, y, fraction: t };
    }
    return null;
  }


  // Keep launch clearance byte-for-byte equivalent to the live firing
  // rule: inspect every terrain-mask cell in the same ceil(radius/cellSize)
  // neighborhood used by main.js, rather than sampling only eight points.
  function launchOverlapsTerrain(terrain, x, y, radius) {
    const column = Math.floor(x / terrain.cellSize);
    const row = Math.floor((y - terrain.originY) / terrain.cellSize);
    const radiusCells = Math.ceil(radius / terrain.cellSize);
    for (let oy = -radiusCells; oy <= radiusCells; oy++) {
      for (let ox = -radiusCells; ox <= radiusCells; ox++) {
        if (ox * ox + oy * oy > radiusCells * radiusCells) continue;
        const cx = column + ox, cy = row + oy;
        if (cx < 0 || cx >= terrain.columns || cy < 0 || cy >= terrain.rows) continue;
        if (terrain.mask[cy * terrain.columns + cx] === 1) return true;
      }
    }
    return false;
  }

  function findClearLaunchOrigin(muzzle, angle, terrain, radius = 0.13, maxDistance = 1.88) {
    if (!muzzle || !Number.isFinite(muzzle.x) || !Number.isFinite(muzzle.y)) {
      throw new TypeError("muzzle must contain finite x and y coordinates");
    }
    if (!terrain || !terrain.mask || !Number.isFinite(terrain.cellSize) ||
        !Number.isFinite(terrain.originY) || !Number.isFinite(terrain.columns) ||
        !Number.isFinite(terrain.rows)) {
      throw new TypeError("launch clearance requires the live terrain mask");
    }
    finite(angle, "angle");
    finite(radius, "radius");
    finite(maxDistance, "maxDistance");
    if (radius < 0 || maxDistance < 0) throw new RangeError("launch clearance values must be non-negative");
    const radians = angle * Math.PI / 180;
    const dx = Math.cos(radians);
    const dy = Math.sin(radians);
    for (let distance = 0.08; distance < maxDistance; distance += 0.1) {
      const point = {
        x: muzzle.x + dx * distance,
        y: muzzle.y + dy * distance
      };
      if (!launchOverlapsTerrain(terrain, point.x, point.y, radius)) {
        return Object.freeze({ ...point, distance });
      }
    }
    return null;
  }

  function simulate({
    origin,
    angle,
    power,
    terrain,
    gravity = DEFAULT_GRAVITY,
    worldWidth,
    timeStep = DEFAULT_STEP,
    maxTime = 6,
    projectileRadius = DEFAULT_PROJECTILE_RADIUS,
    speedMultiplier = 1,
    gravityScale = 1
  } = {}) {
    if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
      throw new TypeError("origin must contain finite x and y coordinates");
    }
    if (!terrain || !Array.isArray(terrain.mask) || !Number.isFinite(terrain.cellSize)) {
      throw new TypeError("an immutable terrain snapshot is required");
    }
    finite(angle, "angle");
    finite(power, "power");
    finite(gravity, "gravity");
    finite(timeStep, "timeStep");
    finite(maxTime, "maxTime");
    finite(projectileRadius, "projectileRadius");
    finite(speedMultiplier, "speedMultiplier");
    finite(gravityScale, "gravityScale");

    const width = Number.isFinite(worldWidth) ? worldWidth : terrain.width;
    if (!(width > 0) || !(power >= 10 && power <= 100) || !(gravity > 0) ||
        !(timeStep > 0) || !(maxTime > 0) || !(projectileRadius >= 0) ||
        !(speedMultiplier > 0) || !(gravityScale >= 0)) {
      throw new RangeError("invalid trajectory parameters");
    }

    const radians = angle * Math.PI / 180;
    const speed = Math.sqrt(width * gravity) * (power / 100) * speedMultiplier;
    let x = origin.x;
    let y = origin.y;
    let vx = Math.cos(radians) * speed;
    let vy = Math.sin(radians) * speed;
    let elapsed = 0;
    const points = [{ x, y, time: 0 }];
    let impact = null;

    while (elapsed < maxTime - 1e-9) {
      const dt = Math.min(timeStep, maxTime - elapsed);
      const nextVy = vy - gravity * gravityScale * dt;
      const next = { x: x + vx * dt, y: y + nextVy * dt };
      const collision = segmentHitsTerrain(
        terrain, { x, y }, next, projectileRadius
      );
      elapsed += dt;

      if (collision) {
        impact = {
          type: "terrain",
          x: collision.x,
          y: collision.y,
          time: elapsed,
          fraction: collision.fraction
        };
        points.push({ x: collision.x, y: collision.y, time: elapsed });
        break;
      }
      if (next.x < 0 || next.x > width || next.y < terrain.originY - 1) {
        impact = { type: "boundary", x: next.x, y: next.y, time: elapsed };
        points.push({ x: next.x, y: next.y, time: elapsed });
        break;
      }

      x = next.x;
      y = next.y;
      vy = nextVy;
      points.push({ x, y, time: elapsed });
    }

    if (!impact) impact = { type: "timeout", x, y, time: elapsed };
    return Object.freeze({
      points: Object.freeze(points.map(point => Object.freeze(point))),
      impact: Object.freeze(impact),
      speed,
      duration: elapsed
    });
  }

  function closestApproach(points, target) {
    if (!Array.isArray(points) || points.length === 0) {
      throw new TypeError("trajectory points are required");
    }
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y)) {
      throw new TypeError("target must contain finite x and y coordinates");
    }

    let best = { distance: Infinity, x: null, y: null, time: null, segmentIndex: -1 };
    if (points.length === 1) {
      const point = points[0];
      return Object.freeze({
        distance: Math.hypot(point.x - target.x, point.y - target.y),
        x: point.x, y: point.y, time: point.time, segmentIndex: 0
      });
    }

    for (let index = 1; index < points.length; index++) {
      const from = points[index - 1];
      const to = points[index];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const lengthSquared = dx * dx + dy * dy;
      const fraction = lengthSquared > 1e-12
        ? Math.max(0, Math.min(1,
          ((target.x - from.x) * dx + (target.y - from.y) * dy) / lengthSquared))
        : 0;
      const x = from.x + dx * fraction;
      const y = from.y + dy * fraction;
      const d = Math.hypot(x - target.x, y - target.y);
      if (d < best.distance) {
        best = {
          distance: d, x, y,
          time: from.time + (to.time - from.time) * fraction,
          segmentIndex: index - 1
        };
      }
    }
    return Object.freeze(best);
  }

  function hitProbability(closestDistance, uncertaintyRadius, hitRadius = 0.48) {
    if (![closestDistance, uncertaintyRadius, hitRadius].every(Number.isFinite) ||
        closestDistance < 0 || uncertaintyRadius < 0 || hitRadius <= 0) {
      throw new RangeError("hit probability requires valid non-negative distances and a positive hit radius");
    }
    const coverage = Math.min(1, (hitRadius / Math.max(hitRadius, uncertaintyRadius)) ** 2);
    const alignment = Math.max(0, 1 - closestDistance / (uncertaintyRadius + hitRadius));
    return coverage * alignment;
  }

  return {
    simulate, closestApproach, hitProbability, findClearLaunchOrigin,
    DEFAULT_GRAVITY, DEFAULT_STEP, DEFAULT_PROJECTILE_RADIUS
  };
});
