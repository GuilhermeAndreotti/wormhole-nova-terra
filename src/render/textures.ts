import * as THREE from 'three';

/**
 * Texturas procedurais (canvas) no estilo low-poly: formas limpas, bordas
 * chanfradas e um pouco de sujeira/ruído suave. Nada de fotorrealismo.
 * Todas ficam em cache e são geradas uma única vez.
 */

const cache = new Map<string, THREE.Texture>();

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

/** Ruído de valor periódico (tileável) em [0,1]. */
function tileNoise(size: number, cells: number, seed: number): Float32Array {
  const r = rng(seed);
  const grid = Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(size * size);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const gy = (y / size) * cells;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = s(gx - x0);
      const ty = s(gy - y0);
      const at = (i: number, j: number) => grid[((j % cells) * cells) + (i % cells)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      out[y * size + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/** Soma de oitavas de ruído tileável. */
function fbm(size: number, seed: number, octaves = [4, 8, 16, 32]): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 0.5;
  let total = 0;
  octaves.forEach((cells, i) => {
    const n = tileNoise(size, cells, seed + i * 101);
    for (let k = 0; k < out.length; k++) out[k] += n[k] * amp;
    total += amp;
    amp *= 0.5;
  });
  for (let k = 0; k < out.length; k++) out[k] /= total;
  return out;
}

/** Multiplica o canvas por um ruído (sujeira sutil). */
function grime(g: CanvasRenderingContext2D, size: number, seed: number, strength: number): void {
  const img = g.getImageData(0, 0, size, size);
  const n = fbm(size, seed);
  for (let k = 0; k < n.length; k++) {
    const f = 1 - strength + n[k] * strength * 1.4;
    img.data[k * 4] *= f;
    img.data[k * 4 + 1] *= f;
    img.data[k * 4 + 2] *= f;
  }
  g.putImageData(img, 0, 0);
}

/** Retângulo chanfrado: luz no topo/esquerda, sombra embaixo/direita. */
function bevel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, hi: string, lo: string, lw = 2): void {
  g.lineWidth = lw;
  g.strokeStyle = hi;
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y);
  g.lineTo(x + w, y);
  g.stroke();
  g.strokeStyle = lo;
  g.beginPath();
  g.moveTo(x + w, y);
  g.lineTo(x + w, y + h);
  g.lineTo(x, y + h);
  g.stroke();
}

function rivet(g: CanvasRenderingContext2D, x: number, y: number, r: number, base: string): void {
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.beginPath();
  g.arc(x + 0.8, y + 0.8, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = base;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.beginPath();
  g.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, Math.PI * 2);
  g.fill();
}

function toTex(c: HTMLCanvasElement, color = true, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function cached<T extends THREE.Texture>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** Converte o canvas de cor numa máscara de rugosidade (claro = áspero). */
function roughFrom(c: HTMLCanvasElement, base: number, spread: number, seed: number): HTMLCanvasElement {
  const size = c.width;
  const [rc, rg] = canvas(size);
  const src = c.getContext('2d')!.getImageData(0, 0, size, size).data;
  const out = rg.createImageData(size, size);
  const n = fbm(size, seed, [8, 16, 32]);
  for (let k = 0; k < size * size; k++) {
    const lum = (src[k * 4] + src[k * 4 + 1] + src[k * 4 + 2]) / 765;
    const v = Math.max(0, Math.min(1, base + (n[k] - 0.5) * spread - lum * 0.25)) * 255;
    out.data[k * 4] = out.data[k * 4 + 1] = out.data[k * 4 + 2] = v;
    out.data[k * 4 + 3] = 255;
  }
  rg.putImageData(out, 0, 0);
  return rc;
}

// ===================== Interior =====================

/** Piso da nave: 4 placas com chanfro, faixa de piso antiderrapante e rebites. */
export function floorTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const map = cached('floor', () => {
    const S = 256;
    const [c, g] = canvas(S);
    g.fillStyle = '#161c2e';
    g.fillRect(0, 0, S, S);
    const half = S / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const x = i * half + 4;
        const y = j * half + 4;
        const w = half - 8;
        g.fillStyle = (i + j) % 2 ? '#1c2338' : '#1f2740';
        g.fillRect(x, y, w, w);
        // padrão antiderrapante em losangos
        g.fillStyle = 'rgba(120,140,200,.07)';
        for (let yy = y + 8; yy < y + w - 6; yy += 10) {
          for (let xx = x + 8 + ((yy / 10) % 2) * 5; xx < x + w - 6; xx += 10) {
            g.save();
            g.translate(xx, yy);
            g.rotate(Math.PI / 4);
            g.fillRect(-2.2, -0.9, 4.4, 1.8);
            g.restore();
          }
        }
        bevel(g, x, y, w, w, 'rgba(140,160,230,.28)', 'rgba(0,0,0,.55)', 2);
        for (const [rx, ry] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + w - 7], [x + w - 7, y + w - 7]]) rivet(g, rx, ry, 2.2, '#4a5680');
      }
    }
    // juntas entre placas
    g.fillStyle = '#0a0d18';
    g.fillRect(0, half - 2, S, 4);
    g.fillRect(half - 2, 0, 4, S);
    g.fillRect(0, 0, S, 2);
    g.fillRect(0, 0, 2, S);
    grime(g, S, 11, 0.35);
    return toTex(c);
  });
  const rough = cached('floorR', () => toTex(roughFrom((map as THREE.CanvasTexture).image as HTMLCanvasElement, 0.78, 0.35, 12), false));
  return { map, rough };
}

