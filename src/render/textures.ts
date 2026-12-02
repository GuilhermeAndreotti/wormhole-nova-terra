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
