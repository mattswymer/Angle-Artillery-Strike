(() => {
  "use strict";

  function hash(ix, iy, seed) {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295 * 2 - 1;
  }
  const smooth = t => t * t * (3 - 2 * t);
  function valueNoise2D(x, y, seed) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const tx = smooth(x - x0), ty = smooth(y - y0);
    const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed);
    const c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
    const top = a + (b - a) * tx, bottom = c + (d - c) * tx;
    return top + (bottom - top) * ty;
  }
  function fractal2D(x, y, seed, octaves = 4) {
    let total = 0, amplitude = 0.5, frequency = 1, norm = 0;
    for (let octave = 0; octave < octaves; octave++) {
      total += valueNoise2D(x * frequency, y * frequency, seed + octave * 1013) * amplitude;
      norm += amplitude; amplitude *= 0.5; frequency *= 2.07;
    }
    return total / norm;
  }
  function fractal1D(x, seed, octaves = 4) {
    let total = 0, amplitude = 0.5, frequency = 1, norm = 0;
    for (let octave = 0; octave < octaves; octave++) {
      const x0 = Math.floor(x * frequency), t = smooth(x * frequency - x0);
      const a = hash(x0, 0, seed + octave * 1013);
      const b = hash(x0 + 1, 0, seed + octave * 1013);
      total += (a + (b - a) * t) * amplitude;
      norm += amplitude; amplitude *= 0.5; frequency *= 2.07;
    }
    return total / norm;
  }

  function generate(random, sampleCount = 421, minHeight = 1.8, maxHeight = 12.8) {
    if (typeof random !== "function") throw new TypeError("A seeded random function is required");
    if (!Number.isInteger(sampleCount) || sampleCount < 9) throw new RangeError("sampleCount must be at least 9");
    const seed = Math.floor(random() * 0x7fffffff) || 1;
    // Worms 2-style outline construction: choose a broad starting silhouette,
    // repeatedly split every segment, and displace each new midpoint by a
    // smaller random amount. The exact arhn.eu source is not published.
    const profiles = [
      [4.2, 7.6, 5.0, 9.0, 4.4, 3.0, 7.8, 4.8],
      [5.0, 8.8, 3.4, 4.6, 8.4, 5.2, 3.2, 6.8],
      [3.4, 4.2, 9.2, 7.0, 3.0, 5.4, 8.8, 4.0],
      [4.0, 8.0, 8.6, 4.2, 3.4, 8.8, 7.2, 4.6],
      [5.2, 3.0, 6.4, 9.4, 6.8, 3.2, 4.0, 8.0],
      [3.2, 6.8, 4.2, 8.2, 9.0, 4.8, 3.0, 5.6]
    ];
    let outline = profiles[Math.floor(random() * profiles.length)].slice();
    let displacement = 2.2 + random() * 1.6;
    while (outline.length < 512) {
      const refined = [];
      for (let i = 0; i < outline.length - 1; i++) {
        const left = outline[i], right = outline[i + 1];
        refined.push(left);
        refined.push((left + right) * 0.5 + (random() * 2 - 1) * displacement);
      }
      refined.push(outline[outline.length - 1]);
      outline = refined;
      displacement *= 0.52;
    }
    const result = new Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const position = i / (sampleCount - 1) * (outline.length - 1);
      const left = Math.floor(position), right = Math.min(outline.length - 1, left + 1);
      const blend = position - left;
      const value = outline[left] * (1 - blend) + outline[right] * blend;
      result[i] = Math.max(minHeight, Math.min(maxHeight, value));
    }
    // A light smoothing pass rounds raster-scale noise without flattening
    // the intentionally broad hills, ridges, and deep valleys.
    const smoothed = result.slice();
    for (let pass = 0; pass < 2; pass++) {
      const previous = smoothed.slice();
      for (let i = 1; i < sampleCount - 1; i++) {
        smoothed[i] = previous[i - 1] * 0.16 + previous[i] * 0.68 + previous[i + 1] * 0.16;
      }
    }
    Object.defineProperty(smoothed, "noiseSeed", { value: seed, enumerable: false });
    return smoothed;
  }

  function generateMask({ columns, rows, cellSize, originY, surfaceHeights, width, seed, style = "open" }) {
    const mask = new Uint8Array(columns * rows);
    const heightAt = x => {
      const p = Math.max(0, Math.min(surfaceHeights.length - 1, x / width * (surfaceHeights.length - 1)));
      const left = Math.floor(p), right = Math.min(surfaceHeights.length - 1, left + 1);
      return surfaceHeights[left] * (1 - (p - left)) + surfaceHeights[right] * (p - left);
    };
    for (let x = 0; x < columns; x++) {
      const wx = (x + 0.5) * cellSize;
      const surface = heightAt(wx);
      for (let y = 0; y < rows; y++) {
        const wy = originY + (y + 0.5) * cellSize;
        const ny = (wy - originY) / (rows * cellSize);
        const depth = surface - wy;
        const large = fractal2D(wx * 0.115, wy * 0.115, seed + 4242, 3);
        const detail = fractal2D(wx * 0.34, wy * 0.34, seed + 8484, 2);
        let solid;
        if (style === "cavern") {
          const ceiling = ny > 0.78 + large * 0.045;
          const floor = wy < surface + large * 0.8;
          const cavernField = fractal2D(wx * 0.19, wy * 0.19, seed + 16180, 4);
          const chamber = cavernField > 0.12 && ny > 0.2 && ny < 0.78;
          solid = ceiling || floor;
          if (chamber) solid = false;
          // Leave a few noise-defined pillars joining ceiling and floor.
          const pillarField = fractal2D(wx * 0.31 + 90, wy * 0.12, seed + 27182, 3);
          if (ny > 0.25 && ny < 0.75 && pillarField > 0.52) solid = true;
        } else {
          // Preserve a continuous, walkable core just below the nominal
          // surface; the thresholded noise adds shelves and peaks above it.
          solid = wy <= surface - 0.25;
          // Noise-thresholded overhangs create ledges and isolated pillars above
          // the baseline; these are connected to the main landmass where possible.
          if (!solid && wy < surface + 3.2 && large + detail * 0.55 > 0.12) solid = true;
          // Hollow out broad underground pockets, but leave the bottom foundation.
          const pocket = fractal2D(wx * 0.16, wy * 0.16, seed + 31415, 3);
          if (depth > 1.0 && depth < 5.8 && pocket > 0.16 && detail < 0.38) solid = false;
        }
        if (solid) mask[y * columns + x] = 1;
      }
    }
    return mask;
  }

  const api = { generate, generateMask, valueNoise2D, fractal2D };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.LandscapeGenerator = api;
})();