// Knockable, carryable and breakable things. Every prop remembers its home and is tidied
// back overnight, so the next day always starts fresh.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Physics, Prop, PropOpts } from '../physics';
import { PALETTE as C, toon } from '../render/materials';
import type { Flat } from './flat';

const rb = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999);

export interface Props {
  byId: (id: string) => Prop | undefined;
  makeBox: (x: number, z: number, yaw: number, id: string, temporary?: boolean, size?: [number, number, number], tint?: number) => Prop;
  spawnSmall: (what: 'hair-tie' | 'treat' | 'kibble' | 'mouse' | 'cap', at: THREE.Vector3, impulse?: THREE.Vector3) => Prop;
  shatter: (p: Prop) => void;
}

export function buildProps(scene: THREE.Scene, phys: Physics, flat: Flat): Props {
  const R = phys.R;
  const add = (o: THREE.Object3D, opts: PropOpts) => {
    o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    scene.add(o);
    return phys.addProp(o, opts);
  };
  const mesh = (geo: THREE.BufferGeometry, hex: number, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(geo, toon(hex)); m.position.set(x, y, z); m.rotation.y = ry; return m;
  };

  // --- hall -------------------------------------------------------------------------------
  // TV remote on the sofa: step on it and the TV turns on
  const remote = new THREE.Group();
  remote.add(new THREE.Mesh(rb(0.05, 0.022, 0.16, 0.008), toon(0x3a3446)));
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), toon(i ? C.sky : C.coral, { painted: false })); b.position.set(0, 0.012, 0.04 - i * 0.03); remote.add(b); }
  remote.position.set(-5.3, 0.575, -1.3); remote.rotation.y = 0.4;
  add(remote, { id: 'remote', mass: 0.12, kind: 'hard', carryable: true, colliders: [R.ColliderDesc.cuboid(0.025, 0.011, 0.08)] });

  // a pen by the sofa (rolls under it: dig after it to find a lost toy)
  const pen = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), C.sky, -4.85, 0.009, -1.1);
  pen.rotation.set(0, 0.3, Math.PI / 2);
  add(pen, { id: 'pen', mass: 0.02, kind: 'hard', colliders: [R.ColliderDesc.cylinder(0.07, 0.008)] });

  // toys around the cat tree
  const mouse = mesh(new THREE.SphereGeometry(0.035, 12, 8), 0xc9c3d6, -4.35, 0.03, -3.95);
  mouse.scale.set(1, 0.8, 1.6);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.08, 4), toon(C.pink)); tail.rotation.x = Math.PI / 2; tail.position.z = -0.07; mouse.add(tail);
  add(mouse, { id: 'toy-mouse', mass: 0.03, kind: 'soft', carryable: true, colliders: [R.ColliderDesc.cuboid(0.035, 0.028, 0.055)] });
  add(mesh(new THREE.IcosahedronGeometry(0.04, 1), C.berry, -4.1, 0.05, -3.7), { id: 'ball', mass: 0.02, kind: 'paper', shape: 'ball', carryable: true });
  const fish = mesh(new THREE.CapsuleGeometry(0.035, 0.16, 4, 8), C.sky, -4.9, 0.04, -3.4);
  fish.rotation.set(Math.PI / 2, 0, 0.6);
  add(fish, { id: 'kicker', mass: 0.08, kind: 'soft', colliders: [R.ColliderDesc.capsule(0.08, 0.035)] });
  const wand = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.6, 6), toon(C.woodLight)); stick.rotation.z = Math.PI / 2; wand.add(stick);
  const feather = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 6), toon(C.pink)); feather.rotation.z = -Math.PI / 2; feather.position.x = 0.36; wand.add(feather);
  wand.position.set(-3.0, 0.012, -2.7); wand.rotation.y = 0.5;
  add(wand, { id: 'wand', mass: 0.05, kind: 'soft', colliders: [R.ColliderDesc.cuboid(0.36, 0.01, 0.02).setTranslation(0.06, 0, 0)] });

  // books on two shelves, standing up
  const bookCols = [C.coral, C.sky, C.sunshine, C.mint, C.pink, C.teal, C.lavender];
  for (const [shelfY, row] of [[0.4, 0], [0.78, 1]] as const) {
    let x = -5.6;
    for (let i = 0; i < 8; i++) {
      const h = 0.19 + ((i * 37 + row * 11) % 7) * 0.012;
      const w = 0.04 + ((i * 13 + row) % 3) * 0.008;
      const b = mesh(rb(w, h, 0.16, 0.006), bookCols[(i + row * 3) % bookCols.length], x + w / 2, shelfY + h / 2 + 0.003, 0.72);
      add(b, { id: `book${row}-${i}`, mass: 0.3, kind: 'paper' });
      x += w + 0.006;
      if (i === 5) x += 0.18; // a gap: perfect for a cat
    }
  }
  // vase + photo frame on top of the bookshelf
  add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.2, 14), C.mint, -5.5, 1.62, 0.74), { id: 'vase', mass: 0.4, kind: 'glass', shape: 'cylinder', breakable: true });
  const frame = mesh(rb(0.16, 0.2, 0.04, 0.01), C.sunshine, -5.15, 1.62, 0.78); frame.rotation.x = -0.12;
  add(frame, { id: 'frame', mass: 0.25, kind: 'hard' });
  // pizza boxes: Day 1 bachelor flat
  for (let i = 0; i < 2; i++) {
    add(mesh(rb(0.4, 0.044, 0.4, 0.008), 0xf6d8a0, -4.3 + i * 0.02, 0.024 + i * 0.046, -0.45, i * 0.25), { id: `pizza${i}`, mass: 0.25, kind: 'paper' });
  }
  // coffee table: a magazine and a coaster
  add(mesh(rb(0.22, 0.01, 0.3, 0.003), C.sky, -4.0, 0.455, -2.0, 0.3), { id: 'magazine', mass: 0.1, kind: 'paper' });
  add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.008, 12), C.coral, -3.55, 0.454, -1.75), { id: 'coaster', mass: 0.03, kind: 'hard', shape: 'cylinder' });

  // --- kitchen --------------------------------------------------------------------------------
  const flour = mesh(rb(0.17, 0.26, 0.1, 0.02), 0xfff6e0, 2.0, 1.05, -4.28);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.08), toon(C.coral, { painted: false })); label.position.set(0, 0.02, 0.051); flour.add(label);
  add(flour, { id: 'flour', mass: 0.5, kind: 'paper' });
  for (let i = 0; i < 3; i++) add(mesh(new THREE.IcosahedronGeometry(0.04, 1), i === 1 ? C.sunshine : C.berry, 4.3 + (i % 2) * 0.06, 0.96, -4.25 + i * 0.07), { id: `apple${i}`, mass: 0.15, kind: 'soft', shape: 'ball' });
  add(mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 14), 0xbfeeff, 2.7, 0.98, -4.05), { id: 'glass', mass: 0.2, kind: 'glass', shape: 'cylinder', breakable: true });
  add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 16), C.white, 4.9, 1.04, -4.3), { id: 'towelroll', mass: 0.2, kind: 'paper', shape: 'cylinder' });
  const water = new THREE.Group();
  water.add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.06, 18), toon(C.sky)));
  const wsurf = new THREE.Mesh(new THREE.CircleGeometry(0.095, 18), toon(0xbfeeff, { painted: false })); wsurf.rotation.x = -Math.PI / 2; wsurf.position.y = 0.025; water.add(wsurf);
  water.position.set(4.55, 0.031, -3.3);
  add(water, { id: 'water', mass: 0.3, kind: 'hard', colliders: [R.ColliderDesc.cylinder(0.03, 0.11)] });
  add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 10), C.coral, 2.4, 0.004, -2.1), { id: 'cap', mass: 0.01, kind: 'hard', shape: 'cylinder', carryable: true });

  // --- dining ---------------------------------------------------------------------------------
  const mug = new THREE.Group();
  mug.add(new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.04, 0.11, 18), toon(C.white)));
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.008, 6, 14, Math.PI), toon(C.white)); handle.position.x = 0.043; handle.rotation.z = -Math.PI / 2; mug.add(handle);
  const heart = new THREE.Mesh(new THREE.CircleGeometry(0.017, 12), toon(C.berry, { painted: false })); heart.position.set(0, 0.005, 0.0435); mug.add(heart);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.038, 14), toon(0x7a4a2e, { painted: false })); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.03; mug.add(coffee);
  mug.position.set(3.03, 0.82, -0.5); mug.rotation.y = 0.6;
  add(mug, { id: 'mug', mass: 0.3, kind: 'glass', breakable: true, colliders: [R.ColliderDesc.cylinder(0.055, 0.043)] });
  add(mesh(rb(0.26, 0.012, 0.2, 0.004), C.mint, 3.9, 0.772, 0.0, 0.2), { id: 'placemat', mass: 0.05, kind: 'paper' });

  // --- bathroom --------------------------------------------------------------------------------
  const towel = mesh(rb(0.45, 0.55, 0.03, 0.012), C.sunshine, 1.2, 0.6, 1.14);
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.06), toon(C.coral, { painted: false })); stripe.position.set(0, -0.18, 0.016); towel.add(stripe);
  add(towel, { id: 'towel', mass: 0.25, kind: 'soft', pinned: true });
  add(mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.09, 12), C.pink, -0.68, 0.915, 1.67), { id: 'cup', mass: 0.1, kind: 'glass', shape: 'cylinder', breakable: true });
  add(mesh(rb(0.06, 0.16, 0.05, 0.02), C.teal, 0.32, 0.64, 3.76), { id: 'shampoo', mass: 0.2, kind: 'hard' });

  // --- bedroom ---------------------------------------------------------------------------------
  for (const [i, z] of [[0, 2.35], [1, 2.85]] as const) {
    const s = mesh(rb(0.07, 0.2, 0.025, 0.012), i ? C.coral : C.sky, -6.95 - i * 0.0, 0.81, z);
    add(s, { id: `sock${i + 1}`, mass: 0.04, kind: 'soft', pinned: true, carryable: true });
  }
  add(mesh(rb(0.07, 0.025, 0.18, 0.012), C.mint, -2.1, 0.24, 4.0, 0.7), { id: 'sock3', mass: 0.04, kind: 'soft', carryable: true });
  add(mesh(rb(0.12, 0.03, 0.17, 0.006), C.berry, -5.1, 0.515, 4.05, 0.4), { id: 'novel', mass: 0.2, kind: 'paper' });
  const pcup = new THREE.Group();
  pcup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12), toon(C.sunshine)));
  for (const [dx, c] of [[-0.01, C.coral], [0.012, C.sky]] as const) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 6), toon(c)); p.position.set(dx, 0.05, 0); p.rotation.z = dx * 8; pcup.add(p); }
  pcup.position.set(-1.65, 0.79, 3.0);
  add(pcup, { id: 'pencils', mass: 0.15, kind: 'hard', colliders: [R.ColliderDesc.cylinder(0.045, 0.035)] });

  // --- boxes and bags: "if it fits" -------------------------------------------------------------
  const makeBox = (x: number, z: number, yaw: number, id: string, temporary = false, size: [number, number, number] = [0.52, 0.34, 0.4], tint: number = C.kraft) => {
    const kraft = toon(tint);
    const g = new THREE.Group();
    const [bw, bh, bd] = size, t = 0.012;
    const panels: [number, number, number, number, number, number][] = [
      [0, t / 2, 0, bw, t, bd], [-(bw - t) / 2, bh / 2, 0, t, bh, bd], [(bw - t) / 2, bh / 2, 0, t, bh, bd],
      [0, bh / 2, -(bd - t) / 2, bw, bh, t], [0, bh / 2, (bd - t) / 2, bw, bh, t],
    ];
    const cols = [];
    for (const [px, py, pz, w, h, d] of panels) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), kraft); m.position.set(px, py, pz); g.add(m);
      cols.push(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(px, py, pz));
    }
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.008, bd), kraft);
      f.position.set(s * (bw / 2 + 0.07), bh + 0.05, 0); f.rotation.z = s * 0.6; g.add(f);
    }
    const tape = new THREE.Mesh(new THREE.PlaneGeometry(0.05, bh), toon(0xd8a060, { painted: false })); tape.position.set(0, bh / 2, bd / 2 + 0.002); g.add(tape);
    g.position.set(x, 0, z); g.rotation.y = yaw;
    const p = add(g, { id, mass: 0.6, kind: 'paper', colliders: cols, temporary });
    const follow = () => g.position;
    flat.hides.push({ id, name: 'the box', pos: g.position, r: Math.min(bw, bd) / 2 - 0.04, maxY: bh, follow, active: () => p.mesh.parent !== null });
    flat.naps.push({ id, name: 'Cardboard box', pos: g.position, r: Math.min(bw, bd) / 2, dy: 0.25, warmth: 0.45, softness: 0.25, safety: 1, scent: 0.1, journal: 'if-it-fits', follow: () => new THREE.Vector3(g.position.x, 0.14, g.position.z), active: () => p.mesh.parent !== null });
    return p;
  };
  makeBox(-2.9, -3.55, 0.35, 'box');
  // crinkly paper bag in the kitchen: open at one end, slides on the tiles
  {
    const g = new THREE.Group();
    const paper = toon(0xd9a86a);
    const bw = 0.3, bh = 0.36, bd = 0.42, t = 0.01;
    const panels: [number, number, number, number, number, number][] = [
      [0, t / 2, 0, bw, t, bd], [-(bw - t) / 2, bh / 2, 0, t, bh, bd], [(bw - t) / 2, bh / 2, 0, t, bh, bd],
      [0, bh - t / 2, 0, bw, t, bd], [0, bh / 2, -(bd - t) / 2, bw, bh, t],
    ];
    const cols = [];
    for (const [px, py, pz, w, h, d] of panels) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paper); m.position.set(px, py, pz); g.add(m);
      cols.push(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(px, py, pz));
    }
    g.position.set(1.15, 0, -2.75); g.rotation.y = -0.4;
    const p = add(g, { id: 'bag', mass: 0.15, kind: 'paper', colliders: cols, friction: 0.15 });
    flat.hides.push({ id: 'bag', name: 'the paper bag', pos: g.position, r: 0.13, maxY: bh, follow: () => g.position, active: () => !p.broken });
  }
  // a soft spot wherever the towel lands
  const towelProp = phys.byId('towel')!;
  flat.naps.push({ id: 'towel', name: 'Fallen towel', pos: towelProp.mesh.position, r: 0.32, dy: 0.2, warmth: 0.35, softness: 0.85, safety: 0.5, scent: 0.6, journal: 'towel', follow: () => towelProp.mesh.position, active: () => !towelProp.pinned && towelProp.mesh.position.y < 0.2 });

  // --- spawning & shattering ---------------------------------------------------------------------
  const spawnSmall: Props['spawnSmall'] = (what, at, impulse) => {
    let m: THREE.Mesh, opts: PropOpts;
    if (what === 'hair-tie') { m = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 6, 14), toon(C.berry)); m.rotation.x = Math.PI / 2; opts = { mass: 0.01, kind: 'soft', carryable: true, temporary: true, colliders: [R.ColliderDesc.cylinder(0.007, 0.028)] }; }
    else if (what === 'treat') { m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.022, 0), toon(0xc9703a)); opts = { mass: 0.01, kind: 'soft', temporary: true, shape: 'ball' }; }
    else if (what === 'kibble') { m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.012, 0), toon(0xb86a34)); opts = { mass: 0.005, kind: 'soft', temporary: true, shape: 'ball' }; }
    else if (what === 'cap') { m = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 10), toon(C.sky)); opts = { mass: 0.01, kind: 'hard', temporary: true, carryable: true, shape: 'cylinder' }; }
    else { m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), toon(0xa9d8b8)); m.scale.set(1, 0.8, 1.6); opts = { mass: 0.03, kind: 'soft', temporary: true, carryable: true, colliders: [R.ColliderDesc.cuboid(0.035, 0.028, 0.055)] }; }
    m.position.copy(at);
    const p = add(m, { ...opts, id: `${what}-${Math.random().toString(36).slice(2, 7)}` });
    if (impulse) p.body.applyImpulse(impulse, true);
    return p;
  };

  const shardGeo = new THREE.TetrahedronGeometry(0.03, 0);
  const shatter = (p: Prop) => {
    if (p.broken) return;
    p.broken = true;
    const t = p.body.translation();
    p.body.setEnabled(false);
    p.mesh.visible = false;
    let hex = 0xffffff;
    p.mesh.traverse((o) => { const mm = (o as THREE.Mesh).material as any; if (mm?.colorNode?.value instanceof THREE.Color && hex === 0xffffff) hex = mm.colorNode.value.getHex(); });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(shardGeo, toon(i % 2 ? C.white : 0xffd6e0));
      s.position.set(t.x + (Math.random() - 0.5) * 0.06, Math.max(0.03, t.y), t.z + (Math.random() - 0.5) * 0.06);
      s.scale.setScalar(0.5 + Math.random() * 0.7);
      const sp = add(s, { id: `shard-${p.id}-${i}`, mass: 0.01, kind: 'glass', temporary: true, shape: 'box' });
      sp.body.applyImpulse({ x: (Math.random() - 0.5) * 0.02, y: 0.01 + Math.random() * 0.01, z: (Math.random() - 0.5) * 0.02 }, true);
    }
  };

  return { byId: (id) => phys.byId(id), makeBox, spawnSmall, shatter };
}