/** Parede: painel alto com emenda, grade de ventilação e uma luzinha. */
export function wallTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const map = cached('wall', () => {
    const S = 256;
    const [c, g] = canvas(S);
    const grd = g.createLinearGradient(0, 0, 0, S);
    grd.addColorStop(0, '#2a3350');
    grd.addColorStop(1, '#1d2438');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    // painel superior e inferior
    const top = { x: 10, y: 10, w: S - 20, h: S * 0.56 };
    const bot = { x: 10, y: S * 0.56 + 18, w: S - 20, h: S - (S * 0.56 + 28) };
    g.fillStyle = '#28304a';
    g.fillRect(top.x, top.y, top.w, top.h);
    g.fillStyle = '#20273d';
    g.fillRect(bot.x, bot.y, bot.w, bot.h);
    bevel(g, top.x, top.y, top.w, top.h, 'rgba(160,180,255,.25)', 'rgba(0,0,0,.6)', 3);
    bevel(g, bot.x, bot.y, bot.w, bot.h, 'rgba(160,180,255,.2)', 'rgba(0,0,0,.6)', 3);
    // faixa de luz entre os painéis
    g.fillStyle = 'rgba(90,240,255,.55)';
    g.fillRect(16, S * 0.56 + 6, S - 32, 3);
    g.fillStyle = 'rgba(90,240,255,.15)';
    g.fillRect(16, S * 0.56 + 3, S - 32, 9);
    // ventilação
    for (let i = 0; i < 6; i++) {
      const y = bot.y + 12 + i * 9;
      g.fillStyle = '#0c0f1c';
      g.fillRect(S / 2 - 46, y, 92, 4);
      g.fillStyle = 'rgba(160,180,255,.18)';
      g.fillRect(S / 2 - 46, y + 4, 92, 1);
    }
    // detalhes do painel superior: linhas finas e etiqueta
    g.strokeStyle = 'rgba(120,140,210,.18)';
    g.lineWidth = 1;
    g.strokeRect(top.x + 18, top.y + 18, top.w - 36, top.h - 36);
    g.fillStyle = 'rgba(255,193,77,.55)';
    g.fillRect(top.x + 22, top.y + top.h - 30, 26, 6);
    for (const [rx, ry] of [[18, 18], [S - 18, 18], [18, S - 18], [S - 18, S - 18]]) rivet(g, rx, ry, 2.4, '#55628e');
    grime(g, S, 21, 0.3);
    return toTex(c);
  });
  const rough = cached('wallR', () => toTex(roughFrom((map as THREE.CanvasTexture).image as HTMLCanvasElement, 0.68, 0.3, 22), false));
  return { map, rough };
}

