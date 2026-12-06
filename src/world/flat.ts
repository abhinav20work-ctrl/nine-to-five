// The whole flat, 14th floor: hall/living + kitchen + dining corner, bedroom, bathroom,
// entry, two netted balconies and the neighbour's rooftop across the way.
// Everything static is baked by the StaticBatcher; things that move or toggle stay separate.
import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Physics } from '../physics';
import { StaticBatcher } from '../render/batch';
import {
  PALETTE as C, toon, floorMaterial, tileMaterial, wallMaterial, rugMaterial, netMaterial, tvMaterial,
  rainGlassMaterial, unlit, glowToon,
} from '../render/materials';

// --- layout -----------------------------------------------------------------------------
export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }
export const rect = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({ minX, maxX, minZ, maxZ });
export const inRect = (r: Rect, x: number, z: number, pad = 0) => x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad;

export const H = 2.7; // ceiling height
export type ZoneId = 'hall' | 'kitchen' | 'dining' | 'bedroom' | 'bath' | 'entry' | 'balconyA' | 'balconyB' | 'corridor';
export const ZONES: Record<ZoneId, Rect> = {
  hall: rect(-6, 0.6, -4.5, 1.0),
  kitchen: rect(0.6, 6, -4.5, -1.2),
  dining: rect(0.6, 6, -1.2, 1.0),
  bedroom: rect(-6, -1.2, 1.0, 4.5),
  bath: rect(-1.2, 1.8, 1.0, 4.5),
  entry: rect(1.8, 6, 1.0, 4.5),
  balconyA: rect(-5.4, 0.4, -6.3, -4.5),
  balconyB: rect(-7.7, -6.0, 1.3, 4.3),
  corridor: rect(3.0, 4.8, 4.5, 6.2),
};
export const zoneAt = (x: number, z: number): ZoneId => {
  for (const k of Object.keys(ZONES) as ZoneId[]) if (inRect(ZONES[k], x, z)) return k;
  return 'hall';
};
export const ZONE_NAMES: Record<ZoneId, string> = {
  hall: 'Hall', kitchen: 'Kitchen', dining: 'Dining corner', bedroom: 'Bedroom', bath: 'Bathroom', entry: 'Entry',
  balconyA: 'Big balcony', balconyB: 'Bedroom balcony', corridor: 'Corridor',
};

export interface NapSpot {
  id: string; name: string; pos: THREE.Vector3; r: number; dy?: number;
  warmth: number; softness: number; safety: number; scent: number;
  journal?: string; active?: () => boolean; follow?: () => THREE.Vector3;
  kneaded?: number;
}
export interface HideSpot { id: string; name: string; pos: THREE.Vector3; r: number; maxY: number; minY?: number; active?: () => boolean; follow?: () => THREE.Vector3 }
export interface Hinged {
  name: string; pivot: THREE.Group; angle: number; target: number; openAngle: number;
  collider: RAPIER.Collider | null; makeCollider: () => RAPIER.Collider; isOpen: boolean;
}
export interface Unlockable { group: THREE.Group; colliders: (() => RAPIER.Collider)[]; made: RAPIER.Collider[]; on: boolean }

