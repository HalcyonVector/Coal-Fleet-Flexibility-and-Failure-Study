// Drawing kit for lumps of coal, embers and glow. Colours come from page.css through getPalette().
export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgb(${c.map((v) => Math.round(Math.min(Math.max(v, 0), 255))).join(' ')})`;

/** A lump as facets: an uneven outline, a smaller raised face, and the slopes between them. */
export function facets(r, rand) {
  const n = 7 + Math.floor(rand() * 3);
  const turn = rand() * 6.28;
  const outer = [];
  const inner = [];
  const ox = (rand() - 0.5) * r * 0.3;
  const oy = (rand() - 0.5) * r * 0.3;
  for (let i = 0; i < n; i++) {
    const a = turn + ((i + (rand() - 0.5) * 0.5) / n) * 6.283;
    const k = r * (0.93 + rand() * 0.2);
    outer.push([Math.cos(a) * k, Math.sin(a) * k]);
    const j = r * (0.38 + rand() * 0.28);
    inner.push([ox + Math.cos(a) * j, oy + Math.sin(a) * j]);
  }
  const f = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = Math.atan2(outer[i][1] + outer[j][1], outer[i][0] + outer[j][0]);
    f.push({ p: [outer[i], outer[j], inner[j]], a: a + 0.12, s: rand() });
    f.push({ p: [outer[i], inner[j], inner[i]], a: a - 0.12, s: rand() });
  }
  f.push({ p: inner, a: null, s: rand() });
  return { f, inner };
}

/** Two pictures of one lump: cold, and burning at `hot`. */
export function lumpSprites(r, shape, dpr, cold, hot, white, deep) {
  const size = Math.ceil(r * 2.5 * dpr);
  const make = (paint) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    g.translate(size / 2, size / 2);
    g.scale(dpr, dpr);
    for (const q of shape.f) {
      g.beginPath();
      q.p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = g.strokeStyle = paint(q);
      g.lineWidth = 0.6;
      g.fill();
      g.stroke();
    }
    return [c, g];
  };
  // Light falls from the upper left; coal is glossy, so a few facets catch it.
  const lit = (q) => (q.a === null ? 0.42 : 0.5 + 0.5 * Math.cos(q.a + 2.2));
  const [a] = make((q) =>
    css(
      mix(
        cold.map((v) => v * 0.55),
        mix(cold, white, q.s > 0.8 ? 0.34 : 0.13),
        lit(q) ** 1.5,
      ),
    ),
  );
  if (!hot) return { cold: a, hot: null, size };
  // A burning lump is brightest at its edges, where air reaches it, under a crust that has begun to cool.
  const crust = mix(cold, deep, 0.75);
  const [b] = make((q) =>
    css(
      q.a === null
        ? mix(crust, hot, 0.03 + q.s * 0.2)
        : q.s > 0.5
          ? mix(deep, hot, 0.55 + q.s * 0.45)
          : mix(crust, hot, 0.25 + q.s * 0.7),
    ),
  );
  return { cold: a, hot: b, size };
}

export function glowSprite(rgb) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const s = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  s.addColorStop(0, `rgb(${rgb.join(' ')} / 0.55)`);
  s.addColorStop(0.45, `rgb(${rgb.join(' ')} / 0.16)`);
  s.addColorStop(1, `rgb(${rgb.join(' ')} / 0)`);
  g.fillStyle = s;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Sparks that rise, sway and cool from yellow to red. */
export class Embers {
  constructor(table, max = 60) {
    this.list = [];
    this.table = table;
    this.max = max;
  }
  add(x, y, heat, lift = 1) {
    if (this.list.length < this.max)
      this.list.push({
        x,
        y,
        heat,
        age: 0,
        life: 1.6 + Math.random() * 2.4,
        v: (26 + Math.random() * 46) * lift,
        p: Math.random() * 6.3,
        r: 0.7 + Math.random() * 1.5,
      });
  }
  draw(g, dt) {
    this.list = this.list.filter((e) => e.age < e.life);
    for (const e of this.list) {
      e.age += dt;
      e.y -= e.v * dt;
      e.x += Math.sin(e.age * 2.6 + e.p) * 14 * dt;
      const k = e.age / e.life;
      const c = this.table[Math.round(Math.max(e.heat * (1 - k * 0.6), 34))];
      g.globalAlpha = Math.min(1, (1 - k) * 2.2) * (0.75 + 0.25 * Math.sin(e.age * 17 + e.p));
      g.fillStyle = `rgb(${c.join(' ')})`;
      g.save();
      g.translate(e.x, e.y);
      g.rotate(e.p + e.age * 3);
      g.fillRect(-e.r, -e.r * 0.7, e.r * 2, e.r * 1.4);
      g.restore();
    }
    g.globalAlpha = 1;
  }
}

/** Circles falling into a bin, pushed apart until nothing overlaps. */
export class Pile {
  constructor(items, w, h) {
    Object.assign(this, { b: items, w, h, t: 0, cell: 2 * Math.max(...items.map((i) => i.r)) + 1 });
    this.cols = Math.ceil(w / this.cell) + 1;
  }
  step(dt) {
    this.t += dt;
    const { b, w, h, cell, cols } = this;
    let motion = 0;
    for (const p of b) {
      if (p.wait > this.t) continue;
      const vx = (p.x - p.px) * 0.985;
      const vy = (p.y - p.py) * 0.985;
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy + 1500 * dt * dt;
    }
    for (let k = 0; k < 5; k++) {
      const grid = new Map();
      for (let i = 0; i < b.length; i++) {
        const p = b[i];
        if (p.wait > this.t) continue;
        if (p.x < p.r) p.x = p.r;
        else if (p.x > w - p.r) p.x = w - p.r;
        if (p.y > h - p.r) {
          p.y = h - p.r;
          p.px += (p.x - p.px) * 0.4;
        }
        const cx = Math.floor(p.x / cell);
        const cy = Math.floor(p.y / cell);
        for (let y = cy - 1; y <= cy + 1; y++) {
          for (let x = cx - 1; x <= cx + 1; x++) {
            const l = grid.get(y * cols + x);
            if (!l) continue;
            for (const q of l) {
              const dx = p.x - q.x;
              const dy = p.y - q.y;
              const d2 = dx * dx + dy * dy;
              const m = p.r + q.r;
              if (d2 >= m * m || d2 === 0) continue;
              const d = Math.sqrt(d2);
              const o = (m - d) / d;
              const s = (q.r * q.r) / (p.r * p.r + q.r * q.r);
              p.x += dx * o * s;
              p.y += dy * o * s;
              q.x -= dx * o * (1 - s);
              q.y -= dy * o * (1 - s);
              // Rough lumps grip, so a heap holds its slope.
              const gx = (p.x - p.px - q.x + q.px) * 0.12;
              p.px += gx;
              q.px -= gx;
            }
          }
        }
        const key = cy * cols + cx;
        if (grid.has(key)) grid.get(key).push(p);
        else grid.set(key, [p]);
      }
    }
    for (const p of b) {
      if (p.wait > this.t) {
        motion = 1;
        continue;
      }
      const dx = p.x - p.px;
      p.rot += dx / p.r;
      motion = Math.max(motion, Math.abs(dx), Math.abs(p.y - p.py));
    }
    return motion;
  }
}