/** Faixa de perigo amarela e preta (piso perto da eclusa e do reator). */
export function hazardTexture(): THREE.Texture {
  return cached('hazard', () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = '#e8b52a';
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#16141a';
    for (let i = -S; i < S * 2; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 16, 0);
      g.lineTo(i + 16 - S, S);
      g.lineTo(i - S, S);
      g.closePath();
      g.fill();
    }
    grime(g, S, 31, 0.45);
    return toTex(c);
  });
}

// ===================== Casco externo =====================

export function hullTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const map = cached('hull', () => {
    const S = 256;
    const r = rng(41);
    const [c, g] = canvas(S);
    g.fillStyle = '#6f7789';
    g.fillRect(0, 0, S, S);
    // placas de tamanhos variados
    const plates: [number, number, number, number][] = [
      [0, 0, 160, 96], [160, 0, 96, 96], [0, 96, 96, 160], [96, 96, 160, 80], [96, 176, 80, 80], [176, 176, 80, 80],
    ];
    for (const [x, y, w, h] of plates) {
      const k = 0.92 + r() * 0.14;
      g.fillStyle = `rgb(${Math.round(118 * k)},${Math.round(126 * k)},${Math.round(146 * k)})`;
      g.fillRect(x + 2, y + 2, w - 4, h - 4);
      bevel(g, x + 2, y + 2, w - 4, h - 4, 'rgba(255,255,255,.35)', 'rgba(20,24,40,.5)', 2);
      for (let t = 10; t < w - 6; t += 16) {
        rivet(g, x + t, y + 8, 1.6, '#9aa3b8');
        rivet(g, x + t, y + h - 8, 1.6, '#9aa3b8');
      }
    }
    // marcação e manchas de queima de micrometeoros
    g.fillStyle = 'rgba(255,190,60,.7)';
    g.fillRect(110, 112, 40, 6);
    g.fillStyle = 'rgba(40,46,66,.75)';
    g.font = 'bold 13px monospace';
    g.fillText('AUR-01', 112, 142);
    g.fillStyle = 'rgba(30,26,30,.18)';
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      g.arc(r() * S, r() * S, 2 + r() * 7, 0, Math.PI * 2);
      g.fill();
    }
    grime(g, S, 43, 0.12);
    return toTex(c);
  });
  const rough = cached('hullR', () => toTex(roughFrom((map as THREE.CanvasTexture).image as HTMLCanvasElement, 0.82, 0.1, 44), false));
  return { map, rough };
}

// ===================== Superfície planetária =====================

/**
 * Detalhe do solo em tons quase brancos: multiplicado pela cor de cada tile
 * (instanceColor), dá variação sem mudar a paleta do planeta.
 */
