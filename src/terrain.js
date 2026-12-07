(() => {
  "use strict";

  const key = (x, y) => x + "," + y;
  const MATERIALS = Object.freeze([
    Object.freeze({ name: "dirt", friction: 0.95, blastResistance: 1 }),
    Object.freeze({ name: "rock", friction: 0.78, blastResistance: 1.8 })
  ]);

  class TerrainSystem {
    constructor(Planck, world, width, height, cellSize, originY, surfaceHeights, initialMask = null) {
      this.Planck = Planck;
      this.world = world;
      this.width = width;
      this.height = height;
      this.cellSize = cellSize;
      this.originY = originY;
      this.columns = Math.ceil(width / cellSize);
      this.rows = Math.ceil(height / cellSize);
      this.surfaceHeights = surfaceHeights.slice();
      this.mask = new Uint8Array(this.columns * this.rows);
      this.materialMask = new Uint8Array(this.columns * this.rows);
      this.body = null;
      this.loops = [];
      this.materialRects = [];
      this.soilTexture = this.createSoilTexture();
      this.createInitialTerrain(initialMask);
    }

    surfaceAt(x, referenceY = null) {
      if (Number.isFinite(referenceY)) {
        const column = Math.max(0, Math.min(this.columns - 1,
          Math.floor(x / this.cellSize)));
        const startRow = Math.max(0, Math.min(this.rows - 1,
          Math.floor((referenceY - this.originY) / this.cellSize)));
        // Recover on the nearest exposed floor, whether the reference point
        // is just above it or has drifted slightly below it during a collision.
        let nearestRow = -1;
        let nearestDistance = Infinity;
        for (let row = startRow; row >= 0; row--) {
          if (this.isSolid(column, row) && !this.isSolid(column, row + 1)) {
            nearestRow = row;
            nearestDistance = Math.abs(this.originY + (row + 1) * this.cellSize - referenceY);
            break;
          }
        }
        for (let row = startRow + 1; row < this.rows; row++) {
          if (this.isSolid(column, row) && !this.isSolid(column, row + 1)) {
            const distance = Math.abs(this.originY + (row + 1) * this.cellSize - referenceY);
            if (distance < nearestDistance) {
              nearestRow = row;
              nearestDistance = distance;
            }
            break;
          }
        }
        if (nearestRow >= 0) return this.originY + (nearestRow + 1) * this.cellSize;
      }
      const position = Math.max(0, Math.min(this.surfaceHeights.length - 1,
        x / this.width * (this.surfaceHeights.length - 1)));
      const left = Math.floor(position);
      const right = Math.min(this.surfaceHeights.length - 1, left + 1);
      const blend = position - left;
      return this.surfaceHeights[left] * (1 - blend) + this.surfaceHeights[right] * blend;
    }

    index(x, y) {
      return y * this.columns + x;
    }

    isSolid(x, y) {
      if (x < 0 || x >= this.columns || y < 0 || y >= this.rows) return false;
      return this.mask[this.index(x, y)] === 1;
    }

    createSoilTexture() {
      if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
      const tile = document.createElement("canvas");
      tile.width = 96;
      tile.height = 96;
      const texture = tile.getContext("2d");
      texture.fillStyle = "#76502f";
      texture.fillRect(0, 0, 96, 96);
      let state = 0x51f15e;
      const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
      };
      for (let i = 0; i < 210; i++) {
        const x = random() * 96;
        const y = random() * 96;
        const radius = 0.7 + random() * 2.3;
        texture.fillStyle = random() > 0.52 ? "rgba(38,24,15,0.24)" : "rgba(211,157,91,0.22)";
        texture.beginPath();
        texture.ellipse(x, y, radius * 1.5, radius, random() * Math.PI, 0, Math.PI * 2);
        texture.fill();
      }
      return tile;
    }

    createInitialTerrain(initialMask = null) {
      if (initialMask && initialMask.length === this.mask.length) {
        this.mask.set(initialMask);
        for (let y = 0; y < this.rows; y++) {
          const leftInset = 0.48 + 0.17 * Math.sin(y * 0.071) + 0.09 * Math.sin(y * 0.193);
          const rightInset = 0.48 + 0.18 * Math.sin(y * 0.063 + 1.3) + 0.08 * Math.sin(y * 0.171 + 0.8);
          for (let x = 0; x < this.columns; x++) {
            const index = this.index(x, y);
            const worldX = (x + 0.5) * this.cellSize;
            // Carve a subtly jagged profile into both island edges. The
            // exposed sides read as cliffs instead of perfectly straight cuts.
            if (worldX < leftInset || worldX > this.width - rightInset) {
              this.mask[index] = 0;
              continue;
            }
            if (!this.mask[index]) continue;
            const worldY = this.originY + (y + 0.5) * this.cellSize;
            const surfaceY = this.surfaceAt(worldX);
            const edgeDistance = Math.min(worldX - leftInset, this.width - rightInset - worldX);
            this.materialMask[index] = surfaceY - worldY > 0.85 || edgeDistance < 0.72 ? 1 : 0;
          }
        }
        return;
      }
      for (let y = 0; y < this.rows; y++) {
        const worldY = this.originY + (y + 0.5) * this.cellSize;
        for (let x = 0; x < this.columns; x++) {
          const worldX = (x + 0.5) * this.cellSize;
          const surfaceY = this.surfaceAt(worldX);
          if (worldY <= surfaceY) {
            const index = this.index(x, y);
            this.mask[index] = 1;
            // A shallow dirt cap sits above the denser rock foundation.
            this.materialMask[index] = surfaceY - worldY > 0.85 ? 1 : 0;
          }
        }
      }
    }

    carveCaveSystem(random, count = 7) {
      const clearEllipse = (centerX, centerY, radiusX, radiusY) => {
        const minX = Math.max(0, Math.floor((centerX - radiusX) / this.cellSize));
        const maxX = Math.min(this.columns - 1, Math.ceil((centerX + radiusX) / this.cellSize));
        const minY = Math.max(0, Math.floor((centerY - radiusY - this.originY) / this.cellSize));
        const maxY = Math.min(this.rows - 1, Math.ceil((centerY + radiusY - this.originY) / this.cellSize));
        for (let y = minY; y <= maxY; y++) {
          const worldY = this.originY + (y + 0.5) * this.cellSize;
          for (let x = minX; x <= maxX; x++) {
            const worldX = (x + 0.5) * this.cellSize;
            const dx = (worldX - centerX) / radiusX;
            const dy = (worldY - centerY) / radiusY;
            if (dx * dx + dy * dy <= 1) this.mask[this.index(x, y)] = 0;
          }
        }
      };

      for (let cave = 0; cave < count; cave++) {
        const centerX = 7 + random() * (this.width - 14);
        const surfaceY = this.surfaceAt(centerX);
        const depth = 2.0 + random() * 5.2;
        const chamberY = Math.max(this.originY + 5, surfaceY - depth);
        const chamberRadiusX = 3.0 + random() * 3.2;
        const chamberRadiusY = 1.6 + random() * 1.5;
        clearEllipse(centerX, chamberY, chamberRadiusX, chamberRadiusY);
        clearEllipse(centerX - chamberRadiusX * 0.42, chamberY + chamberRadiusY * 0.28,
          chamberRadiusX * 0.56, chamberRadiusY * 0.72);
        clearEllipse(centerX + chamberRadiusX * 0.38, chamberY - chamberRadiusY * 0.22,
          chamberRadiusX * 0.62, chamberRadiusY * 0.78);

        const direction = random() < 0.5 ? -1 : 1;
        const entranceX = centerX + direction * (chamberRadiusX + 3.5 + random() * 5);
        const startX = Math.max(1.5, Math.min(this.width - 1.5, entranceX));
        const startY = this.surfaceAt(startX) - 0.18;
        const steps = Math.max(12, Math.ceil(Math.abs(centerX - startX) / 0.12));
        const tunnelRadius = 0.92 + random() * 0.34;

        for (let step = 0; step <= steps; step++) {
          const t = step / steps;
          const x = startX + (centerX - startX) * t;
          const eased = t * t * (3 - 2 * t);
          const y = startY + (chamberY - startY) * eased;
          clearEllipse(x, y, tunnelRadius, tunnelRadius * (0.82 + 0.18 * Math.sin(t * Math.PI)));
        }
      }
    }

    materialAt(x, y) {
      if (!this.isSolid(x, y)) return null;
      return MATERIALS[this.materialMask[this.index(x, y)]]?.name || "dirt";
    }

    addEdge(outgoing, edges, sx, sy, ex, ey, direction) {
      const edge = { sx, sy, ex, ey, direction, used: false };
      edges.push(edge);
      const startKey = key(sx, sy);
      if (!outgoing.has(startKey)) outgoing.set(startKey, []);
      outgoing.get(startKey).push(edge);
    }

    nextEdge(candidates, direction) {
      const priority = [1, 0, 3, 2];
      let best = null;
      let bestRank = Infinity;
      for (const edge of candidates) {
        if (edge.used) continue;
        const turn = (edge.direction - direction + 4) % 4;
        const rank = priority.indexOf(turn);
        if (rank < bestRank) {
          best = edge;
          bestRank = rank;
        }
      }
      return best;
    }

    simplifyLoop(points) {
      if (points.length < 4) return points;
      const result = [];
      for (let i = 0; i < points.length; i++) {
        const previous = points[(i + points.length - 1) % points.length];
        const current = points[i];
        const next = points[(i + 1) % points.length];
        const incomingX = current[0] - previous[0];
        const incomingY = current[1] - previous[1];
        const outgoingX = next[0] - current[0];
        const outgoingY = next[1] - current[1];
        if (incomingX !== outgoingX || incomingY !== outgoingY) result.push(current);
      }
      return result;
    }

    buildContours() {
      const outgoing = new Map();
      const edges = [];

      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.columns; x++) {
          if (!this.isSolid(x, y)) continue;
          if (!this.isSolid(x, y - 1)) this.addEdge(outgoing, edges, x, y, x + 1, y, 0);
          if (!this.isSolid(x + 1, y)) this.addEdge(outgoing, edges, x + 1, y, x + 1, y + 1, 1);
          if (!this.isSolid(x, y + 1)) this.addEdge(outgoing, edges, x + 1, y + 1, x, y + 1, 2);
          if (!this.isSolid(x - 1, y)) this.addEdge(outgoing, edges, x, y + 1, x, y, 3);
        }
      }

      const loops = [];
      for (const first of edges) {
        if (first.used) continue;
        const points = [];
        let edge = first;
        let closed = false;
        let guard = 0;
        while (edge && !edge.used && guard++ <= edges.length + 1) {
          edge.used = true;
          points.push([edge.sx, edge.sy]);
          if (edge.ex === first.sx && edge.ey === first.sy) {
            closed = true;
            break;
          }
          edge = this.nextEdge(outgoing.get(key(edge.ex, edge.ey)) || [], edge.direction);
        }
        if (closed && points.length >= 3) {
          const simplified = this.simplifyLoop(points);
          if (simplified.length >= 3) loops.push(simplified);
        }
      }
      return loops;
    }

    isWorldExitEdge(a, b) {
      const onLeft = a[0] === 0 && b[0] === 0;
      const onRight = a[0] === this.columns && b[0] === this.columns;
      const onBottom = a[1] === 0 && b[1] === 0;
      return onLeft || onRight || onBottom;
    }

    toWorld(point) {
      const P = this.Planck;
      return P.Vec2(point[0] * this.cellSize, this.originY + point[1] * this.cellSize);
    }

    refreshSurfaceProfile() {
      const samples = this.surfaceHeights.length;
      const refreshed = new Array(samples);
      for (let sample = 0; sample < samples; sample++) {
        const center = sample / (samples - 1) * (this.columns - 1);
        const start = Math.max(0, Math.floor(center - 2));
        const end = Math.min(this.columns - 1, Math.ceil(center + 2));
        let total = 0, count = 0;
        for (let x = start; x <= end; x++) {
          let top = -1;
          for (let y = this.rows - 1; y >= 0; y--) {
            if (this.isSolid(x, y)) { top = y; break; }
          }
          total += top >= 0 ? this.originY + (top + 1) * this.cellSize : this.originY;
          count++;
        }
        refreshed[sample] = total / Math.max(1, count);
      }
      const smoothed = refreshed.slice();
      for (let pass = 0; pass < 2; pass++) {
        const previous = smoothed.slice();
        for (let i = 1; i < samples - 1; i++) {
          smoothed[i] = previous[i - 1] * 0.16 + previous[i] * 0.68 + previous[i + 1] * 0.16;
        }
      }
      this.surfaceHeights = smoothed;
    }

    rebuildPhysics() {
      this.refreshSurfaceProfile();
      if (this.body) this.world.destroyBody(this.body);
      this.body = this.world.createBody({ type: "static", userData: { kind: "terrain" } });
      this.loops = this.buildContours();

      // Build solid, two-sided rectangles from the voxel mask. One-sided
      // contour chains can let fast articulated bodies slip through concave
      // crater walls or graze a chain's back face after a lateral impact.
      // Merge identical horizontal runs vertically to keep fixture counts low.
      let active = new Map();
      const completed = [];
      for (let y = 0; y < this.rows; y++) {
        const runs = [];
        let runStart = -1;
        let runMaterial = -1;
        for (let x = 0; x <= this.columns; x++) {
          const solid = x < this.columns && this.isSolid(x, y);
          const material = solid ? this.materialMask[this.index(x, y)] : -1;
          if (solid && (runStart < 0 || material !== runMaterial)) {
            if (runStart >= 0) runs.push([runStart, x, runMaterial]);
            runStart = x;
            runMaterial = material;
          }
          if (!solid && runStart >= 0) {
            runs.push([runStart, x, runMaterial]);
            runStart = -1;
            runMaterial = -1;
          }
        }

        const next = new Map();
        for (const [x0, x1, material] of runs) {
          const runKey = x0 + ":" + x1 + ":" + material;
          const existing = active.get(runKey);
          if (existing) {
            existing.y1 = y + 1;
            next.set(runKey, existing);
          } else {
            next.set(runKey, { x0, x1, y0: y, y1: y + 1, material });
          }
        }
        for (const [runKey, rectangle] of active) {
          if (!next.has(runKey)) completed.push(rectangle);
        }
        active = next;
      }
      completed.push(...active.values());
      this.materialRects = completed;

      for (const rectangle of completed) {
        const width = (rectangle.x1 - rectangle.x0) * this.cellSize;
        const height = (rectangle.y1 - rectangle.y0) * this.cellSize;
        const center = this.Planck.Vec2(
          (rectangle.x0 + rectangle.x1) * 0.5 * this.cellSize,
          this.originY + (rectangle.y0 + rectangle.y1) * 0.5 * this.cellSize
        );
        this.body.createFixture({
          shape: new this.Planck.Box(width * 0.5, height * 0.5, center),
          friction: MATERIALS[rectangle.material]?.friction ?? MATERIALS[0].friction,
          restitution: 0
        });
      }
    }

    carveLine(x1, y1, x2, y2, radius, ignoreMaterialResistance = false) {
      const minX = Math.max(0, Math.floor((Math.min(x1, x2) - radius) / this.cellSize));
      const maxX = Math.min(this.columns - 1, Math.ceil((Math.max(x1, x2) + radius) / this.cellSize));
      const minY = Math.max(0, Math.floor((Math.min(y1, y2) - radius - this.originY) / this.cellSize));
      const maxY = Math.min(this.rows - 1, Math.ceil((Math.max(y1, y2) + radius - this.originY) / this.cellSize));
      const dx = x2 - x1, dy = y2 - y1;
      const lengthSquared = dx * dx + dy * dy;
      let removed = 0;

      for (let y = minY; y <= maxY; y++) {
        const worldY = this.originY + (y + 0.5) * this.cellSize;
        for (let x = minX; x <= maxX; x++) {
          const index = this.index(x, y);
          if (!this.mask[index]) continue;
          const worldX = (x + 0.5) * this.cellSize;
          const t = lengthSquared > 0
            ? Math.max(0, Math.min(1, ((worldX - x1) * dx + (worldY - y1) * dy) / lengthSquared))
            : 0;
          const nearestX = x1 + dx * t;
          const nearestY = y1 + dy * t;
          const offsetX = worldX - nearestX;
          const offsetY = worldY - nearestY;
          const material = MATERIALS[this.materialMask[index]] || MATERIALS[0];
          const effectiveRadius = ignoreMaterialResistance ? radius : radius / material.blastResistance;
          if (offsetX * offsetX + offsetY * offsetY <= effectiveRadius * effectiveRadius) {
            this.mask[index] = 0;
            removed++;
          }
        }
      }
      return removed;
    }

    carveCircle(centerX, centerY, radius, ignoreMaterialResistance = false) {
      const minX = Math.max(0, Math.floor((centerX - radius) / this.cellSize));
      const maxX = Math.min(this.columns - 1, Math.ceil((centerX + radius) / this.cellSize));
      const minY = Math.max(0, Math.floor((centerY - radius - this.originY) / this.cellSize));
      const maxY = Math.min(this.rows - 1, Math.ceil((centerY + radius - this.originY) / this.cellSize));
      const radiusSquared = radius * radius;
      let removed = 0;

      for (let y = minY; y <= maxY; y++) {
        const worldY = this.originY + (y + 0.5) * this.cellSize;
        for (let x = minX; x <= maxX; x++) {
          const index = this.index(x, y);
          if (!this.mask[index]) continue;
          const worldX = (x + 0.5) * this.cellSize;
          const dx = worldX - centerX;
          const dy = worldY - centerY;
          const material = MATERIALS[this.materialMask[index]] || MATERIALS[0];
          const effectiveRadius = ignoreMaterialResistance ? radius : radius / material.blastResistance;
          if (dx * dx + dy * dy <= effectiveRadius * effectiveRadius) {
            this.mask[index] = 0;
            removed++;
          }
        }
      }
      return removed;
    }

    draw(context, worldToScreen) {
      if (!this.loops.length) return;
      context.beginPath();
      for (const loop of this.loops) {
        const first = worldToScreen(loop[0][0] * this.cellSize,
          this.originY + loop[0][1] * this.cellSize);
        context.moveTo(first.x, first.y);
        for (let i = 1; i < loop.length; i++) {
          const point = worldToScreen(loop[i][0] * this.cellSize,
            this.originY + loop[i][1] * this.cellSize);
          context.lineTo(point.x, point.y);
        }
        context.closePath();
      }
      const soilPattern = this.soilTexture && context.createPattern(this.soilTexture, "repeat");
      context.fillStyle = soilPattern || "#76502f";
      context.fill("evenodd");
      context.strokeStyle = "#382719";
      context.lineWidth = 2.2;
      context.stroke();

      // Expose the denser rock foundation while keeping the dirt cap visible.
      context.fillStyle = "#69747a";
      for (const rectangle of this.materialRects) {
        if (rectangle.material !== 1) continue;
        const topLeft = worldToScreen(
          rectangle.x0 * this.cellSize,
          this.originY + rectangle.y1 * this.cellSize
        );
        const bottomRight = worldToScreen(
          rectangle.x1 * this.cellSize,
          this.originY + rectangle.y0 * this.cellSize
        );
        context.fillRect(
          topLeft.x, topLeft.y,
          bottomRight.x - topLeft.x, bottomRight.y - topLeft.y
        );
      }

      // Grass follows the current voxel surface, so craters erase the lip.
      context.lineJoin = "round";
      context.lineCap = "round";
      for (let x = 0; x < this.columns; x++) {
        let top = -1;
        const surfaceY = this.surfaceAt((x + 0.5) * this.cellSize);
        const startRow = Math.min(this.rows - 1,
          Math.floor((surfaceY - this.originY) / this.cellSize));
        for (let y = startRow; y >= 0; y--) {
          if (this.isSolid(x, y)) { top = y; break; }
        }
        if (top < 0) continue;
        const left = worldToScreen(x * this.cellSize, this.originY + (top + 1) * this.cellSize);
        const right = worldToScreen((x + 1) * this.cellSize, this.originY + (top + 1) * this.cellSize);
        context.strokeStyle = "#253b26"; context.lineWidth = 5.5;
        context.beginPath(); context.moveTo(left.x, left.y); context.lineTo(right.x, right.y); context.stroke();
        context.strokeStyle = "#77a84f"; context.lineWidth = 2.7;
        context.beginPath(); context.moveTo(left.x, left.y - 0.8); context.lineTo(right.x, right.y - 0.8); context.stroke();
      }
    }
  }

  window.TerrainSystem = TerrainSystem;
})();