export interface Flat {
  clocks: { hour: THREE.Object3D; minute: THREE.Object3D }[];
  lamp: { pos: THREE.Vector3; shade: THREE.Mesh };
  floorZones: { r: Rect; f: number; kind: string }[];
  naps: NapSpot[];
  hides: HideSpot[];
  doors: Record<string, Hinged>;
  unlocks: Record<string, Unlockable>;
  A: Record<string, THREE.Vector3>;
  pigeonSlots: THREE.Vector3[];
  petCamLed: THREE.Mesh;
  laptop: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  drip: THREE.Mesh;
  ribbon: { vertical: THREE.Mesh; floor: THREE.Mesh; roll: THREE.Mesh };
  soil: THREE.Group;
  puddle: THREE.Mesh;
  flourPoof: THREE.Mesh;
  decor: Record<string, THREE.Object3D>;
  statics: THREE.Group;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function rbox(w: number, h: number, d: number, r: number) {
  const key = `r${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r}`;
  let g = geoCache.get(key);
  if (!g) { g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999); geoCache.set(key, g); }
  return g;
}
function bgeo(w: number, h: number, d: number) {
  const key = `b${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(key, g); }
  return g;
}

export function buildFlat(scene: THREE.Scene, phys: Physics): Flat {
  const B = new StaticBatcher();
  const statics = new THREE.Group(); statics.name = 'statics'; scene.add(statics);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();

  const place = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, cast = true, receive = true) => {
    E.set(rx, ry, rz); Q.setFromEuler(E); M.compose(P.set(x, y, z), Q, S.set(sx, sy, sz));
    B.add(geo, mat, M, cast, receive);
  };
  type BoxOpts = { r?: number; collide?: boolean; cast?: boolean; yaw?: number; tag?: string; friction?: number };
  const box = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, o: BoxOpts = {}) => {
    const r = o.r ?? 0.02;
    place(r > 0 ? rbox(w, h, d, r) : bgeo(w, h, d), mat, x, y, z, 0, o.yaw ?? 0, 0, 1, 1, 1, o.cast ?? true);
    if (o.collide === false) return null;
    const c = phys.box(x, y, z, w / 2, h / 2, d / 2, o.yaw ?? 0, o.friction ?? 0.8);
    if (o.tag) phys.tag(c, o.tag);
    return c;
  };
  const cylGeo = (rt: number, rb: number, h: number, seg: number) => {
    const key = `c${rt}|${rb}|${h}|${seg}`;
    let g = geoCache.get(key);
    if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); geoCache.set(key, g); }
    return g;
  };
  const cyl = (mat: THREE.Material, x: number, y: number, z: number, r: number, h: number, o: { rTop?: number; seg?: number; collide?: boolean; cast?: boolean; tag?: string } = {}) => {
    place(cylGeo(o.rTop ?? r, r, h, o.seg ?? 16), mat, x, y, z, 0, 0, 0, 1, 1, 1, o.cast ?? true);
    if (o.collide === false) return null;
    const c = phys.cylinder(x, y, z, h / 2, r);
    if (o.tag) phys.tag(c, o.tag);
    return c;
  };
  const blob = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, cast = true) =>
    place(ico1, mat, x, y, z, 0, 0, 0, sx, sy, sz, cast);
  const ico1 = new THREE.IcosahedronGeometry(1, 1);
  const sph = new THREE.SphereGeometry(1, 14, 10);

  // --- materials -------------------------------------------------------------------------
  const wood = toon(C.wood), woodL = toon(C.woodLight), white = toon(C.white), cream = toon(C.cream);
  const ink = toon(C.ink, { painted: false }), metal = toon(C.metal), porcelain = toon(C.porcelain);
  const wallHall = wallMaterial(C.butter, C.blush);
  const wallBed = wallMaterial(0xffd9c4, 0xc9b6f2);
  const wallBath = wallMaterial(0xd8f2ff, 0x8fd6e4);
  const wallKitchen = wallMaterial(0xfff0c8, 0x9fe0c8);
  const facade = toon(0xf6d2b8);

  // --- floors ---------------------------------------------------------------------------
  const floorZones: Flat['floorZones'] = [];
  box(floorMaterial(), 0, -0.05, 0, 12, 0.1, 9, { r: 0, cast: false, friction: 0.9 });
  const tiles = (mat: THREE.Material, r: Rect, f: number, kind: string) => {
    box(mat, (r.minX + r.maxX) / 2, 0.002, (r.minZ + r.maxZ) / 2, r.maxX - r.minX, 0.004, r.maxZ - r.minZ, { r: 0, cast: false, collide: false });
    floorZones.push({ r, f, kind });
  };
  tiles(tileMaterial(), rect(0.6, 6, -4.5, -1.2), 2.2, 'tile');
  tiles(tileMaterial(0xffffff, 0xcfeaff, 0xb8d4e8, 0.2), ZONES.bath, 3.0, 'tile');
  const terr = tileMaterial(0xf09a6a, 0xe8845a, 0xc9663f, 0.35);
  // balcony slabs (floor + roof slab = next balcony up)
  for (const r of [rect(-5.5, 0.5, -6.4, -4.45), rect(-7.8, -5.95, 1.2, 4.4)]) {
    const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2, w = r.maxX - r.minX, d = r.maxZ - r.minZ;
    box(terr, cx, -0.06, cz, w, 0.12, d, { r: 0, cast: false });
    box(facade, cx, H + 0.08, cz, w, 0.16, d, { r: 0 });
    floorZones.push({ r, f: 5, kind: 'balcony' });
  }
  // corridor outside the front door
  box(toon(0xd8c8b8), 3.9, -0.05, 5.375, 1.8, 0.1, 1.85, { r: 0, cast: false });
  // ceiling (casts the shadow that shapes every sunbeam)
  box(toon(0xfff0d4), 0, H + 0.06, 0, 12.4, 0.12, 9.4, { r: 0 });
  box(toon(0xd8c8b8), 3.9, H + 0.06, 5.45, 1.8, 0.12, 1.7, { r: 0 });

  // --- walls ----------------------------------------------------------------------------
  interface Opening { a0: number; a1: number; y0: number; y1: number }
  const wallX = (z: number, x0: number, x1: number, t: number, mat: THREE.Material, ops: Opening[] = [], top = H + 0.02) => {
    const seg = (a: number, b: number, y0: number, y1: number) => { if (b - a > 0.005 && y1 - y0 > 0.005) box(mat, (a + b) / 2, (y0 + y1) / 2, z, b - a, y1 - y0, t, { r: 0 }); };
    let cur = x0;
    for (const o of [...ops].sort((a, b) => a.a0 - b.a0)) {
      seg(cur, o.a0, 0, top); seg(o.a0, o.a1, 0, o.y0); seg(o.a0, o.a1, o.y1, top); cur = o.a1;
    }
    seg(cur, x1, 0, top);
  };
  const wallZ = (x: number, z0: number, z1: number, t: number, mat: THREE.Material, ops: Opening[] = [], top = H + 0.02) => {
    const seg = (a: number, b: number, y0: number, y1: number) => { if (b - a > 0.005 && y1 - y0 > 0.005) box(mat, x, (y0 + y1) / 2, (a + b) / 2, t, y1 - y0, b - a, { r: 0 }); };
    let cur = z0;
    for (const o of [...ops].sort((a, b) => a.a0 - b.a0)) {
      seg(cur, o.a0, 0, top); seg(o.a0, o.a1, 0, o.y0); seg(o.a0, o.a1, o.y1, top); cur = o.a1;
    }
    seg(cur, z1, 0, top);
  };
  const W1 = { a0: -5.0, a1: -1.6, y0: 0.35, y1: 2.4 };   // big hall window
  const D1 = { a0: -1.2, a1: -0.2, y0: 0, y1: 2.2 };      // door to the big balcony
  const W2 = { a0: 2.2, a1: 4.4, y0: 1.15, y1: 2.2 };     // kitchen window
  const W3 = { a0: 1.85, a1: 3.05, y0: 0.5, y1: 2.3 };      // bedroom window (west)
  const D2 = { a0: 3.3, a1: 4.2, y0: 0, y1: 2.2 };        // door to the bedroom balcony
  const FD = { a0: 3.4, a1: 4.4, y0: 0, y1: 2.15 };       // front door
  // exterior (two skins: room colour inside, facade outside)
  const ext = (axis: 'x' | 'z', at: number, outward: number, a0: number, a1: number, inner: THREE.Material, ops: Opening[]) => {
    const f = axis === 'x' ? wallX : wallZ;
    f(at + outward * 0.05, a0, a1, 0.1, inner, ops);
    f(at + outward * 0.15, a0, a1, 0.1, facade, ops);
  };
  ext('x', -4.5, -1, -6.2, 0.6, wallHall, [W1, D1]);
  ext('x', -4.5, -1, 0.6, 6.2, wallKitchen, [W2]);
  ext('z', -6.0, -1, -4.5, 1.0, wallHall, []);
  ext('z', -6.0, -1, 1.0, 4.7, wallBed, [W3, D2]);
  ext('z', 6.0, 1, -4.7, 4.7, wallKitchen, []);
  ext('x', 4.5, 1, -6.2, -1.2, wallBed, []);
  ext('x', 4.5, 1, -1.2, 1.8, wallBath, []);
  ext('x', 4.5, 1, 1.8, 6.2, wallHall, [FD]);
  // corridor walls
  wallZ(2.95, 4.6, 6.3, 0.1, toon(0xe8d8c8));
  wallZ(4.85, 4.6, 6.3, 0.1, toon(0xe8d8c8));
  wallX(6.3, 2.9, 4.9, 0.1, toon(0xe8d8c8));
  // interior walls: two skins so each room keeps its own colours
  const BD = { a0: -2.3, a1: -1.5, y0: 0, y1: 2.15 }, BTD = { a0: -0.4, a1: 0.4, y0: 0, y1: 2.15 }, EO = { a0: 2.6, a1: 5.3, y0: 0, y1: 2.3 };
  wallX(0.965, -6, 0.6, 0.07, wallHall, [BD, BTD]);
  wallX(0.965, 0.6, 6, 0.07, wallKitchen, [EO]);
  wallX(1.035, -6, -1.2, 0.07, wallBed, [BD]);
  wallX(1.035, -1.2, 1.8, 0.07, wallBath, [BTD]);
  wallX(1.035, 1.8, 6, 0.07, wallHall, [EO]);
  wallZ(-1.235, 1.0, 4.5, 0.07, wallBed);
  wallZ(-1.165, 1.0, 4.5, 0.07, wallBath);
  wallZ(1.765, 1.0, 4.5, 0.07, wallBath);
  wallZ(1.835, 1.0, 4.5, 0.07, wallHall);

  // --- windows (frame, sill, glass collider, rain glass) ----------------------------------
  const rainMat = rainGlassMaterial();
  const windowX = (z: number, o: Opening, inward: number, sillDepth = 0.28) => {
    const cx = (o.a0 + o.a1) / 2, w = o.a1 - o.a0, h = o.y1 - o.y0, cy = (o.y0 + o.y1) / 2;
    box(white, cx, o.y1 - 0.025, z, w, 0.05, 0.1, { r: 0.01, collide: false });
    box(white, o.a0 + 0.025, cy, z, 0.05, h, 0.1, { r: 0.01, collide: false });
    box(white, o.a1 - 0.025, cy, z, 0.05, h, 0.1, { r: 0.01, collide: false });
    for (let i = 1; i < Math.round(w / 1.1); i++) box(white, o.a0 + (w * i) / Math.round(w / 1.1), cy, z, 0.045, h, 0.07, { r: 0.01, collide: false });
    box(white, cx, Math.min(o.y1 - 0.4, o.y0 + 0.62), z, w, 0.045, 0.07, { r: 0.01, collide: false });
    box(white, cx, o.y0 - 0.025, z + inward * (sillDepth / 2 - 0.05), w + 0.16, 0.05, sillDepth, { r: 0.015 });
    phys.glass.add(phys.box(cx, cy, z, w / 2, h / 2, 0.02).handle);
    place(new THREE.PlaneGeometry(w, h), rainMat, cx, cy, z + inward * 0.03, 0, 0, 0, 1, 1, 1, false, false);
  };
  const windowZ = (x: number, o: Opening, inward: number, sillDepth = 0.28) => {
    const cz = (o.a0 + o.a1) / 2, w = o.a1 - o.a0, h = o.y1 - o.y0, cy = (o.y0 + o.y1) / 2;
    box(white, x, o.y1 - 0.025, cz, 0.1, 0.05, w, { r: 0.01, collide: false });
    box(white, x, cy, o.a0 + 0.025, 0.1, h, 0.05, { r: 0.01, collide: false });
    box(white, x, cy, o.a1 - 0.025, 0.1, h, 0.05, { r: 0.01, collide: false });
    box(white, x, cy, cz, 0.07, h, 0.045, { r: 0.01, collide: false });
    box(white, x, o.y0 + 0.62, cz, 0.07, 0.045, w, { r: 0.01, collide: false });
    box(white, x + inward * (sillDepth / 2 - 0.05), o.y0 - 0.025, cz, sillDepth, 0.05, w + 0.16, { r: 0.015 });
    phys.glass.add(phys.box(x, cy, cz, 0.02, h / 2, w / 2).handle);
    place(new THREE.PlaneGeometry(w, h), rainMat, x + inward * 0.03, cy, cz, 0, Math.PI / 2, 0, 1, 1, 1, false, false);
  };
  windowX(-4.6, W1, 1, 0.34);
  windowX(-4.6, W2, 1, 0.2);
  windowZ(-6.1, W3, 1, 0.3);
  // door frames
  const doorTrimX = (z: number, o: Opening) => {
    box(white, o.a0 - 0.03, o.y1 / 2, z, 0.06, o.y1, 0.24, { r: 0.01 });
    box(white, o.a1 + 0.03, o.y1 / 2, z, 0.06, o.y1, 0.24, { r: 0.01 });
    box(white, (o.a0 + o.a1) / 2, o.y1 + 0.03, z, o.a1 - o.a0 + 0.12, 0.06, 0.24, { r: 0.01, collide: false });
  };
  doorTrimX(-4.6, D1); doorTrimX(1.0, BD); doorTrimX(1.0, BTD); doorTrimX(4.6, FD);
  box(white, -6.1, D2.y1 + 0.03, (D2.a0 + D2.a1) / 2, 0.24, 0.06, D2.a1 - D2.a0 + 0.12, { r: 0.01, collide: false });

  // curtains at the big window: soft, climbable
  const curtain = toon(C.pink);
  for (const [x0, x1] of [[-5.12, -4.72], [-1.78, -1.4]]) {
    box(curtain, (x0 + x1) / 2, 1.38, -4.4, x1 - x0, 2.1, 0.07, { r: 0.03, tag: 'climb' });
    for (let i = 0; i < 3; i++) box(toon(0xff8aa2), x0 + 0.07 + i * (x1 - x0 - 0.14) / 2, 1.38, -4.36, 0.03, 2.08, 0.02, { r: 0.01, collide: false });
  }
  place(cylGeo(0.016, 0.016, 4.3, 8), metal, -3.3, 2.5, -4.38, 0, 0, Math.PI / 2);

  // --- balconies: rails, nets, plants -------------------------------------------------------
  const railMat = toon(0xf4c8a8), net = netMaterial();
  const balconyX = (r: Rect, outerZ: number) => {
    // outer rail along x at outerZ, two side rails along z
    box(railMat, (r.minX + r.maxX) / 2, 0.5, outerZ, r.maxX - r.minX, 1.0, 0.12, { r: 0.02 });
    box(railMat, r.minX + 0.06, 0.5, (r.minZ + r.maxZ) / 2, 0.12, 1.0, r.maxZ - r.minZ, { r: 0.02 });
    box(railMat, r.maxX - 0.06, 0.5, (r.minZ + r.maxZ) / 2, 0.12, 1.0, r.maxZ - r.minZ, { r: 0.02 });
    const nz = outerZ + 0.09;
    place(new THREE.PlaneGeometry(r.maxX - r.minX, H - 1.0), net, (r.minX + r.maxX) / 2, (1.0 + H) / 2, nz, 0, 0, 0, 1, 1, 1, false, false);
    phys.box((r.minX + r.maxX) / 2, (1.0 + H) / 2, nz, (r.maxX - r.minX) / 2, (H - 1.0) / 2, 0.02);
    for (const x of [r.minX + 0.14, r.maxX - 0.14]) {
      place(new THREE.PlaneGeometry(r.maxZ - r.minZ, H - 1.0), net, x, (1.0 + H) / 2, (r.minZ + r.maxZ) / 2, 0, Math.PI / 2, 0, 1, 1, 1, false, false);
      phys.box(x, (1.0 + H) / 2, (r.minZ + r.maxZ) / 2, 0.02, (H - 1.0) / 2, (r.maxZ - r.minZ) / 2);
    }
  };
  balconyX(rect(-5.5, 0.5, -6.4, -4.7), -6.34);
  // bedroom balcony (rails along z)
  {
    const r = rect(-7.8, -6.2, 1.2, 4.4);
    box(railMat, -7.74, 0.5, 2.8, 0.12, 1.0, 3.2, { r: 0.02 });
    box(railMat, -7.0, 0.5, 1.26, 1.6, 1.0, 0.12, { r: 0.02 });
    box(railMat, -7.0, 0.5, 4.34, 1.6, 1.0, 0.12, { r: 0.02 });
    place(new THREE.PlaneGeometry(3.2, H - 1.0), net, -7.65, (1.0 + H) / 2, 2.8, 0, Math.PI / 2, 0, 1, 1, 1, false, false);
    phys.box(-7.65, (1.0 + H) / 2, 2.8, 0.02, (H - 1.0) / 2, 1.6);
    for (const z of [r.minZ + 0.14, r.maxZ - 0.14]) {
      place(new THREE.PlaneGeometry(1.6, H - 1.0), net, -7.0, (1.0 + H) / 2, z, 0, 0, 0, 1, 1, 1, false, false);
      phys.box(-7.0, (1.0 + H) / 2, z, 0.8, (H - 1.0) / 2, 0.02);
    }
  }
  const leaf = toon(C.leaf), leafDark = toon(0x3faa52), terracotta = toon(C.terracotta);
  const plant = (x: number, z: number, s = 1, y0 = 0) => {
    cyl(terracotta, x, y0 + 0.15 * s, z, 0.16 * s, 0.3 * s, { rTop: 0.18 * s });
    for (const [dx, dy, dz, r] of [[0, 0.5, 0, 0.2], [0.13, 0.68, 0.05, 0.15], [-0.12, 0.75, -0.04, 0.16], [0.03, 0.9, -0.06, 0.12]]) {
      blob(dy > 0.7 ? leafDark : leaf, x + dx * s, y0 + dy * s, z + dz * s, r * s, r * s, r * s);
    }
  };
  plant(-4.9, -6.0, 0.9); plant(-0.1, -6.0, 0.8); plant(-7.4, 4.0, 0.8);
  // a little bench on the big balcony: perfect pigeon-watching seat
  box(woodL, -3.2, 0.36, -5.95, 1.1, 0.06, 0.34, { r: 0.02 });
  for (const x of [-3.65, -2.75]) box(wood, x, 0.17, -5.95, 0.06, 0.34, 0.3, { r: 0.01 });
  // drying rack on the bedroom balcony
  for (const z of [1.9, 3.3]) {
    place(cylGeo(0.012, 0.012, 1.0, 6), metal, -7.0, 0.48, z, 0, 0, 0.35);
    place(cylGeo(0.012, 0.012, 1.0, 6), metal, -7.0, 0.48, z, 0, 0, -0.35);
  }
  for (const [y, dx] of [[0.92, 0], [0.7, 0.16], [0.7, -0.16]]) place(cylGeo(0.01, 0.01, 1.4, 6), metal, -7.0 + dx, y, 2.6, Math.PI / 2, 0, 0);

  // --- outside: the neighbour's rooftop terrace across the way --------------------------------
  const nb = toon(0xf2b8c6), nbDark = toon(0xd896aa);
  box(nb, -11.5, -18, -15.5, 9, 41.2, 6, { r: 0, collide: false });
  box(nbDark, -11.5, 2.85, -12.6, 9, 0.5, 0.2, { r: 0.02, collide: false });
  for (const x of [-14.5, -9]) plant(x, -13.2, 1.3, 2.6);
  box(toon(C.sunshine), -12.5, 2.9, -14.5, 1.4, 0.6, 0.8, { r: 0.08, collide: false }); // sun lounger

  // --- HALL / LIVING --------------------------------------------------------------------------
  const rugs: [number, number, number, number, number, number, number][] = [
    [-3.6, -1.9, 1.5, 1.1, C.sunshine, 0xfff0c8, C.coral],
    [-3.8, 1.9, 0.9, 0.42, C.mint, 0xe6fff4, C.teal],
    [-0.35, 3.35, 0.42, 0.26, C.pink, 0xffe6ee, C.coral],
    [3.9, 4.05, 0.5, 0.3, C.kraft, 0xffe0b0, C.wood],
  ];
  for (const [cx, cz, hx, hz, a, b, e] of rugs) {
    place(rbox(hx * 2, 0.012, hz * 2, 0.005), rugMaterial(cx, cz, hx, hz, a, b, e), cx, 0.006, cz, 0, 0, 0, 1, 1, 1, false, true);
    floorZones.unshift({ r: rect(cx - hx, cx + hx, cz - hz, cz + hz), f: 14, kind: 'rug' });
  }

  // sofa against the west wall, facing the TV
  const sofa = toon(C.coral), cushion = toon(C.coralLight);
  box(sofa, -5.48, 0.24, -2.0, 0.94, 0.32, 2.6, { r: 0.08 });
  box(sofa, -5.83, 0.56, -2.0, 0.26, 0.96, 2.6, { r: 0.1 });
  for (const z of [-3.18, -0.82]) box(sofa, -5.48, 0.35, z, 0.94, 0.54, 0.24, { r: 0.1 });
  for (const z of [-2.55, -1.45]) box(cushion, -5.4, 0.48, z, 0.78, 0.16, 1.04, { r: 0.07 });
  for (const z of [-2.55, -1.45]) box(cushion, -5.66, 0.78, z, 0.2, 0.42, 1.0, { r: 0.08, collide: false });
  for (const [x, z] of [[-5.1, -3.2], [-5.85, -3.2], [-5.1, -0.8], [-5.85, -0.8]]) cyl(wood, x, 0.04, z, 0.03, 0.08, { collide: false, cast: false });
  // throw cushion
  box(toon(C.sunshine), -5.6, 0.66, -3.0, 0.14, 0.3, 0.3, { r: 0.07, collide: false });

  // coffee table
  box(wood, -3.8, 0.42, -1.9, 1.0, 0.06, 0.6, { r: 0.03 });
  for (const [dx, dz] of [[-0.42, -0.22], [0.42, -0.22], [-0.42, 0.22], [0.42, 0.22]]) cyl(wood, -3.8 + dx, 0.2, -1.9 + dz, 0.026, 0.4, { rTop: 0.03 });

  // TV console + TV facing the sofa
  box(toon(C.mint), -2.05, 0.25, -1.9, 0.42, 0.5, 1.5, { r: 0.04 });
  box(toon(0x60d0b2), -1.83, 0.25, -2.25, 0.02, 0.3, 0.5, { r: 0.01, collide: false });
  box(ink, -2.05, 0.86, -1.9, 0.06, 0.64, 1.08, { r: 0.02 });
  box(ink, -2.05, 0.55, -1.9, 0.16, 0.03, 0.3, { r: 0.01, collide: false });
  place(new THREE.PlaneGeometry(1.0, 0.56), tvMaterial(), -2.084, 0.86, -1.9, 0, -Math.PI / 2, 0, 1, 1, 1, false, false);

  // cat tree by the big window (sisal posts are climbable)
  const mint = toon(C.mint), sisal = toon(C.sisal);
  box(mint, -5.38, 0.03, -3.92, 0.74, 0.06, 0.74, { r: 0.03 });
  cyl(sisal, -5.58, 0.93, -4.1, 0.065, 1.8, { tag: 'climb' });
  cyl(sisal, -5.2, 0.6, -3.72, 0.06, 1.14, { tag: 'climb' });
  cyl(mint, -5.2, 1.2, -3.72, 0.28, 0.07, { seg: 24 });
  cyl(mint, -5.58, 1.86, -4.1, 0.32, 0.07, { seg: 24 });
  place(new THREE.TorusGeometry(0.27, 0.065, 8, 24), toon(C.pink), -5.58, 1.93, -4.1, Math.PI / 2, 0, 0);
  // hammock between the posts
  box(toon(C.sunshine), -5.38, 0.55, -3.92, 0.42, 0.04, 0.42, { r: 0.02 });
  // dangling toy
  place(cylGeo(0.004, 0.004, 0.3, 4), ink, -5.0, 1.06, -3.72);
  blob(toon(C.berry), -5.0, 0.9, -3.72, 0.03, 0.03, 0.03);

  // bookshelf against the interior wall
  const shelf = toon(C.woodLight), shelfBack = toon(0xa85a34);
  box(shelfBack, -5.1, 0.76, 0.9, 1.2, 1.52, 0.04, { r: 0.005 });
  for (const y of [0.02, 0.38, 0.76, 1.14, 1.5]) box(shelf, -5.1, y, 0.74, 1.2, 0.04, 0.36, { r: 0.01 });
  for (const x of [-5.68, -4.52]) box(shelf, x, 0.76, 0.74, 0.04, 1.52, 0.36, { r: 0.01 });
  // pet cam on the top shelf
  box(toon(0xffffff), -4.8, 1.58, 0.72, 0.1, 0.12, 0.08, { r: 0.03 });
  place(new THREE.CircleGeometry(0.025, 16), ink, -4.8, 1.59, 0.679, 0, Math.PI, 0, 1, 1, 1, false);
  const petCamLed = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), unlit(0x4a4a4a));
  petCamLed.position.set(-4.77, 1.625, 0.678); statics.add(petCamLed);

  // floor lamp
  const lampPos = V(-5.7, 0, -0.35);
  cyl(metal, lampPos.x, 0.015, lampPos.z, 0.15, 0.03, { collide: false });
  cyl(metal, lampPos.x, 0.725, lampPos.z, 0.014, 1.45);
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.26, 20, 1, true), glowToon(C.sunshine));
  (lampShade.material as THREE.Material).side = THREE.DoubleSide;
  lampShade.position.set(lampPos.x, 1.56, lampPos.z); statics.add(lampShade);

  // big plant between window and balcony door (diggable)
  plant(-1.42, -4.18, 1.0);
  // toy basket
  cyl(toon(C.kraft), -4.6, 0.09, -4.2, 0.16, 0.18, { rTop: 0.18 });
  // print above the sofa, bunting over the window
  box(white, -5.97, 1.6, -2.0, 0.04, 0.72, 1.0, { r: 0.015, collide: false });
  place(new THREE.CircleGeometry(0.13, 20), toon(C.coral, { painted: false }), -5.945, 1.64, -2.08, 0, Math.PI / 2, 0, 1, 1, 1, false);
  place(new THREE.PlaneGeometry(0.9, 0.2), toon(C.mint, { painted: false }), -5.944, 1.44, -2.0, 0, Math.PI / 2, 0, 1, 1, 1, false);
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.1, 0, 0, 0.1, 0, 0, 0, -0.17, 0], 3));
  flagGeo.computeVertexNormals();
  const flagCols = [C.coral, C.sunshine, C.mint, C.pink, C.sky];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, fx = W1.a0 + 0.15 + t * (W1.a1 - W1.a0 - 0.3);
    const fy = 2.62 - 0.16 * (1 - (2 * t - 1) ** 2);
    place(flagGeo, toon(flagCols[i % 5], { side: THREE.DoubleSide, painted: false }), fx, fy, -4.44, 0, 0, 0, 1, 1, 1, false);
  }

  // --- KITCHEN -------------------------------------------------------------------------------
  const cupboard = toon(C.mint), counterTop = toon(C.sky);
  // hollow cupboard on the left (x 0.7..1.5), solid run after it
  box(white, 0.73, 0.46, -4.2, 0.04, 0.84, 0.6, { r: 0.005 });
  box(white, 1.48, 0.46, -4.2, 0.04, 0.84, 0.6, { r: 0.005 });
  box(white, 1.1, 0.025, -4.2, 0.76, 0.05, 0.6, { r: 0.005 });
  box(white, 3.4, 0.45, -4.2, 3.8, 0.86, 0.6, { r: 0.02 });
  box(counterTop, 3.0, 0.89, -4.18, 4.64, 0.06, 0.66, { r: 0.015 });
  // pans in the hollow cupboard
  for (const [x, z, r] of [[0.95, -4.3, 0.12], [1.25, -4.35, 0.1]]) place(cylGeo(r, r * 0.9, 0.07, 18), toon(0x8a9ab8), x, 0.085, z);
  // sink + tap
  place(new THREE.BoxGeometry(0.6, 0.004, 0.4), toon(0xa9c4e0), 3.3, 0.922, -4.2, 0, 0, 0, 1, 1, 1, false);
  cyl(toon(C.steel), 3.3, 1.0, -4.42, 0.015, 0.16, { collide: false });
  place(cylGeo(0.012, 0.012, 0.14, 6), toon(C.steel), 3.3, 1.08, -4.36, Math.PI / 2, 0, 0);
  // fridge in the corner
  box(toon(0xfff3e0), 5.64, 0.925, -4.15, 0.6, 1.85, 0.62, { r: 0.06 });
  box(toon(C.coral), 5.4, 1.25, -3.83, 0.03, 0.34, 0.04, { r: 0.01, collide: false });
  box(toon(C.coral), 5.4, 0.62, -3.83, 0.03, 0.18, 0.04, { r: 0.01, collide: false });
  for (const [x, y, c] of [[5.7, 1.5, C.sunshine], [5.85, 1.2, C.mint], [5.55, 0.9, C.pink]] as const) {
    place(new THREE.CircleGeometry(0.035, 12), toon(c, { painted: false }), x, y, -3.838, 0, 0, 0, 1, 1, 1, false);
  }
  // bowls, puzzle feeder, water fountain
  cyl(toon(C.coral), 4.95, 0.04, -3.45, 0.11, 0.08, { rTop: 0.13 });
  for (let i = 0; i < 7; i++) blob(toon(0xc9884e), 4.95 + Math.cos(i * 2.4) * 0.05, 0.085, -3.45 + Math.sin(i * 2.4) * 0.05, 0.018, 0.012, 0.018, false);
  cyl(toon(C.sunshine), 3.95, 0.04, -3.4, 0.18, 0.08, { seg: 8 });
  for (let i = 0; i < 6; i++) cyl(toon(0xffb84a), 3.95 + Math.cos(i * 1.05) * 0.1, 0.09, -3.4 + Math.sin(i * 1.05) * 0.1, 0.03, 0.03, { collide: false });
  cyl(toon(C.sky), 5.62, 0.09, -3.45, 0.13, 0.18, { rTop: 0.11 });
  cyl(toon(0xbfeeff), 5.62, 0.19, -3.45, 0.09, 0.02, { collide: false });
  // kitchen clock above the window
  const clocks: Flat['clocks'] = [];
  const clock = (x: number, y: number, z: number, yaw: number, face: number) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; statics.add(g);
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 28), toon(face)); f.rotation.x = Math.PI / 2; g.add(f);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.165, 28), toon(C.cream, { painted: false })); dial.position.z = 0.027; g.add(dial);
    const handMat = toon(C.ink, { painted: false });
    const mk = (len: number, w: number) => {
      const p = new THREE.Group(); p.position.z = 0.034;
      const h = new THREE.Mesh(new THREE.PlaneGeometry(w, len), handMat); h.position.y = len / 2; p.add(h); g.add(p); return p;
    };
    clocks.push({ hour: mk(0.09, 0.018), minute: mk(0.13, 0.012) });
    g.updateMatrixWorld(true); B.addObject(f); B.addObject(dial); f.removeFromParent(); dial.removeFromParent();
  };
  clock(3.3, 2.42, -4.47, 0, C.coral);
  clock(-3.3, 2.05, 0.92, Math.PI, C.sky);

  // --- DINING ----------------------------------------------------------------------------------
  box(woodL, 3.6, 0.74, -0.15, 1.3, 0.05, 0.85, { r: 0.02 });
  for (const [dx, dz] of [[-0.58, -0.36], [0.58, -0.36], [-0.58, 0.36], [0.58, 0.36]]) cyl(wood, 3.6 + dx, 0.36, -0.15 + dz, 0.028, 0.72);
  const chair = (x: number, z: number, back: number) => {
    box(toon(C.sunshine), x, 0.45, z, 0.42, 0.05, 0.42, { r: 0.02 });
    box(toon(C.sunshine), x, 0.72, z + back * 0.19, 0.42, 0.5, 0.04, { r: 0.02 });
    for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) cyl(wood, x + dx, 0.21, z + dz, 0.02, 0.42, { collide: false });
  };
  chair(3.6, -0.9, -1); chair(3.6, 0.6, 1);
  // vacuum dock
  box(toon(0xdcdce8), 5.85, 0.08, 0.55, 0.12, 0.16, 0.4, { r: 0.03 });

  // --- BEDROOM --------------------------------------------------------------------------------
  box(wood, -3.8, 0.36, 3.47, 2.0, 0.12, 1.95, { r: 0.03 });              // base (0.3 clearance below)
  for (const [dx, dz] of [[-0.95, -0.92], [0.95, -0.92], [-0.95, 0.92], [0.95, 0.92]]) cyl(wood, -3.8 + dx, 0.15, 3.47 + dz, 0.04, 0.3, { collide: false, cast: false });
  box(white, -3.8, 0.52, 3.47, 1.94, 0.2, 1.88, { r: 0.06 });               // mattress
  box(toon(C.lavender), -3.8, 0.635, 3.0, 2.0, 0.06, 1.1, { r: 0.03, collide: false }); // duvet
  box(toon(0xa58ee6), -3.8, 0.61, 3.0, 2.04, 0.12, 1.12, { r: 0.04, collide: false });
  box(toon(C.pink), -3.8, 0.9, 4.43, 2.04, 0.9, 0.08, { r: 0.04 });          // headboard
  for (const x of [-4.3, -3.3]) box(toon(0xfff2f6), x, 0.68, 4.12, 0.62, 0.12, 0.36, { r: 0.06, collide: false });
  // bedside table + alarm clock
  box(woodL, -5.2, 0.25, 4.15, 0.55, 0.5, 0.5, { r: 0.03 });
  box(toon(C.sky), -5.2, 0.56, 4.15, 0.14, 0.12, 0.07, { r: 0.03, collide: false });
  // wardrobe
  box(toon(0xf6e2c8), -5.25, 1.02, 1.38, 1.2, 2.04, 0.6, { r: 0.03 });
  box(toon(C.woodLight), -5.25, 1.0, 1.08, 0.02, 1.9, 0.02, { r: 0.005, collide: false });
  // desk + laptop + chair
  box(woodL, -1.56, 0.72, 2.5, 0.58, 0.04, 1.2, { r: 0.015 });
  for (const [dx, dz] of [[-0.25, -0.55], [0.25, -0.55], [-0.25, 0.55], [0.25, 0.55]]) cyl(wood, -1.56 + dx, 0.35, 2.5 + dz, 0.022, 0.7, { collide: false });
  box(toon(0xc6cad6), -1.58, 0.75, 2.45, 0.24, 0.02, 0.34, { r: 0.008 });   // laptop base
  phys.box(-1.58, 0.75, 2.45, 0.12, 0.01, 0.17);
  box(toon(0xc6cad6), -1.42, 0.86, 2.45, 0.02, 0.22, 0.34, { r: 0.008, collide: false });
  const lc = document.createElement('canvas'); lc.width = 256; lc.height = 160;
  const lctx = lc.getContext('2d')!;
  const ltex = new THREE.CanvasTexture(lc); ltex.colorSpace = THREE.SRGBColorSpace;
  const lmat = new THREE.MeshBasicNodeMaterial({ map: ltex });
  const lscreen = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.19), lmat);
  lscreen.position.set(-1.43, 0.87, 2.45); lscreen.rotation.y = -Math.PI / 2; statics.add(lscreen);
  box(toon(C.teal), -2.25, 0.45, 2.5, 0.42, 0.05, 0.42, { r: 0.02 });
  box(toon(C.teal), -2.45, 0.72, 2.5, 0.04, 0.5, 0.42, { r: 0.02 });
  for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) cyl(wood, -2.25 + dx, 0.21, 2.5 + dz, 0.02, 0.42, { collide: false });
  // his hoodie on the chair: maximum scent
  box(toon(C.sky), -2.22, 0.51, 2.5, 0.36, 0.08, 0.38, { r: 0.04, collide: false });
  box(toon(C.sky), -2.47, 0.62, 2.5, 0.06, 0.32, 0.4, { r: 0.03, collide: false });
  blob(toon(0x4d93e0), -2.15, 0.56, 2.62, 0.08, 0.04, 0.07);
  // laundry basket (hollow, a hiding and napping spot)
  {
    const bx = -2.15, bz = 4.05, r = 0.24, h = 0.34;
    const wicker = toon(0xe8b878);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      box(wicker, bx + Math.cos(a) * r, h / 2, bz + Math.sin(a) * r, 0.04, h, 0.2, { r: 0.01, yaw: -a });
    }
    place(new THREE.TorusGeometry(r, 0.025, 6, 20), wicker, bx, h, bz, Math.PI / 2, 0, 0);
    blob(toon(C.pink), bx, 0.12, bz, 0.18, 0.1, 0.18, false);
    blob(toon(C.white), bx + 0.05, 0.16, bz - 0.04, 0.12, 0.07, 0.12, false);
  }

  // --- BATHROOM -------------------------------------------------------------------------------
  // tub along the south wall (hollow)
  const tub = porcelain;
  box(tub, -0.34, 0.28, 3.76, 1.58, 0.56, 0.08, { r: 0.03 });
  box(tub, -1.09, 0.28, 4.11, 0.08, 0.56, 0.7, { r: 0.03 });
  box(tub, 0.41, 0.28, 4.11, 0.08, 0.56, 0.7, { r: 0.03 });
  box(tub, -0.34, 0.04, 4.12, 1.5, 0.08, 0.7, { r: 0.02 });
  place(new THREE.BoxGeometry(1.4, 0.004, 0.6), toon(0xbfe8ff), -0.34, 0.083, 4.12, 0, 0, 0, 1, 1, 1, false);
  // toilet
  cyl(porcelain, 1.38, 0.2, 4.05, 0.18, 0.4, { rTop: 0.2 });
  place(new THREE.TorusGeometry(0.15, 0.04, 8, 18), white, 1.38, 0.42, 4.02, Math.PI / 2, 0, 0);
  box(porcelain, 1.38, 0.6, 4.38, 0.42, 0.4, 0.18, { r: 0.04 });
  // toilet roll holder on the east wall
  place(cylGeo(0.008, 0.008, 0.16, 6), metal, 1.68, 0.62, 3.55, Math.PI / 2, 0, 0);
  // vanity with a basin you can curl up in
  box(toon(C.sky), -0.88, 0.36, 2.0, 0.56, 0.72, 0.8, { r: 0.02 });
  const vt = toon(0xfffaf2);
  box(vt, -0.88, 0.85, 1.67, 0.56, 0.04, 0.14, { r: 0.01 });
  box(vt, -0.88, 0.85, 2.33, 0.56, 0.04, 0.14, { r: 0.01 });
  box(vt, -1.08, 0.85, 2.0, 0.16, 0.04, 0.52, { r: 0.01 });
  box(vt, -0.63, 0.85, 2.0, 0.06, 0.04, 0.52, { r: 0.01 });
  box(porcelain, -0.79, 0.73, 2.0, 0.32, 0.02, 0.52, { r: 0.005 });          // basin floor
  cyl(toon(C.steel), -1.1, 0.94, 2.0, 0.014, 0.14, { collide: false });
  place(cylGeo(0.01, 0.01, 0.1, 6), toon(C.steel), -1.06, 1.0, 2.0, 0, 0, Math.PI / 2);
  place(new THREE.PlaneGeometry(0.7, 0.6), toon(0xd6f4ff, { painted: false }), -1.125, 1.45, 2.0, 0, Math.PI / 2, 0, 1, 1, 1, false);
  const drip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 5), unlit(0x9ed8ff));
  drip.position.set(-1.01, 0.97, 2.0); statics.add(drip);
  // towel rail
  place(cylGeo(0.01, 0.01, 0.6, 6), metal, 1.2, 0.86, 1.12, 0, 0, Math.PI / 2);
  // litter box (open tray)
  const lb = toon(C.mint);
  box(lb, 1.38, 0.02, 1.62, 0.52, 0.04, 0.42, { r: 0.01 });
  box(lb, 1.38, 0.08, 1.42, 0.52, 0.16, 0.03, { r: 0.01 });
  box(lb, 1.38, 0.08, 1.82, 0.52, 0.16, 0.03, { r: 0.01 });
  box(lb, 1.13, 0.08, 1.62, 0.03, 0.16, 0.42, { r: 0.01 });
  box(lb, 1.63, 0.08, 1.62, 0.03, 0.16, 0.42, { r: 0.01 });
  place(new THREE.BoxGeometry(0.46, 0.01, 0.36), toon(0xe6dcc8), 1.38, 0.045, 1.62, 0, 0, 0, 1, 1, 1, false);

  // --- ENTRY ----------------------------------------------------------------------------------
  box(woodL, 5.75, 0.5, 2.7, 0.36, 0.04, 1.4, { r: 0.01 });
  box(woodL, 5.75, 0.25, 2.7, 0.36, 0.03, 1.4, { r: 0.01, collide: false });
  for (const z of [2.02, 3.38]) box(woodL, 5.75, 0.25, z, 0.36, 0.5, 0.04, { r: 0.01 });
  for (const [z, c] of [[2.3, C.coral], [2.55, C.coral], [2.95, C.denim], [3.15, C.denim]] as const) {
    blob(toon(c), 5.75, 0.31, z, 0.07, 0.04, 0.12);
    blob(toon(c), 5.7, 0.56, z + 0.06, 0.07, 0.04, 0.12);
  }
  for (const z of [1.6, 1.85]) place(cylGeo(0.012, 0.012, 0.1, 6), metal, 5.95, 1.65, z, 0, 0, Math.PI / 2);
  box(toon(C.denim), 5.9, 1.3, 1.7, 0.08, 0.7, 0.4, { r: 0.05, collide: false }); // his jacket

  // --- doors (hinged, not batched) ------------------------------------------------------------
  const doors: Record<string, Hinged> = {};
  const hinged = (name: string, pivotPos: THREE.Vector3, mesh: THREE.Object3D, openAngle: number, makeCollider: () => RAPIER.Collider): Hinged => {
    const pivot = new THREE.Group(); pivot.position.copy(pivotPos); pivot.add(mesh); scene.add(pivot);
    const d: Hinged = { name, pivot, angle: 0, target: 0, openAngle, collider: makeCollider(), makeCollider, isOpen: false };
    doors[name] = d; return d;
  };
  {
    const g = new THREE.Group();
    const leafM = new THREE.Mesh(rbox(1.0, 2.14, 0.05, 0.015), toon(0xff8a6a)); leafM.position.set(0.5, 1.07, 0); g.add(leafM);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), toon(C.sunshine)); knob.position.set(0.88, 1.0, -0.04); g.add(knob);
    g.traverse((o) => { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; });
    hinged('front', V(3.4, 0, 4.47), g, 1.5, () => phys.box(3.9, 1.07, 4.47, 0.5, 1.07, 0.03));
  }
  // inner doors: bedroom and bathroom stand wide open, swung into their rooms
  const innerDoor = (name: string, hingeX: number, width: number, colour: number, swing: number) => {
    const g = new THREE.Group();
    const leafM = new THREE.Mesh(rbox(width, 2.1, 0.04, 0.012), toon(colour)); leafM.position.set(width / 2, 1.05, 0); g.add(leafM);
    for (const s of [-1, 1]) {
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), toon(C.sunshine)); k.position.set(width - 0.08, 1.0, s * 0.035); g.add(k);
    }
    const panel = toon(new THREE.Color(colour).multiplyScalar(0.92).getHex());
    for (const [y, h] of [[0.55, 0.7], [1.5, 0.8]]) for (const s of [-1, 1]) {
      const p = new THREE.Mesh(rbox(width - 0.22, h, 0.01, 0.004), panel); p.position.set(width / 2, y, s * 0.022); g.add(p);
    }
    g.traverse((o) => { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; });
    // fixed open (not in `doors`, which drops colliders of open doors)
    const pivot = new THREE.Group(); pivot.position.set(hingeX, 0, 1.08); pivot.rotation.y = swing; pivot.add(g); scene.add(pivot);
    const cx = hingeX + Math.cos(swing) * width / 2, cz = 1.08 - Math.sin(swing) * width / 2;
    phys.box(cx, 1.05, cz, width / 2, 1.05, 0.02, swing);
    void name;
  };
  innerDoor('bedroom', -2.3, 0.8, 0xffe9f0, -1.45);
  innerDoor('bathroom', 0.4, 0.8, 0xe6f6ff, -(Math.PI - 1.45));
  const cupboardDoor = (name: string, x0: number, hollow: boolean) => {
    const g = new THREE.Group();
    const p = new THREE.Mesh(rbox(0.74, 0.76, 0.03, 0.01), cupboard); p.position.set(0.37, 0, 0); g.add(p);
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), toon(C.coral)); k.position.set(0.66, 0.2, 0.025); g.add(k);
    g.traverse((o) => { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; });
    if (!hollow) place(new THREE.PlaneGeometry(0.7, 0.72), toon(0x4a3a40, { painted: false }), x0 + 0.37, 0.46, -3.895, 0, 0, 0, 1, 1, 1, false);
    hinged(name, V(x0, 0.46, -3.875), g, -1.9, () => phys.box(x0 + 0.37, 0.46, -3.875, 0.37, 0.38, 0.015));
  };
  cupboardDoor('cupboard1', 0.74, true);
  cupboardDoor('cupboard2', 1.55, false);
  cupboardDoor('cupboard3', 2.35, false);

  // --- unlockables (things he buys) -----------------------------------------------------------
  const unlocks: Record<string, Unlockable> = {};
  const unlockable = (id: string, build: (g: THREE.Group) => void, colliders: (() => RAPIER.Collider)[]) => {
    const g = new THREE.Group(); g.visible = false; scene.add(g); build(g);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    unlocks[id] = { group: g, colliders, made: [], on: false };
  };
  const m = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, g: THREE.Group, rx = 0) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o;
  };
  unlockable('scratch-post', (g) => {
    m(rbox(0.36, 0.05, 0.36, 0.015), mint, -4.7, 0.025, -3.6, g);
    m(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 14), sisal, -4.7, 0.41, -3.6, g);
    m(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16), mint, -4.7, 0.79, -3.6, g);
  }, [() => phys.box(-4.7, 0.025, -3.6, 0.18, 0.025, 0.18), () => phys.cylinder(-4.7, 0.41, -3.6, 0.38, 0.07)]);
  unlockable('box-fort', (g) => {
    const k = toon(C.kraft);
    m(rbox(0.6, 0.4, 0.5, 0.01), k, -2.65, 0.2, 0.5, g);
    m(rbox(0.5, 0.36, 0.44, 0.01), toon(0xf2b87a), -2.6, 0.58, 0.52, g);
    m(new THREE.CircleGeometry(0.11, 16), ink, -2.65, 0.18, 0.249, g);
  }, [() => phys.box(-2.65, 0.39, 0.62, 0.3, 0.01, 0.25), () => phys.box(-2.65, 0.2, 0.74, 0.3, 0.2, 0.01), () => phys.box(-2.94, 0.2, 0.5, 0.01, 0.2, 0.25), () => phys.box(-2.36, 0.2, 0.5, 0.01, 0.2, 0.25), () => phys.box(-2.6, 0.58, 0.52, 0.25, 0.18, 0.22)]);
  unlockable('window-perch', (g) => {
    m(rbox(0.6, 0.05, 0.36, 0.02), toon(C.sunshine), -3.3, 0.95, -4.3, g);
    m(rbox(0.56, 0.06, 0.3, 0.03), toon(C.pink), -3.3, 0.99, -4.3, g);
  }, [() => phys.box(-3.3, 0.97, -4.3, 0.3, 0.04, 0.18)]);
  unlockable('feeder', (g) => {
    m(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 8), toon(C.sunshine), -2.0, 1.12, -6.42, g);
    m(new THREE.ConeGeometry(0.13, 0.08, 8), toon(C.coral), -2.0, 1.24, -6.42, g);
  }, []);
  unlockable('plants', (g) => {
    const pot = (x: number, z: number) => {
      m(new THREE.CylinderGeometry(0.12, 0.1, 0.22, 12), terracotta, x, 0.11, z, g);
      for (const [dx, dy, r] of [[0, 0.32, 0.14], [0.08, 0.45, 0.1], [-0.07, 0.5, 0.1]]) m(new THREE.IcosahedronGeometry(r, 1), leaf, x + dx, dy, z, g);
    };
    pot(-0.3, 0.6); pot(5.7, -0.9);
    m(new THREE.CylinderGeometry(0.05, 0.04, 0.1, 10), toon(C.sky), 3.85, 0.815, 0.05, g);
    m(new THREE.IcosahedronGeometry(0.06, 1), toon(C.berry), 3.85, 0.9, 0.05, g);
  }, [() => phys.cylinder(-0.3, 0.11, 0.6, 0.11, 0.12), () => phys.cylinder(5.7, 0.11, -0.9, 0.11, 0.12)]);
  unlockable('cushions', (g) => {
    m(rbox(0.5, 0.14, 0.5, 0.06), toon(C.mint), -1.0, 0.07, -3.6, g);
    m(rbox(0.46, 0.12, 0.46, 0.05), toon(C.lavender), -1.0, 0.19, -3.6, g);
  }, [() => phys.box(-1.0, 0.12, -3.6, 0.25, 0.12, 0.25)]);
  unlockable('fridge-photo', (g) => {
    m(rbox(0.16, 0.2, 0.01, 0.003), white, 5.6, 1.62, -3.835, g);
    m(new THREE.PlaneGeometry(0.13, 0.13), toon(C.tangerine, { painted: false }), 5.6, 1.635, -3.828, g);
  }, []);

  // --- more lived-in decor ------------------------------------------------------------------
  const bulb = (x: number, y: number, z: number, c: number) => place(sph, unlit(c), x, y, z, 0, 0, 0, 0.022, 0.028, 0.022, false, false);
  const bulbCols = [0xffe08a, 0xffb0c0, 0xb8f0ff, 0xffd0a0, 0xd8c8ff];
  const garland = (ax: number, az: number, bx: number, bz: number, y: number, sag: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, yy = y - sag * (1 - (2 * t - 1) ** 2);
      bulb(x, yy - 0.03, z, bulbCols[i % bulbCols.length]);
      if (i < n) {
        const t2 = (i + 1) / n, x2 = ax + (bx - ax) * t2, z2 = az + (bz - az) * t2, y2 = y - sag * (1 - (2 * t2 - 1) ** 2);
        const len = Math.hypot(x2 - x, y2 - yy, z2 - z);
        const m = new THREE.Mesh(cylGeo(0.003, 0.003, len, 3), ink);
        m.position.set((x + x2) / 2, (yy + y2) / 2, (z + z2) / 2);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x2 - x, y2 - yy, z2 - z).normalize());
        m.updateMatrix(); B.add(m.geometry, ink, m.matrix, false, false);
      }
    }
  };
  // bedroom: fairy lights over the headboard, posters, a pouf, a guitar, a corner plant
  garland(-4.95, 4.42, -2.65, 4.42, 1.85, 0.18, 14);
  for (const [z, c1, c2] of [[2.0, C.sky, C.sunshine], [2.9, C.coral, C.mint]] as const) {
    box(white, -1.28, 1.55, z, 0.03, 0.62, 0.46, { r: 0.01, collide: false });
    place(new THREE.PlaneGeometry(0.38, 0.54), toon(c1, { painted: false }), -1.297, 1.55, z, 0, -Math.PI / 2, 0, 1, 1, 1, false);
    place(new THREE.CircleGeometry(0.1, 18), toon(c2, { painted: false }), -1.299, 1.6, z, 0, -Math.PI / 2, 0, 1, 1, 1, false);
  }
  cyl(toon(C.sunshine), -2.95, 0.15, 1.75, 0.27, 0.3, { seg: 20 });
  place(new THREE.TorusGeometry(0.27, 0.03, 6, 22), toon(0xffb84a), -2.95, 0.3, 1.75, Math.PI / 2, 0, 0);
  {
    const gx = -1.48, gz = 4.18, tilt = 0.2;
    blob(toon(C.woodLight), gx, 0.3, gz, 0.17, 0.2, 0.06);
    blob(toon(C.woodLight), gx, 0.56, gz - 0.02, 0.13, 0.14, 0.055);
    place(new THREE.CircleGeometry(0.05, 14), ink, gx - 0.062, 0.42, gz, 0, -Math.PI / 2 + 0.05, 0, 1, 1, 1, false);
    place(bgeo(0.04, 0.62, 0.05), toon(C.wood), gx + 0.04, 0.98, gz - 0.06, tilt, 0, 0);
    box(toon(C.wood), gx + 0.05, 1.3, gz - 0.12, 0.05, 0.12, 0.07, { r: 0.01, collide: false });
    phys.box(gx, 0.45, gz, 0.1, 0.45, 0.08);
  }
  plant(-5.72, 3.55, 0.7);
  // hall: hanging plant, wall frames, bean bag, floor plant
  place(cylGeo(0.004, 0.004, 0.55, 4), ink, -0.6, 2.42, -3.4);
  cyl(toon(C.coral), -0.6, 2.05, -3.4, 0.12, 0.16, { rTop: 0.14, collide: false });
  for (const [dx, dy, dz, r] of [[0, 0.12, 0, 0.13], [0.1, 0.02, 0.06, 0.1], [-0.11, 0.0, -0.05, 0.1], [0.02, -0.12, 0.09, 0.08], [-0.04, -0.2, -0.06, 0.07]]) blob(leaf, -0.6 + dx, 2.05 + dy, -3.4 + dz, r, r, r, false);
  for (const [x, w, h, c] of [[-2.85, 0.5, 0.36, C.mint], [-3.75, 0.34, 0.46, C.pink]] as const) {
    box(white, x, 1.48, 0.91, w + 0.08, h + 0.08, 0.03, { r: 0.01, collide: false });
    place(new THREE.PlaneGeometry(w, h), toon(c, { painted: false }), x, 1.48, 0.893, 0, Math.PI, 0, 1, 1, 1, false);
    place(new THREE.CircleGeometry(Math.min(w, h) * 0.25, 16), toon(C.sunshine, { painted: false }), x + w * 0.15, 1.52, 0.892, 0, Math.PI, 0, 1, 1, 1, false);
  }
  blob(toon(C.lavender), -0.75, 0.2, -2.55, 0.36, 0.22, 0.36);
  blob(toon(0xc8b8f8), -0.82, 0.34, -2.62, 0.26, 0.12, 0.26);
  phys.cylinder(-0.75, 0.16, -2.55, 0.16, 0.34);
  plant(0.3, -4.15, 0.75);
  // kitchen: a wall shelf of jars and a rail of utensils
  box(woodL, 1.65, 1.55, -4.37, 1.3, 0.035, 0.2, { r: 0.01, collide: false });
  for (let i = 0; i < 5; i++) {
    const x = 1.15 + i * 0.25, h = 0.14 + (i % 3) * 0.04;
    cyl(toon([C.sunshine, C.coral, C.mint, C.sky, C.pink][i]), x, 1.57 + h / 2, -4.37, 0.05, h, { collide: false });
    cyl(toon(C.woodLight), x, 1.575 + h, -4.37, 0.052, 0.02, { collide: false });
  }
  place(cylGeo(0.01, 0.01, 0.72, 6), metal, 4.92, 1.42, -4.44, 0, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const x = 4.64 + i * 0.19;
    place(cylGeo(0.006, 0.006, 0.22, 4), metal, x, 1.3, -4.43);
    blob(toon([C.coral, C.mint, C.sunshine, C.sky][i]), x, 1.17, -4.43, 0.04, 0.05, 0.015);
  }
  for (const x of [2.5, 3.0, 4.1]) {
    cyl(terracotta, x, 1.2, -4.53, 0.055, 0.1, { rTop: 0.065, collide: false });
    blob(leaf, x, 1.3, -4.53, 0.07, 0.07, 0.06, false);
  }
  // entry: umbrella stand
  cyl(toon(C.teal), 5.72, 0.22, 4.15, 0.11, 0.44);
  place(cylGeo(0.008, 0.008, 0.8, 5), toon(C.coral), 5.7, 0.62, 4.13, 0.12, 0, 0.1);
  blob(toon(C.coral), 5.69, 0.72, 4.13, 0.05, 0.16, 0.05);
  // big balcony: string lights along the net, herb planter
  garland(-5.3, -6.25, 0.3, -6.25, 2.55, 0.25, 22);
  box(toon(C.terracotta), -1.0, 0.13, -6.1, 0.8, 0.26, 0.26, { r: 0.03 });
  for (let i = 0; i < 5; i++) blob(i % 2 ? leaf : leafDark, -1.3 + i * 0.15, 0.32, -6.1, 0.09, 0.12, 0.09, false);
  // bathroom: a shelf of bottles above the tub
  box(white, -0.34, 1.25, 4.41, 0.9, 0.03, 0.14, { r: 0.01, collide: false });
  for (let i = 0; i < 4; i++) cyl(toon([C.pink, C.mint, C.sky, C.sunshine][i]), -0.66 + i * 0.2, 1.33, 4.41, 0.035, 0.13 + (i % 2) * 0.05, { collide: false });

  // --- extra animated decor ------------------------------------------------------------------
  // toilet-paper ribbon (grows as the roll is unrolled)
  const paper = toon(0xffffff, { side: THREE.DoubleSide, painted: false });
  const vertical = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 1), paper);
  vertical.geometry.translate(0, -0.5, 0); vertical.position.set(1.66, 0.58, 3.55); vertical.rotation.y = Math.PI / 2; vertical.scale.y = 0.001; vertical.visible = false;
  const floorStrip = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.11, 12, 1), paper);
  floorStrip.geometry.translate(-0.5, 0, 0); floorStrip.rotation.x = -Math.PI / 2; floorStrip.position.set(1.66, 0.006, 3.55);
  floorStrip.scale.x = 0.001; floorStrip.visible = false;
  {
    const pos = floorStrip.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + Math.sin(pos.getX(i) * 9) * 0.05);
    pos.needsUpdate = true;
  }
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 16), toon(C.white));
  roll.rotation.x = Math.PI / 2; roll.position.set(1.62, 0.62, 3.55);
  for (const o of [vertical, floorStrip, roll]) { o.castShadow = true; o.receiveShadow = true; scene.add(o); }
  // soil scattered from the dug plant
  const soil = new THREE.Group(); soil.visible = false; scene.add(soil);
  for (let i = 0; i < 14; i++) {
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.02 + (i % 3) * 0.01, 0), toon(0x7a4a2e));
    const a = i * 2.4, r = 0.22 + (i % 5) * 0.06;
    s.position.set(-1.42 + Math.cos(a) * r * 0.9, 0.01, -4.0 + Math.abs(Math.sin(a)) * r);
    s.scale.y = 0.5; soil.add(s);
  }
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), unlit(0xbfe6ff));
  puddle.rotation.x = -Math.PI / 2; puddle.position.set(4.55, 0.008, -3.2); puddle.scale.set(1.3, 0.8, 1); puddle.visible = false;
  scene.add(puddle);
  const flourPoof = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), unlit(0xfffaf0));
  flourPoof.visible = false; scene.add(flourPoof);

  // --- spots -----------------------------------------------------------------------------------
  const naps: NapSpot[] = [
    { id: 'sofa', name: 'Sofa cushions', pos: V(-5.4, 0.7, -2.0), r: 0.6, warmth: 0.4, softness: 0.8, safety: 0.6, scent: 0.6 },
    { id: 'pillow', name: 'His pillow', pos: V(-3.8, 0.8, 4.1), r: 0.55, warmth: 0.5, softness: 1, safety: 0.6, scent: 1, journal: 'pillow' },
    { id: 'bed', name: 'The duvet', pos: V(-3.8, 0.75, 3.1), r: 0.8, warmth: 0.5, softness: 0.85, safety: 0.6, scent: 0.7 },
    { id: 'hoodie', name: 'His hoodie', pos: V(-2.22, 0.62, 2.5), r: 0.3, warmth: 0.65, softness: 0.85, safety: 0.6, scent: 1, journal: 'hoodie' },
    { id: 'laundry', name: 'Laundry basket', pos: V(-2.15, 0.3, 4.05), r: 0.25, dy: 0.25, warmth: 0.55, softness: 0.75, safety: 0.85, scent: 0.8, journal: 'if-it-fits' },
    { id: 'fridge', name: 'Top of the fridge', pos: V(5.64, 1.98, -4.15), r: 0.35, warmth: 0.9, softness: 0.1, safety: 0.95, scent: 0.2, journal: 'fridge-top' },
    { id: 'laptop', name: 'Warm laptop', pos: V(-1.58, 0.89, 2.45), r: 0.24, warmth: 0.95, softness: 0.2, safety: 0.5, scent: 0.6, journal: 'laptop' },
    { id: 'sink', name: 'Bathroom sink', pos: V(-0.79, 0.88, 2.0), r: 0.2, warmth: 0.05, softness: 0.2, safety: 0.85, scent: 0.2, journal: 'sink' },
    { id: 'hammock', name: 'Cat-tree hammock', pos: V(-5.38, 0.7, -3.92), r: 0.25, warmth: 0.45, softness: 0.7, safety: 0.8, scent: 0.3, journal: 'hammock' },
    { id: 'treetop', name: 'Top perch', pos: V(-5.58, 2.03, -4.1), r: 0.32, warmth: 0.45, softness: 0.6, safety: 0.95, scent: 0.3, journal: 'cat-tree-top' },
    { id: 'sill', name: 'Window sill', pos: V(-3.3, 0.48, -4.35), r: 1.6, warmth: 0.45, softness: 0.15, safety: 0.6, scent: 0 },
    { id: 'bedsill', name: 'Bedroom window sill', pos: V(-5.95, 0.62, 2.45), r: 0.7, warmth: 0.45, softness: 0.15, safety: 0.6, scent: 0 },
    { id: 'cupboard', name: 'Among the pans', pos: V(1.1, 0.2, -4.2), r: 0.3, warmth: 0.3, softness: 0.1, safety: 1, scent: 0.1, journal: 'cupboard' },
    { id: 'tub', name: 'The empty tub', pos: V(-0.34, 0.22, 4.12), r: 0.6, warmth: 0.15, softness: 0.1, safety: 0.9, scent: 0.2 },
    { id: 'hallrug', name: 'The sunny rug', pos: V(-3.6, 0.14, -1.9), r: 1.5, dy: 0.12, warmth: 0.3, softness: 0.5, safety: 0.4, scent: 0.2 },
    { id: 'pouf', name: 'Sunny pouf', pos: V(-2.95, 0.31, 1.75), r: 0.26, warmth: 0.3, softness: 0.75, safety: 0.6, scent: 0.2 },
    { id: 'beanbag', name: 'Bean bag', pos: V(-0.75, 0.34, -2.55), r: 0.3, warmth: 0.35, softness: 0.95, safety: 0.55, scent: 0.35 },
    { id: 'bathmat', name: 'Bath mat', pos: V(-0.35, 0.14, 3.35), r: 0.4, dy: 0.12, warmth: 0.25, softness: 0.6, safety: 0.6, scent: 0.3 },
    { id: 'underbed', name: 'Under the bed', pos: V(-3.8, 0.13, 3.4), r: 0.9, dy: 0.1, warmth: 0.35, softness: 0.3, safety: 1, scent: 0.5, journal: 'under-bed' },
    { id: 'bench', name: 'Balcony bench', pos: V(-3.2, 0.52, -5.95), r: 0.55, warmth: 0.5, softness: 0.1, safety: 0.6, scent: 0.1 },
    { id: 'perch', name: 'Window perch', pos: V(-3.3, 1.15, -4.3), r: 0.3, warmth: 0.7, softness: 0.7, safety: 0.8, scent: 0.2, journal: 'perch', active: () => unlocks['window-perch'].on },
    { id: 'cushions', name: 'New floor cushions', pos: V(-1.0, 0.38, -3.6), r: 0.3, warmth: 0.4, softness: 0.95, safety: 0.6, scent: 0.3, active: () => unlocks.cushions.on },
  ];
  const hides: HideSpot[] = [
    { id: 'underbed', name: 'under the bed', pos: V(-3.8, 0, 3.47), r: 0.95, maxY: 0.22 },
    { id: 'cupboard', name: 'the cupboard', pos: V(1.1, 0, -4.2), r: 0.32, maxY: 0.3, active: () => doors.cupboard1.isOpen },
    { id: 'laundry', name: 'the laundry basket', pos: V(-2.15, 0, 4.05), r: 0.2, maxY: 0.5 },
    { id: 'tub', name: 'the tub', pos: V(-0.34, 0, 4.12), r: 0.5, maxY: 0.3 },
    { id: 'fort', name: 'the box fort', pos: V(-2.65, 0, 0.55), r: 0.25, maxY: 0.3, active: () => unlocks['box-fort'].on },
  ];

  // anchors used by the game systems
  const A: Record<string, THREE.Vector3> = {
    spawn: V(4.6, 0.14, -2.6), bedSpawn: V(-3.6, 0.76, 3.0),
    bowl: V(4.95, 0, -3.45), water: V(4.55, 0, -3.3), feeder: V(3.95, 0, -3.4), fountain: V(5.62, 0, -3.45),
    frontDoor: V(3.9, 0, 4.2), outside: V(3.9, 0, 5.8), sofaFront: V(-4.85, 0, -2.0),
    sofaArmA: V(-5.48, 0.35, -3.18), sofaArmB: V(-5.48, 0.35, -0.82),
    petCam: V(-4.8, 1.58, 0.72), petCamFloor: V(-4.8, 0, 0.35), tv: V(-2.08, 0.86, -1.9),
    laptop: V(-1.58, 0.76, 2.45), fridgeFront: V(5.64, 0, -3.7), plant: V(-1.42, 0, -4.18), sink: V(-0.79, 0.74, 2.0),
    tap: V(-1.06, 1.0, 2.0), litter: V(1.38, 0, 1.62), toiletRoll: V(1.62, 0.62, 3.55), towel: V(1.2, 0.6, 1.12),
    scratchPost: V(-4.7, 0, -3.6), vacuumDock: V(5.6, 0, 0.55), stash: V(-3.8, 0, 3.47),
    neighbour: V(-10.2, 3.1, -12.6), balcony: V(-2.6, 0, -5.6), lamp: V(lampPos.x, 1.38, lampPos.z),
    cupboard1: V(1.1, 0, -3.75), cupboard2: V(1.92, 0, -3.75), cupboard3: V(2.72, 0, -3.75),
    hoodie: V(-2.22, 0.55, 2.5), tub: V(-0.34, 0.1, 4.12), dining: V(3.6, 0.77, -0.15),
  };
  const pigeonSlots = [V(-4.3, 1.0, -6.36), V(-3.6, 1.0, -6.36), V(-2.8, 1.0, -6.36), V(-1.3, 1.0, -6.36)];

  // bake
  B.build(statics);
  statics.updateMatrixWorld(true);
  statics.traverse((o) => { o.matrixAutoUpdate = false; });
  lampShade.matrixAutoUpdate = true; petCamLed.matrixAutoUpdate = true; drip.matrixAutoUpdate = true; lscreen.matrixAutoUpdate = true;
  for (const c of clocks) { c.hour.matrixAutoUpdate = true; c.minute.matrixAutoUpdate = true; }

  return {
    clocks, lamp: { pos: A.lamp, shade: lampShade }, floorZones, naps, hides, doors, unlocks, A, pigeonSlots, petCamLed,
    laptop: { canvas: lc, ctx: lctx, tex: ltex }, drip, ribbon: { vertical, floor: floorStrip, roll }, soil, puddle, flourPoof,
    decor: {}, statics,
  };
}

/** Turn a "he bought it" item on or off (creates/removes its colliders). */
export function setUnlocked(phys: Physics, u: Unlockable, on: boolean) {
  if (u.on === on) return;
  u.on = on; u.group.visible = on;
  if (on) u.made = u.colliders.map((f) => f());
  else { for (const c of u.made) phys.world.removeCollider(c, false); u.made = []; }
}

/** Animate doors toward their targets; colliders follow open/closed state. */
export function updateDoors(phys: Physics, flat: Flat, dt: number) {
  for (const d of Object.values(flat.doors)) {
    d.angle = THREE.MathUtils.damp(d.angle, d.target, 6, dt);
    d.pivot.rotation.y = d.angle;
    const open = Math.abs(d.target) > 0.01;
    if (open && d.collider) { phys.world.removeCollider(d.collider, false); d.collider = null; }
    if (!open && !d.collider && Math.abs(d.angle) < 0.05) d.collider = d.makeCollider();
    d.isOpen = open;
  }
}
