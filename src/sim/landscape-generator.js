(() => {
  "use strict";

  const PROFILES = [
    [4.0, 4.2, 6.8, 8.2, 5.4, 3.2, 4.4, 6.4, 4.1],
    [4.8, 7.0, 8.4, 5.0, 2.8, 3.4, 6.8, 7.8, 4.6],
    [3.8, 3.2, 4.6, 7.6, 9.0, 7.2, 4.4, 3.4, 4.2],
    [5.0, 5.2, 5.6, 6.0, 5.8, 5.4, 5.0, 4.8, 4.6],
    [4.4, 7.8, 5.0, 3.0, 4.0, 8.2, 5.4, 3.4, 4.6],
    [4.0, 3.0, 3.4, 6.4, 8.8, 6.2, 3.6, 3.2, 4.2]
  ];

  function generate(random, sampleCount = 421, minHeight = 1.8, maxHeight = 10.8) {
    if (typeof random !== "function") throw new TypeError("A seeded random function is required");
    if (!Number.isInteger(sampleCount) || sampleCount < 9) throw new RangeError("sampleCount must be at least 9");
    const profile = PROFILES[Math.floor(random() * PROFILES.length)].slice();
    const points = profile.map((height, index) => ({
      x: index / (profile.length - 1),
      y: height + (random() - 0.5) * 0.7
    }));

    // Worms 2-style outline refinement: repeatedly split every line segment,
    // displace its midpoint, and reduce displacement at each finer pass.
    let amplitude = 2.15;
    while (points.length - 1 < sampleCount - 1) {
      const refined = [points[0]];
      for (let index = 0; index < points.length - 1; index++) {
        const left = points[index];
        const right = points[index + 1];
        refined.push({
          x: (left.x + right.x) / 2,
          y: (left.y + right.y) / 2 + (random() - 0.5) * amplitude
        });
        refined.push(right);
      }
      points.splice(0, points.length, ...refined);
      amplitude *= 0.56;
      if (points.length >= 1025) break;
    }

    const result = new Array(sampleCount);
    let segment = 0;
    for (let index = 0; index < sampleCount; index++) {
      const x = index / (sampleCount - 1);
      while (segment < points.length - 2 && points[segment + 1].x < x) segment++;
      const a = points[segment], b = points[segment + 1];
      const t = (x - a.x) / Math.max(1e-9, b.x - a.x);
      result[index] = Math.max(minHeight, Math.min(maxHeight, a.y + (b.y - a.y) * t));
    }

    // A light three-point pass removes isolated sharp corners without erasing
    // the large-scale hill/valley profile created by the subdivision.
    const smoothed = result.slice();
    for (let index = 1; index < result.length - 1; index++) {
      smoothed[index] = result[index - 1] * 0.18 + result[index] * 0.64 + result[index + 1] * 0.18;
    }
    return smoothed;
  }

  const api = { generate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.LandscapeGenerator = api;
})();