// Painterly Toon materials: warm, poppy palette, banded light, hand-painted variation.
// Performance notes: the "brush" variation is ONE texture fetch from a small tiling noise
// texture (no per-pixel procedural noise), and materials are cached so the whole flat uses
// a few dozen pipelines.
import * as THREE from 'three/webgpu';
import {
  Fn, positionWorld, positionLocal, vec3, vec2, float, floor, fract, step, mix, hash, length, abs, max, min, uniform,
  color, texture, time, sin, smoothstep, uv,
} from 'three/tsl';

export const PALETTE = {
  coral: 0xff6c5c,
  coralLight: 0xff9274,
  sunshine: 0xffce54,
  tangerine: 0xff9642,
  butter: 0xffe0a0,
  blush: 0xffa88c,
  mint: 0x7ed8be,
  sky: 0x5aaaf0,
  pink: 0xff9cb0,
  ink: 0x45221c,
  cream: 0xfff6e8,
  white: 0xfff8ee,
  wood: 0xbe6c3e,
  woodLight: 0xd9824a,
  sisal: 0xecc47e,
  kraft: 0xeca460,
  leaf: 0x5cc85a,
  terracotta: 0xe86a3d,
  teal: 0x40b6a8,
  metal: 0x50342f,
  berry: 0xff507a,
  lavender: 0xb7a4f0,
  denim: 0x4f78c8,
  steel: 0xc9d2e6,
  porcelain: 0xf4fbff,
};

// --- shared textures -----------------------------------------------------------------

