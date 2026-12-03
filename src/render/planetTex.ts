// Superfície dos planetas em projeção equiretangular, gerada por ruído na esfera (sem emenda).
// Sem Three.js: a aba Sistema (2D) e o céu da nave (3D) usam o mesmo desenho.

export interface PlanetSkin {
  kind: string;
  c1: string;
  c2: string;
  seed: number;
}

type RGB = [number, number, number];

const hex = (s: string): RGB => {
  const n = parseInt(s.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function noise3(seed: number): (x: number, y: number, z: number) => number {
  const at = (i: number, j: number, k: number) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 ^ seed) ^ seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const l = (a: number, b: number, t: number) => a + (b - a) * t;
    return l(
      l(l(at(i, j, k), at(i + 1, j, k), u), l(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
      l(l(at(i, j, k + 1), at(i + 1, j, k + 1), u), l(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v), w);
  };
}

const cache = new Map<string, HTMLCanvasElement>();

export function planetCanvas(s: PlanetSkin, W: number): HTMLCanvasElement {
  const key = `${s.kind}:${s.c1}:${s.c2}:${s.seed}:${W}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const H = W / 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const paint = painter(s);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * Math.PI * 2;
      const col = paint(cl * Math.cos(lon), sl, cl * Math.sin(lon), lat);
      const k = (y * W + x) * 4;
      img.data[k] = col[0];
      img.data[k + 1] = col[1];
      img.data[k + 2] = col[2];
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  cache.set(key, c);
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return c;
}

function painter(s: PlanetSkin): (x: number, y: number, z: number, lat: number) => RGB {
  const seed = (s.seed | 0) || 7;
  const n = noise3(seed);
  let rs = (seed ^ 0x9e3779b9) >>> 0 || 1;
  const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  const o = 20 + rnd() * 40;
  /** Ruído fractal com contraste esticado, em torno de 0,5. */
  const fbm = (x: number, y: number, z: number, f: number, oct = 4) => {
    let v = 0, a = 0.5, t = 0;
    for (let i = 0; i < oct; i++) {
      v += n(x * f + o, y * f + o, z * f + o) * a;
      t += a;
      a *= 0.5;
      f *= 2.03;
    }
    return (v / t - 0.5) * 1.7 + 0.5;
  };
  const ridge = (x: number, y: number, z: number, f: number) => 1 - Math.abs(fbm(x, y, z, f, 3) * 2 - 1);
  const a = hex(s.c1);
  const b = hex(s.c2);
  const WHITE: RGB = [244, 249, 255];
  const dir = (): RGB => {
    const u = rnd() * 2 - 1, t = rnd() * 6.283, r = Math.sqrt(1 - u * u);
    return [r * Math.cos(t), u, r * Math.sin(t)];
  };
  const spot = dir();
  spot[1] *= 0.45;
  const craters = Array.from({ length: 26 }, () => ({ p: dir(), r: 0.05 + rnd() * rnd() * 0.22 }));
  /** Relevo das crateras: borda clara, fundo escuro. */
  const crater = (x: number, y: number, z: number) => {
    let v = 0;
    for (const k of craters) {
      const d = Math.hypot(x - k.p[0], y - k.p[1], z - k.p[2]) / k.r;
      if (d < 1.25) v += d < 0.85 ? -0.3 + d * 0.12 : 0.28 * (1 - Math.abs(d - 1) / 0.25);
    }
    return v;
  };
  switch (s.kind) {
    case 'gasoso':
    case 'gelo_gigante': {
      const soft = s.kind === 'gelo_gigante';
      const bands = soft ? 5 : 8 + rnd() * 5;
      const ph = rnd() * 6;
      const light = mix(a, WHITE, 0.45);
      return (x, y, z, lat) => {
        const w = fbm(x, y * 3, z, 2.4) - 0.5;
        const fine = fbm(x, y * 7, z, 3.2, 3) - 0.5;
        const t = 0.5 + 0.5 * Math.sin(lat * bands + w * (soft ? 1 : 2.6) + ph);
        let col = mix(b, a, (soft ? 0.5 : 0.15) + t * (soft ? 0.4 : 0.75) + fine * 0.35);
        col = mix(col, light, smooth(0.75, 1, t) * 0.6);
        const d = Math.hypot(x - spot[0], (y - spot[1]) * 2, z - spot[2]);
        if (d < 0.42) {
          const swirl = 0.5 + 0.5 * Math.sin(d * 34 + w * 5);
          col = mix(col, mix(soft ? b : [186, 74, 48], light, swirl * 0.45), smooth(0.42, 0.28, d) * 0.85);
        }
        return col;
      };
    }
    case 'terrestre':
    case 'oceanico': {
      const ocean = s.kind === 'oceanico';
      const level = ocean ? 0.7 : 0.52;
      const deep = b;
      const shallow = ocean ? a : mix(b, [90, 190, 210], 0.6);
      const low: RGB = ocean ? [122, 168, 104] : a;
      return (x, y, z, lat) => {
        const h = fbm(x, y, z, 1.7, 5);
        let col: RGB;
        if (h < level) col = mix(deep, shallow, smooth(level - 0.3, level, h));
        else {
          const dry = fbm(z, x, y, 2.2, 3);
          col = mix([226, 208, 150], mix(low, [196, 160, 96], smooth(0.5, 0.8, dry)), smooth(level, level + 0.03, h));
          col = mix(col, [112, 92, 76], smooth(level + 0.14, level + 0.3, h));
        }
        const cap = Math.abs(lat) + (fbm(x, y, z, 5, 3) - 0.5) * 0.35;
        col = mix(col, WHITE, smooth(1.12, 1.2, cap));
        const q = fbm(x, y, z, 2, 2) * 1.3;
        return mix(col, WHITE, smooth(0.56, 0.82, fbm(x + q, y * 1.7, z - q, 2.6)) * 0.85);
      };
    }
    case 'lava':
      return (x, y, z) => {
        const r = ridge(x, y, z, 2.6);
        const rock = mix(mix(b, [20, 12, 14], 0.6), b, fbm(x, y, z, 5, 3));
        return mix(mix(rock, a, smooth(0.84, 0.95, r)), [255, 236, 150], smooth(0.95, 1, r));
      };
    case 'gelado':
      return (x, y, z) => {
        const col = mix(mix(a, b, 0.55), a, fbm(x, y, z, 2.2));
        const t = Math.max(0, Math.min(1, 1 + crater(x, y, z) * 0.4)) ;
        return mix(mix([60, 90, 120], col, t), mix(b, [150, 90, 70], 0.35), smooth(0.93, 0.99, ridge(x, y, z, 2)) * 0.8);
      };
    case 'toxico':
    case 'estufa':
      return (x, y, z, lat) => {
        const q = fbm(x, y * 2, z, 1.8, 3);
        const v = fbm(x + q * 1.6, y * 2.4 + q, z - q * 1.2, 2);
        return mix(mix(b, a, 0.25 + v * 0.85), WHITE, smooth(0.7, 1, v + 0.12 * Math.sin(lat * 9)) * 0.35);
      };
    case 'deserto':
      return (x, y, z, lat) => {
        const v = fbm(x, y, z, 1.9, 5);
        const dune = 0.5 + 0.5 * Math.sin((lat * 30) + fbm(x, y, z, 4, 2) * 9);
        let col = mix(b, a, smooth(0.2, 0.75, v) * 0.85 + dune * 0.12);
        col = mix(col, mix(b, [40, 18, 10], 0.5), smooth(0.93, 0.99, ridge(x, y, z, 1.5)) * 0.7);
        return mix(col, WHITE, smooth(1.28, 1.36, Math.abs(lat) + (v - 0.5) * 0.2) * 0.9);
      };
    default:
      return (x, y, z) => {
        const t = 0.25 + fbm(x, y, z, 2, 5) * 0.55 + crater(x, y, z);
        return mix(b, a, t);
      };
  }
}