export function groundTexture(): THREE.Texture {
  return cached('ground', () => {
    const S = 256;
    const r = rng(51);
    const [c, g] = canvas(S);
    const img = g.createImageData(S, S);
    const n = fbm(S, 52, [4, 8, 16, 32, 64]);
    for (let k = 0; k < S * S; k++) {
      // facetas: quantiza o ruído em degraus (visual low-poly)
      const v = Math.round(n[k] * 7) / 7;
      const f = 0.72 + v * 0.34;
      img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = Math.min(255, f * 255);
      img.data[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // pedrinhas facetadas
    for (let i = 0; i < 60; i++) {
      const x = r() * S;
      const y = r() * S;
      const s = 1.5 + r() * 3.5;
      g.fillStyle = `rgba(0,0,0,${0.12 + r() * 0.12})`;
      poly(g, x + 1, y + 1, s, 5, r() * 6);
      g.fillStyle = `rgba(255,255,255,${0.1 + r() * 0.15})`;
      poly(g, x, y, s, 5, r() * 6);
    }
    // rachaduras finas
    g.strokeStyle = 'rgba(0,0,0,.16)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      let x = r() * S;
      let y = r() * S;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (r() - 0.5) * 40;
        y += (r() - 0.5) * 40;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return toTex(c);
  });
}

/** Mesmo detalhe, em escala maior, para o chão que segue até o horizonte. */
export function horizonTexture(): THREE.Texture {
  return cached('horizon', () => {
    const base = groundTexture() as THREE.CanvasTexture;
    const t = toTex(base.image as HTMLCanvasElement, true, 48);
    return t;
  });
}

function poly(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, rot: number): void {
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const rr = r * (0.75 + ((i * 37) % 10) / 40);
    if (i) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

// ===================== Céu =====================

/** Nebulosa e faixa da galáxia num mapa equiretangular de baixa resolução. */
export function nebulaTexture(): THREE.Texture {
  return cached('nebula', () => {
    const W = 1024;
    const H = 512;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = '#02030a';
    g.fillRect(0, 0, W, H);
    const r = rng(61);
    // faixa da Via Láctea (inclinada), feita de manchas suaves
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 260; i++) {
      const x = r() * W;
      const band = Math.sin((x / W) * Math.PI * 2) * 70 + H * 0.5;
      const y = band + (r() - 0.5) * (r() * 110);
      const rad = 18 + r() * 70;
      const hue = r() < 0.6 ? [150, 160, 220] : r() < 0.5 ? [200, 140, 220] : [230, 180, 140];
      const a = 0.018 + r() * 0.03;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, `rgba(${hue[0]},${hue[1]},${hue[2]},${a})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      for (const dx of [-W, 0, W]) {
        g.save();
        g.translate(dx, 0);
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        g.restore();
      }
    }
    // nuvens de nebulosa coloridas
    const clouds: [number, number, number, string][] = [
      [W * 0.18, H * 0.32, 160, '120,70,200'], [W * 0.62, H * 0.7, 190, '40,120,190'], [W * 0.82, H * 0.28, 120, '200,80,120'],
    ];
    for (const [x, y, rad, col] of clouds) {
      for (let i = 0; i < 18; i++) {
        const px = x + (r() - 0.5) * rad * 1.4;
        const py = y + (r() - 0.5) * rad * 0.8;
        const rr = rad * (0.3 + r() * 0.5);
        const grd = g.createRadialGradient(px, py, 0, px, py, rr);
        grd.addColorStop(0, `rgba(${col},${0.025 + r() * 0.03})`);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.fillRect(px - rr, py - rr, rr * 2, rr * 2);
      }
    }
    g.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

// ===================== Solos por bioma, líquidos e estações =====================

export type GroundKind = 'grama' | 'musgo' | 'gelo' | 'basalto' | 'areia' | 'rocha' | 'regolito';

/** Detalhe do solo de cada bioma (quase branco: a cor vem do planeta). Cobre vários metros. */
export function soilTexture(kind: GroundKind): THREE.Texture {
  return cached(`solo:${kind}`, () => {
    const S = 512;
    const r = rng(700 + kind.length * 31 + kind.charCodeAt(0));
    const [c, g] = canvas(S);
    const n = fbm(S, 90 + kind.charCodeAt(0), [4, 8, 16, 32, 64]);
    const n2 = fbm(S, 190 + kind.charCodeAt(1), [3, 6, 12]);
    const img = g.createImageData(S, S);
    for (let k = 0; k < S * S; k++) {
      const y = Math.floor(k / S);
      let f = 0.66 + n[k] * 0.46;
      if (kind === 'areia') f = 0.78 + n[k] * 0.16 + 0.09 * Math.sin(((y + n2[k] * 120) / S) * Math.PI * 2 * 22);
      else if (kind === 'gelo') f = 0.84 + n2[k] * 0.2;
      else if (kind === 'basalto') f = 0.5 + Math.round(n[k] * 8) / 8 * 0.55;
      else if (kind === 'grama' || kind === 'musgo') f = 0.6 + n2[k] * 0.35 + n[k] * 0.2;
      else if (kind === 'rocha') f = 0.62 + Math.round((n[k] * 0.6 + n2[k] * 0.4) * 9) / 9 * 0.5;
      img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = Math.min(255, f * 255);
      img.data[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // desenha repetido nas bordas, para a textura não ter emenda
    const wrap = (x: number, y: number, m: number, fn: (x: number, y: number) => void) => {
      const xs = x < m ? [0, S] : x > S - m ? [0, -S] : [0];
      const ys = y < m ? [0, S] : y > S - m ? [0, -S] : [0];
      for (const dx of xs) for (const dy of ys) fn(x + dx, y + dy);
    };
    const crack = (count: number, len: number, style: string, lw: number) => {
      g.strokeStyle = style;
      g.lineWidth = lw;
      for (let i = 0; i < count; i++) {
        const pts: [number, number][] = [[0, 0]];
        let a = r() * 6.28;
        for (let k = 0; k < 7; k++) {
          a += (r() - 0.5) * 1.3;
          pts.push([pts[k][0] + Math.cos(a) * len, pts[k][1] + Math.sin(a) * len]);
        }
        wrap(r() * S, r() * S, len * 7, (x, y) => {
          g.beginPath();
          pts.forEach(([px, py], k) => (k ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py)));
          g.stroke();
        });
      }
    };
    const stones = (count: number, max: number) => {
      for (let i = 0; i < count; i++) {
        const s = 1.5 + r() * max;
        const rot = r() * 6;
        const l = 0.12 + r() * 0.22;
        wrap(r() * S, r() * S, 14, (x, y) => {
          g.fillStyle = 'rgba(0,0,0,.28)';
          poly(g, x + s * 0.3, y + s * 0.35, s, 6, rot);
          g.fillStyle = `rgba(255,255,255,${l})`;
          poly(g, x, y, s, 6, rot);
        });
      }
    };
    switch (kind) {
      case 'grama':
        g.lineWidth = 1.5;
        for (let i = 0; i < 4200; i++) {
          const h = 4 + r() * 7;
          const t = (r() - 0.5) * 5;
          g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,.17)' : 'rgba(255,255,235,.22)';
          wrap(r() * S, r() * S, 12, (x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + t, y - h); g.stroke(); });
        }
        stones(25, 3);
        break;
      case 'musgo':
        for (let i = 0; i < 420; i++) {
          const s = 3 + r() * 11;
          const l = r() < 0.5;
          wrap(r() * S, r() * S, 16, (x, y) => { g.fillStyle = l ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.13)'; g.beginPath(); g.arc(x, y, s, 0, 6.3); g.fill(); });
        }
        break;
      case 'gelo':
        crack(16, 26, 'rgba(40,90,140,.34)', 2.4);
        crack(20, 14, 'rgba(255,255,255,.75)', 1.2);
        break;
      case 'basalto':
        crack(34, 22, 'rgba(0,0,0,.5)', 3);
        stones(50, 4);
        break;
      case 'areia':
        stones(45, 3);
        break;
      case 'rocha':
        crack(18, 24, 'rgba(0,0,0,.32)', 2);
        stones(120, 6);
        break;
      case 'regolito':
        for (let i = 0; i < 60; i++) {
          const s = 4 + r() * r() * 26;
          wrap(r() * S, r() * S, 32, (x, y) => {
            const gr = g.createRadialGradient(x + s * 0.2, y + s * 0.2, 0, x, y, s);
            gr.addColorStop(0, 'rgba(0,0,0,.26)');
            gr.addColorStop(0.72, 'rgba(0,0,0,.12)');
            gr.addColorStop(0.86, 'rgba(255,255,255,.3)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.beginPath();
            g.arc(x, y, s, 0, 6.3);
            g.fill();
          });
        }
        stones(70, 3);
        break;
    }
    return toTex(c);
  });
}

/** Água/ácido: rede de reflexos claros. Lava: crosta escura com veios (também serve de brilho). */
export function liquidTexture(lava: boolean): THREE.Texture {
  return cached(`liquido:${lava}`, () => {
    const S = 256;
    const [c, g] = canvas(S);
    const a = fbm(S, lava ? 301 : 311, [4, 8, 16]);
    const b = fbm(S, lava ? 302 : 312, [5, 10, 20]);
    const img = g.createImageData(S, S);
    for (let k = 0; k < S * S; k++) {
      const vein = Math.pow(Math.max(0, 1 - Math.abs(a[k] - b[k]) * (lava ? 5 : 7)), lava ? 1.4 : 3);
      const f = lava ? 0.16 + vein * 0.84 : 0.66 + a[k] * 0.14 + vein * 0.3;
      img.data[k * 4] = Math.min(255, f * 255);
      img.data[k * 4 + 1] = Math.min(255, (lava ? f * f : f) * 255);
      img.data[k * 4 + 2] = Math.min(255, (lava ? f * f * 0.7 : f) * 255);
      img.data[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return toTex(c);
  });
}

/** Piso e parede próprios de cada tipo de estação. */
export function stationTextures(kind: 'abandonada' | 'posto' | 'farol'): { floor: THREE.Texture; wall: THREE.Texture } {
  const floor = cached(`est-piso:${kind}`, () => {
    const S = 256;
    const r = rng(kind.length * 77);
    const [c, g] = canvas(S);
    if (kind === 'posto') {
      // tábuas gastas com frisos de latão
      for (let i = 0; i < 4; i++) {
        const k = 0.86 + r() * 0.28;
        g.fillStyle = `rgb(${112 * k},${74 * k},${46 * k})`;
        g.fillRect(0, i * 64, S, 64);
        g.strokeStyle = 'rgba(40,20,8,.35)';
        g.lineWidth = 1;
        for (let j = 0; j < 7; j++) {
          const y = i * 64 + 6 + j * 8 + r() * 3;
          g.beginPath();
          g.moveTo(0, y);
          g.bezierCurveTo(80, y + (r() - 0.5) * 9, 170, y + (r() - 0.5) * 9, S, y);
          g.stroke();
        }
        g.fillStyle = '#20120a';
        g.fillRect(0, i * 64, S, 3);
        const x = (i % 2) * 128 + 40;
        g.fillRect(x, i * 64, 3, 64);
        rivet(g, x - 8, i * 64 + 32, 3, '#d8a850');
        rivet(g, x + 11, i * 64 + 32, 3, '#d8a850');
      }
    } else if (kind === 'farol') {
      g.fillStyle = '#3a3158';
      g.fillRect(0, 0, S, S);
      const tri: [number, number][][] = [[[0, 0], [128, 0], [64, 128]], [[128, 0], [256, 0], [192, 128]], [[64, 128], [192, 128], [128, 0]], [[64, 128], [192, 128], [128, 256]], [[0, 256], [128, 256], [64, 128]], [[128, 256], [256, 256], [192, 128]]];
      for (const t of tri) {
        const k = 0.75 + r() * 0.5;
        g.fillStyle = `rgb(${72 * k},${60 * k},${118 * k})`;
        g.beginPath();
        t.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(190,160,255,.5)';
        g.lineWidth = 2;
        g.stroke();
      }
    } else {
      g.fillStyle = '#39404c';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) bevel(g, i * 128 + 3, j * 128 + 3, 122, 122, 'rgba(200,215,235,.25)', 'rgba(0,0,0,.6)', 3);
      for (let i = 0; i < 16; i++) {
        const x = r() * S, y = r() * S, s = 10 + r() * 34;
        const gr = g.createRadialGradient(x, y, 0, x, y, s);
        gr.addColorStop(0, 'rgba(126,66,30,.6)');
        gr.addColorStop(1, 'rgba(126,66,30,0)');
        g.fillStyle = gr;
        g.fillRect(x - s, y - s, s * 2, s * 2);
      }
    }
    grime(g, S, 400 + kind.length, kind === 'abandonada' ? 0.55 : 0.28);
    return toTex(c);
  });
  const wall = cached(`est-parede:${kind}`, () => {
    const S = 256;
    const r = rng(kind.length * 91);
    const [c, g] = canvas(S);
    if (kind === 'posto') {
      g.fillStyle = '#8a4f34';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 ? '#94573a' : '#7f4630';
        g.fillRect(i * 64 + 2, 0, 60, S);
      }
      // faixa de azulejos coloridos e rodapé de latão
      const cols = ['#e8b04a', '#2f9a94', '#d8573f', '#f0e2c0'];
      for (let i = 0; i < 8; i++) {
        g.fillStyle = cols[i % 4];
        g.beginPath();
        g.moveTo(i * 32 + 16, 66);
        g.lineTo(i * 32 + 31, 84);
        g.lineTo(i * 32 + 16, 102);
        g.lineTo(i * 32 + 1, 84);
        g.closePath();
        g.fill();
      }
      g.fillStyle = '#d8a850';
      g.fillRect(0, 58, S, 5);
      g.fillRect(0, 105, S, 5);
      g.fillRect(0, S - 26, S, 26);
      g.fillStyle = 'rgba(60,30,10,.5)';
      g.fillRect(0, S - 26, S, 3);
    } else if (kind === 'farol') {
      const gr = g.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, '#8d78d8');
      gr.addColorStop(1, '#352a66');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 22; i++) {
        const x = r() * S, w = 16 + r() * 34, y = r() * S * 0.6;
        g.fillStyle = r() < 0.5 ? 'rgba(220,200,255,.16)' : 'rgba(20,8,60,.22)';
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + w, y + 40);
        g.lineTo(x + w * 0.6, S);
        g.lineTo(x - w * 0.3, S);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = 'rgba(200,240,255,.8)';
      g.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const x = 32 + i * 64;
        g.beginPath();
        g.arc(x, 118, 11, r() * 6, r() * 6 + 4);
        g.moveTo(x - 10, 148);
        g.lineTo(x + 10, 148 + (i % 2) * 14);
        g.stroke();
      }
    } else {
      g.fillStyle = '#48505c';
      g.fillRect(0, 0, S, S);
      bevel(g, 8, 8, S - 16, 140, 'rgba(210,220,240,.25)', 'rgba(0,0,0,.6)', 3);
      bevel(g, 8, 160, S - 16, 88, 'rgba(210,220,240,.2)', 'rgba(0,0,0,.6)', 3);
      g.fillStyle = 'rgba(232,181,42,.55)';
      g.fillRect(8, 150, S - 16, 7);
      g.fillStyle = '#0a0c10';
      g.fillRect(150, 34, 66, 44);
      g.strokeStyle = '#a05a30';
      g.lineWidth = 4;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(156 + i * 15, 36);
        g.quadraticCurveTo(150 + i * 18, 64, 160 + i * 13, 84 + r() * 22);
        g.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const x = r() * S, y = r() * 170;
        const gr = g.createLinearGradient(0, y, 0, y + 80);
        gr.addColorStop(0, 'rgba(130,66,28,.6)');
        gr.addColorStop(1, 'rgba(130,66,28,0)');
        g.fillStyle = gr;
        g.fillRect(x, y, 3 + r() * 9, 80);
      }
    }
    grime(g, S, 440 + kind.length, kind === 'abandonada' ? 0.5 : 0.2);
    return toTex(c);
  });
  return { floor, wall };
}

/** Tecido metálico do manto do mercador: losangos e fios brilhantes. */
export function robeTexture(): THREE.Texture {
  return cached('manto', () => {
    const S = 256;
    const [c, g] = canvas(S);
    g.fillStyle = '#4b3a72';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.16)';
      g.fillRect(i * 16, 0, 9, S);
    }
    g.strokeStyle = '#e0b860';
    g.lineWidth = 3;
    for (const y of [26, 38, S - 40, S - 14]) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#5af0d8' : '#e0b860';
      poly(g, i * 32 + 16, S - 27, 8, 4, 0);
    }
    return toTex(c);
  });
}

/** Letreiro luminoso do posto. */
export function signTexture(text: string, color: string): THREE.Texture {
  return cached(`letreiro:${text}`, () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#160d12';
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.shadowColor = color;
    g.shadowBlur = 16;
    g.strokeRect(14, 14, 484, 100);
    g.fillStyle = '#fff4dc';
    g.font = 'bold 66px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 68, 450);
    return toTex(c);
  });
}

/** Anéis planetários: faixas concêntricas com falhas. */
export function ringTexture(): THREE.Texture {
  return cached('aneis', () => {
    const S = 512;
    const r = rng(881);
    const [c, g] = canvas(S);
    for (let i = 0; i < 46; i++) {
      const rad = S * (0.32 + (i / 46) * 0.175);
      const gap = i === 27 || i === 28;
      const v = 190 + r() * 65;
      g.strokeStyle = `rgba(${v},${v * 0.94},${v * 0.84},${gap ? 0.03 : 0.25 + r() * 0.7})`;
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(S / 2, S / 2, rad, 0, Math.PI * 2);
      g.stroke();
    }
    return toTex(c);
  });
}