// 4-texel ramp: back faces get nothing, a soft mid band, then full light.
function makeRamp(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([0, 0, 165, 255]), 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
export const RAMP = makeRamp();

/** Tileable value noise (3 octaves), 128², one channel. Replaces per-pixel Perlin noise. */
function makeNoise(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const octave = (cells: number) => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (x: number, y: number) => {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => g[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const o1 = octave(8), o2 = octave(16), o3 = octave(32);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = o1(x, y) * 0.55 + o2(x, y) * 0.3 + o3(x, y) * 0.15;
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = Math.round(v * 255); data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
export const NOISE = makeNoise();
export const noise2 = (p: any) => texture(NOISE, p).r;

/** Global strength of the brush variation (0 on the "low" quality preset). */
export const brushAmount = uniform(1.0);

// Hand-painted feel: soft brush blotches in world space, one texture fetch.
const brush = Fn(([base]: any) => {
  const p = positionWorld;
  const n = noise2(p.xz.mul(0.62).add(p.y.mul(vec2(0.41, 0.67))));
  return base.mul(float(1.0).add(n.sub(0.5).mul(0.24).mul(brushAmount)));
}) as unknown as (base: any) => any;

const cache = new Map<string, THREE.MeshToonNodeMaterial>();

/** Plain toon material in a palette colour. Materials are shared to keep pipelines few. */
export function toon(hex: number, opts: { painted?: boolean; side?: THREE.Side } = {}): THREE.MeshToonNodeMaterial {
  const key = `${hex}|${opts.painted !== false}|${opts.side ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.side = opts.side ?? THREE.FrontSide;
  const c = color(hex);
  m.colorNode = opts.painted === false ? c : brush(c);
  cache.set(key, m);
  return m;
}

/** Emissive-ish toon (lamp shade, LEDs, glowing screens that still take light). */
export function glowToon(hex: number): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.colorNode = color(hex);
  m.emissive = new THREE.Color(0, 0, 0);
  return m;
}

/** Honey-tangerine wooden planks with dark seams. */
export function floorMaterial(): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.colorNode = Fn(() => {
    const p = positionWorld;
    const px = p.x.div(0.17);
    const id = floor(px);
    const off = hash(id).mul(3.0);
    const pz = p.z.add(off).div(1.3);
    const h = hash(id.add(floor(pz).mul(31.0)));
    const base = mix(color(0xe8985a), color(0xf4b468), h);
    const fx = fract(px);
    const fz = fract(pz);
    const seam = step(0.04, fx).mul(step(fx, 0.96)).mul(step(0.006, fz));
    return brush(mix(color(0xbe6e3c), base, seam));
  })();
  return m;
}

/** Checker tiles with grout (kitchen: cream/mint, bathroom: white/sky, balcony: terracotta). */
export function tileMaterial(a = 0xfff3dc, b = 0xbfeedd, grout = 0xe9cfae, size = 0.3): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.colorNode = Fn(() => {
    const p = positionWorld.xz.div(size);
    const id = floor(p);
    const f = fract(p);
    const checker = fract(id.x.add(id.y).mul(0.5)).mul(2.0);
    const base = mix(color(a), color(b), checker);
    const g = step(0.04, f.x).mul(step(0.04, f.y));
    return brush(mix(color(grout), base, g));
  })();
  return m;
}

/** Walls: butter top, white trim line, blush-pink wainscot below (or a custom pair). */
export function wallMaterial(top: number = PALETTE.butter, bottom: number = PALETTE.blush): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.colorNode = Fn(() => {
    const y = positionWorld.y;
    const lower = step(y, 0.86);
    const trim = step(0.86, y).mul(step(y, 0.91));
    const c = mix(color(top), color(bottom), lower);
    return brush(mix(c, color(0xfff8ea), trim));
  })();
  return m;
}

/** Polka-dot rug with a border. Centre/size in world xz. */
export function rugMaterial(cx: number, cz: number, hx: number, hz: number, inner = PALETTE.sunshine, dots = 0xfff0c8, edge = PALETTE.coral): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  m.colorNode = Fn(() => {
    const q = positionWorld.xz.sub(vec2(cx, cz));
    const d = max(abs(q.x).sub(hx), abs(q.y).sub(hz));
    const border = step(-0.14, d);
    const g = fract(positionWorld.xz.div(0.2)).sub(0.5);
    const gi = floor(positionWorld.xz.div(0.2));
    const alt = step(0.5, fract(gi.x.add(gi.y).mul(0.5)).mul(2.0)).oneMinus();
    const dot = step(length(g), 0.17).mul(alt);
    const c = mix(color(inner), color(dots), dot);
    return brush(mix(c, color(edge), border));
  })();
  return m;
}

/** Unlit colour (outside world, LEDs, screens). */
export function unlit(hex: number, opts: { side?: THREE.Side } = {}): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = color(hex);
  m.side = opts.side ?? THREE.FrontSide;
  return m;
}

/** Cat-safe balcony net: alpha-tested grid, no transparency sorting. */
export function netMaterial(): THREE.MeshBasicNodeMaterial {
  // Drawn transparent and without depth so the outline pass never inks every strand
  // (that turned the net into a dark brick pattern against the sky).
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.colorNode = color(0xc9a898);
  m.side = THREE.DoubleSide;
  m.opacityNode = Fn(() => {
    const p = positionWorld;
    const g = abs(fract(p.x.add(p.z).mul(10.0)).sub(0.5));
    const h = abs(fract(p.y.mul(10.0)).sub(0.5));
    const line = max(smoothstep(0.46, 0.49, g), smoothstep(0.46, 0.49, h));
    return line.mul(0.55);
  })();
  return m;
}

// --- screens -----------------------------------------------------------------------------

/** TV: off = glossy dark; on = a bird documentary (sky, hills, flapping birds). */
export const tvOn = uniform(0);
export function tvMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const st = uv();
    const sky = mix(color(0xffe6b0), color(0x7cc8ff), smoothstep(0.2, 0.95, st.y));
    const hill = step(st.y, sin(st.x.mul(7.0).add(time.mul(0.1))).mul(0.05).add(0.28));
    const hill2 = step(st.y, sin(st.x.mul(4.0).sub(1.0)).mul(0.06).add(0.2));
    let c: any = mix(sky, color(0x6fcf6a), hill);
    c = mix(c, color(0x3fa35a), hill2);
    let birds: any = float(0.0);
    for (let i = 0; i < 4; i++) {
      const bx = fract(time.mul(0.045 + i * 0.012).add(i * 0.31));
      const by = sin(time.mul(0.6).add(i * 2.0)).mul(0.06).add(0.55 + i * 0.07);
      const q = st.sub(vec2(bx, by)).mul(vec2(1.0, 1.7));
      const flap = sin(time.mul(11.0).add(i * 1.7)).mul(0.5).add(0.5);
      // a little "V": two offset blobs that rise and fall with the flap
      const wingL = length(q.add(vec2(0.018, flap.mul(-0.012))));
      const wingR = length(q.add(vec2(-0.018, flap.mul(-0.012))));
      birds = max(birds, step(min(wingL, wingR), 0.014));
    }
    c = mix(c, color(0x3a2a38), birds);
    const off = mix(color(0x2a2636), color(0x4a4660), smoothstep(0.0, 1.0, st.x.add(st.y).mul(0.5)));
    return mix(off, c, tvOn);
  })();
  return m;
}

/** Window glass that only shows on rainy days: streaks and drops sliding down. */
export const rainAmount = uniform(0);
export function rainGlassMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.side = THREE.DoubleSide;
  m.colorNode = color(0xdff0ff);
  m.opacityNode = Fn(() => {
    const p = positionWorld;
    const s = vec2(p.x.add(p.z).mul(9.0), p.y.mul(3.0));
    const col = floor(s.x);
    const speed = hash(col).mul(0.6).add(0.25);
    const y = fract(s.y.add(time.mul(speed)).add(hash(col.add(7.0))));
    const lane = smoothstep(0.18, 0.0, abs(fract(s.x).sub(0.5)));
    const drop = lane.mul(smoothstep(0.0, 0.05, y)).mul(smoothstep(0.22, 0.05, y));
    return rainAmount.mul(drop.mul(0.55).add(0.06));
  })();
  return m;
}

// --- cat materials (one set per cat, so coat and "dusty/floury" tint never leak) -----------

export const catDust = uniform(0);
export const catDustColor = uniform(new THREE.Color(0xcfc6c0));

export function catMaterial(hex: number, opts: { painted?: boolean } = {}): THREE.MeshToonNodeMaterial {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
  const c = color(hex);
  m.colorNode = Fn(() => {
    const speck = step(0.55, noise2(positionLocal.xz.mul(9.0).add(positionLocal.y.mul(5.0))));
    const base = mix(c, catDustColor, catDust.mul(speck).mul(0.85));
    return opts.painted === false ? base : brush(base);
  })();
  return m;
}

/** Glowing scent wisps: HDR colour so the scent view keeps them saturated. */
export function scentSpriteMaterial(hex: number): THREE.SpriteNodeMaterial {
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.colorNode = color(hex).mul(2.2);
  m.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5)));
  return m;
}

export { vec3 };
