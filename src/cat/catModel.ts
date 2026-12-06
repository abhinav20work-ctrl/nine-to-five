// Procedural toon cat: chunky shapes, blush cheeks, animated legs/tail/ears, six coats.
import * as THREE from 'three/webgpu';
import { PALETTE as C, catMaterial, toon } from '../render/materials';

export type Pose =
  | 'idle' | 'trot' | 'creep' | 'zoom' | 'wiggle' | 'air' | 'loaf' | 'nap'
  | 'sit' | 'knead' | 'groom' | 'scratch' | 'stretch' | 'dig' | 'eat' | 'climb' | 'hide' | 'chatter' | 'blink' | 'startle';

export interface Coat {
  id: string; name: string;
  base: number; stripe: number | null; chest: number; paw: number; muzzle: number; eye: number;
  patches?: { color: number; at: [number, number, number]; s: [number, number, number]; head?: boolean }[];
}
export const COATS: Coat[] = [
  { id: 'ginger', name: 'Ginger', base: C.tangerine, stripe: 0xe6682c, chest: C.cream, paw: C.cream, muzzle: C.cream, eye: 0x2a1612 },
  { id: 'tabby', name: 'Tabby', base: 0xb89c82, stripe: 0x6e5444, chest: 0xf4e8d8, paw: 0xf4e8d8, muzzle: 0xf4e8d8, eye: 0x2a1612 },
  { id: 'black', name: 'Black', base: 0x3c3444, stripe: null, chest: 0x3c3444, paw: 0x3c3444, muzzle: 0x4c4456, eye: 0xf2c84a },
  { id: 'tuxedo', name: 'Tuxedo', base: 0x383240, stripe: null, chest: C.cream, paw: C.cream, muzzle: C.cream, eye: 0xb8e05a },
  {
    id: 'calico', name: 'Calico', base: 0xfff4ea, stripe: null, chest: C.cream, paw: C.cream, muzzle: C.cream, eye: 0x2a1612,
    patches: [
      { color: C.tangerine, at: [0.06, 0.05, -0.08], s: [0.08, 0.07, 0.11] },
      { color: 0x4a3c3c, at: [-0.06, 0.06, 0.03], s: [0.07, 0.06, 0.09] },
      { color: C.tangerine, at: [-0.04, 0.05, 0.0], s: [0.06, 0.05, 0.05], head: true },
      { color: 0x4a3c3c, at: [0.05, 0.05, -0.01], s: [0.05, 0.045, 0.05], head: true },
    ],
  },
  {
    id: 'indie', name: 'Indie street cat', base: 0xdcb88c, stripe: 0xb88c60, chest: 0xf8ead6, paw: 0xf8ead6, muzzle: 0xf8ead6, eye: 0x2a1612,
    patches: [{ color: 0x9a6a46, at: [0.0, 0.07, -0.1], s: [0.09, 0.05, 0.1] }],
  },
];

const R = 0.13; // collider radius; model origin is the collider centre

export class CatModel {
  root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private muzzle!: THREE.Mesh;
  private ears: THREE.Object3D[] = [];
  private eyesOpen: THREE.Object3D[] = [];
  private eyesClosed: THREE.Object3D[] = [];
  private legs: THREE.Group[] = [];
  private tail: THREE.Group[] = [];
  private collar: THREE.Group;
  bell: THREE.Mesh;
  private phase = 0;
  private swatT = 0;
  private blinkT = 2;
  private squash = 0;
  private actT = 0;
  readonly mouth = new THREE.Object3D();

  constructor(public coat: Coat = COATS[0], opts: { shared?: boolean } = {}) {
    const mat = (hex: number, painted = true) => (opts.shared ? toon(hex, { painted }) : catMaterial(hex, { painted }));
    const base = mat(coat.base), chestM = mat(coat.chest), pawM = mat(coat.paw), muzzleM = mat(coat.muzzle);
    const pink = toon(0xffa0aa, { painted: false }), eyeM = toon(coat.eye, { painted: false });
    const stripe = coat.stripe !== null ? mat(coat.stripe) : null;
    const sph = (r: number, ws = 18, hs = 12) => new THREE.SphereGeometry(r, ws, hs);

    this.root.add(this.body);
    const torso = new THREE.Mesh(sph(1), base);
    torso.scale.set(0.12, 0.105, 0.2); torso.position.set(0, 0.0, -0.02);
    this.body.add(torso);
    if (stripe) {
      // saddle stripes: half-rings over the back, sized to the torso's cross-section
      for (let i = 0; i < 4; i++) {
        const z = -0.15 + i * 0.07;
        const k = Math.sqrt(Math.max(0.15, 1 - ((z + 0.02) / 0.2) ** 2));
        const s = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.011, 6, 18, Math.PI * 0.62), stripe);
        s.rotation.z = Math.PI * 0.19;
        s.scale.set(1.205 * k, 1.06 * k, 1.4);
        s.position.set(0, 0.0, z);
        this.body.add(s);
      }
    }
    // cream bib: a flattened patch on the chest, tucked into the torso
    const chest = new THREE.Mesh(sph(1), chestM);
    chest.scale.set(0.072, 0.08, 0.05); chest.position.set(0, -0.02, 0.15);
    this.body.add(chest);
    // soft belly line underneath
    const belly = new THREE.Mesh(sph(1), chestM);
    belly.scale.set(0.085, 0.05, 0.15); belly.position.set(0, -0.06, -0.01);
    this.body.add(belly);
    // haunches give the silhouette a sitting-cat shape instead of a sausage
    for (const sx of [-1, 1]) {
      const h = new THREE.Mesh(sph(1), base);
      h.scale.set(0.055, 0.075, 0.085); h.position.set(sx * 0.07, -0.01, -0.12);
      this.body.add(h);
    }

    this.head.position.set(0, 0.1, 0.17);
    this.body.add(this.head);
    const skull = new THREE.Mesh(sph(1, 22, 16), base);
    skull.scale.set(0.1, 0.088, 0.09);
    this.head.add(skull);
    this.muzzle = new THREE.Mesh(sph(1), muzzleM);
    this.muzzle.scale.set(0.045, 0.032, 0.03); this.muzzle.position.set(0, -0.028, 0.072);
    this.head.add(this.muzzle);
    const nose = new THREE.Mesh(sph(0.011, 8, 6), pink); nose.position.set(0, -0.012, 0.1);
    this.head.add(nose);
    for (const p of coat.patches ?? []) {
      const m = new THREE.Mesh(sph(1, 12, 8), mat(p.color)); m.scale.set(...p.s); m.position.set(...p.at);
      (p.head ? this.head : this.body).add(m);
    }
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(s * 0.055, 0.07, -0.005); ear.rotation.z = -s * 0.32;
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.075, 4), base); outer.position.y = 0.03; outer.rotation.y = Math.PI / 4;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 4), pink); inner.position.set(0, 0.025, 0.012); inner.rotation.y = Math.PI / 4;
      ear.add(outer, inner); this.head.add(ear); this.ears.push(ear);
      const eye = new THREE.Mesh(sph(0.014, 10, 8), eyeM); eye.position.set(s * 0.042, 0.012, 0.08); eye.scale.set(1, 1.25, 0.6);
      const pupil = new THREE.Mesh(sph(0.008, 8, 6), toon(0x1a0e0c, { painted: false })); pupil.position.set(0, 0, 0.006); pupil.scale.set(0.6, 1.2, 1);
      if (coat.eye !== 0x2a1612) eye.add(pupil);
      const shine = new THREE.Mesh(sph(0.0045, 6, 4), toon(0xffffff, { painted: false })); shine.position.set(0.004, 0.006, 0.01);
      eye.add(shine);
      this.head.add(eye); this.eyesOpen.push(eye);
      const closed = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0035, 4, 10, Math.PI), toon(0x2a1612, { painted: false }));
      closed.position.set(s * 0.042, 0.012, 0.083); closed.rotation.z = Math.PI; closed.visible = false;
      this.head.add(closed); this.eyesClosed.push(closed);
      const blush = new THREE.Mesh(sph(0.016, 8, 6), pink); blush.position.set(s * 0.068, -0.018, 0.064); blush.scale.set(1, 0.7, 0.4);
      this.head.add(blush);
    }
    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(sph(1, 12, 8), base);
      cheek.scale.set(0.04, 0.035, 0.04); cheek.position.set(sx * 0.07, -0.03, 0.03);
      this.head.add(cheek);
      const wm = toon(0xfff8ee, { painted: false });
      for (let w = 0; w < 2; w++) {
        const whisk = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.085, 3), wm);
        whisk.rotation.set(0, 0, Math.PI / 2 + sx * (w ? -0.12 : 0.08));
        whisk.position.set(sx * 0.075, -0.028 - w * 0.008, 0.08);
        this.head.add(whisk);
      }
    }
    if (stripe) {
      // the classic "M" on the forehead
      for (const [x, ry] of [[-0.03, 0.18], [0, 0], [0.03, -0.18]] as const) {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.03, 2, 6), stripe);
        f.position.set(x, 0.055, 0.065); f.rotation.set(-0.6, ry, 0);
        this.head.add(f);
      }
    }
    this.mouth.position.set(0, -0.045, 0.1);
    this.head.add(this.mouth);

    // collar + bell (gifts from him over time)
    this.collar = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.011, 6, 18), toon(C.coral));
    band.rotation.x = Math.PI / 2 - 0.5; this.collar.add(band);
    this.bell = new THREE.Mesh(sph(0.016, 10, 8), toon(C.sunshine)); this.bell.position.set(0, -0.05, 0.035); this.collar.add(this.bell);
    this.collar.position.set(0, 0.05, 0.15); this.collar.visible = false; this.bell.visible = false;
    this.body.add(this.collar);

    const hips: [number, number][] = [[-0.06, 0.12], [0.06, 0.12], [-0.06, -0.12], [0.06, -0.12]];
    for (const [x, z] of hips) {
      const hip = new THREE.Group(); hip.position.set(x, -0.03, z);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.06, 3, 8), base); leg.position.y = -0.045;
      const paw = new THREE.Mesh(sph(1, 10, 8), pawM); paw.scale.set(0.03, 0.022, 0.036); paw.position.set(0, -0.085, 0.008);
      hip.add(leg, paw); this.body.add(hip); this.legs.push(hip);
    }

    let parent: THREE.Object3D = this.body;
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      g.position.set(0, i === 0 ? 0.03 : 0, i === 0 ? -0.2 : -0.042);
      const m = new THREE.Mesh(sph(0.026 - i * 0.0015, 10, 8), stripe && i % 2 ? stripe : i === 6 && coat.id === 'tuxedo' ? chestM : base);
      m.scale.set(1, 1, 1.4);
      g.add(m); parent.add(g); this.tail.push(g); parent = g;
    }

    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  setGifts(collar: boolean, bell: boolean) { this.collar.visible = collar; this.bell.visible = collar && bell; }
  swat() { this.swatT = 0.28; }
  land(impact: number) { this.squash = Math.min(0.25, impact * 0.05); }
  mouthWorld(out: THREE.Vector3) { return this.mouth.getWorldPosition(out); }

  /** speed in m/s (horizontal), wiggle 0..1 charge, turn = yaw rate (rad/s). */
  update(dt: number, pose: Pose, speed: number, wiggle: number, turn: number, time: number) {
    const b = this.body, damp = THREE.MathUtils.damp;
    this.actT += dt;
    const sleeping = pose === 'nap';
    const loaf = pose === 'loaf' || sleeping || pose === 'hide';
    const sitting = pose === 'sit' || pose === 'groom' || pose === 'chatter' || pose === 'blink' || pose === 'knead';
    const stride = pose === 'zoom' ? 13 : pose === 'creep' ? 5 : pose === 'climb' ? 8 : 9;
    if ((speed > 0.05 && pose !== 'air') || pose === 'climb') this.phase += dt * stride * Math.min(1.6, 0.6 + Math.max(speed, 0.8) * 0.5);

    // body height, pitch (negative = chest up) and lean
    let crouch = 0, pitch = 0;
    switch (pose) {
      case 'creep': crouch = -0.045; break;
      case 'wiggle': crouch = -0.03 - wiggle * 0.02; pitch = 0.12; break;
      case 'loaf': case 'nap': crouch = -0.07; break;
      case 'hide': crouch = -0.075; break;
      case 'sit': case 'groom': case 'chatter': case 'blink': crouch = 0.01; pitch = -0.55; break;
      case 'knead': crouch = -0.01; pitch = -0.3; break;
      case 'scratch': crouch = 0.07; pitch = -1.15; break;
      case 'stretch': crouch = -0.02; pitch = 0.32; break;
      case 'dig': crouch = -0.01; pitch = 0.18; break;
      case 'eat': crouch = -0.02; pitch = 0.16; break;
      case 'climb': crouch = 0.05; pitch = -1.3; break;
      case 'air': pitch = -0.15; break;
      case 'startle': crouch = 0.03; break;
    }
    const moving = pose === 'trot' || pose === 'zoom' || pose === 'creep';
    const bob = moving && speed > 0.05 ? Math.abs(Math.sin(this.phase)) * (pose === 'zoom' ? 0.025 : 0.012) : 0;
    const breathe = Math.sin(time * (sleeping ? 2.2 : 3.4)) * (sleeping ? 0.006 : 0.003);
    b.position.y = damp(b.position.y, crouch + bob, 14, dt) + breathe;
    this.squash = damp(this.squash, 0, 10, dt);
    const stretch = pose === 'zoom' ? 0.08 : pose === 'air' ? 0.06 : pose === 'stretch' ? 0.12 : 0;
    const arch = pose === 'startle' ? 0.14 : 0;
    b.scale.set(1 + this.squash * 0.6, 1 - this.squash + arch, 1 + stretch + this.squash * 0.3);
    b.rotation.z = damp(b.rotation.z, -turn * 0.05 * Math.min(speed, 4), 8, dt);
    b.rotation.x = damp(b.rotation.x, pitch, 10, dt);
    b.rotation.y = pose === 'wiggle' ? Math.sin(time * (10 + wiggle * 14)) * 0.07 * (0.4 + wiggle) : damp(b.rotation.y, 0, 12, dt);

    // legs
    this.legs.forEach((hip, i) => {
      const front = i < 2;
      const side = i % 2 === 0 ? 0 : Math.PI;
      let target = 0, fold = 1;
      if (loaf) { target = front ? -1.3 : 1.2; fold = 0.55; }
      else if (pose === 'air') target = front ? -0.7 : 0.8;
      else if (sitting) {
        target = front ? 0.5 : 1.5; fold = front ? 1 : 0.55;
        if (pose === 'knead' && front) target = 0.1 + Math.max(0, Math.sin(time * 7 + i * Math.PI)) * -0.55;
        if (pose === 'groom' && i === 1) target = -1.2 + Math.sin(time * 9) * 0.25;
      } else if (pose === 'scratch') target = front ? -1.6 + Math.sin(time * 11 + i * Math.PI) * 0.35 : 1.0;
      else if (pose === 'stretch') { target = front ? -1.15 : 0.25; }
      else if (pose === 'dig') target = front ? -0.5 + Math.sin(time * 15 + i * Math.PI) * 0.5 : 0.3;
      else if (pose === 'eat') target = front ? -0.15 : 0.15;
      else if (pose === 'climb') target = Math.sin(this.phase + i * Math.PI * 0.5) * 0.6 + (front ? -0.9 : 0.6);
      else if (speed > 0.05) {
        const gallop = pose === 'zoom';
        const ph = this.phase + (gallop ? (front ? 0 : Math.PI * 0.6) : side + (front ? 0 : Math.PI / 2));
        target = Math.sin(ph) * (gallop ? 0.85 : pose === 'creep' ? 0.35 : 0.55);
      }
      if (i === 1 && this.swatT > 0) target = -1.9 + Math.sin(this.swatT * 22) * 0.4;
      hip.rotation.x = damp(hip.rotation.x, target, i === 1 && this.swatT > 0 ? 40 : 16, dt);
      hip.scale.y = damp(hip.scale.y, fold, 10, dt);
    });
    this.swatT = Math.max(0, this.swatT - dt);

    // head
    let hy = THREE.MathUtils.clamp(turn * 0.15, -0.5, 0.5), hp = 0;
    if (sleeping) hp = 0.35;
    else if (pose === 'creep') hp = 0.15;
    else if (pose === 'wiggle') hp = 0.1;
    else if (sitting) hp = 0.45;
    else if (pose === 'scratch' || pose === 'climb') hp = 0.9;
    else if (pose === 'stretch') hp = -0.35;
    else if (pose === 'eat') hp = 0.75 + Math.sin(time * 9) * 0.08;
    else if (pose === 'dig') hp = 0.5;
    if (pose === 'groom') { hy = 0.7; hp = 0.7 + Math.sin(time * 9) * 0.1; }
    if (pose === 'chatter') { hp = 0.05; hy = Math.sin(time * 31) * 0.04; }
    this.head.rotation.y = damp(this.head.rotation.y, hy, pose === 'chatter' ? 40 : 6, dt);
    this.head.rotation.x = damp(this.head.rotation.x, hp, 6, dt);
    this.head.position.y = damp(this.head.position.y, sleeping ? 0.06 : 0.1, 6, dt);
    this.muzzle.scale.y = pose === 'chatter' ? 0.032 + Math.abs(Math.sin(time * 28)) * 0.012 : 0.032;
    this.ears.forEach((e, i) => {
      const s = i === 0 ? -1 : 1;
      const flat = pose === 'creep' || pose === 'zoom' || pose === 'startle' ? 0.5 : pose === 'hide' ? -0.1 : 0;
      const twitch = (pose === 'idle' || pose === 'sit') && Math.sin(time * 0.7 + i * 2) > 0.985 ? 0.4 : 0;
      e.rotation.z = damp(e.rotation.z, -s * (0.32 + flat + twitch), 18, dt);
    });
    this.blinkT -= dt;
    const blink = this.blinkT < 0.12;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 3;
    const closed = sleeping || pose === 'blink' || pose === 'knead' || (pose === 'loaf' && Math.sin(time * 0.5) > 0.3) || (blink && pose !== 'hide');
    this.eyesOpen.forEach((e) => (e.visible = !closed));
    this.eyesClosed.forEach((e) => (e.visible = closed));

    // tail
    const lift = pose === 'zoom' ? 0.05 : pose === 'trot' ? -0.55 : pose === 'creep' ? 0.15 : pose === 'startle' || pose === 'stretch' ? -0.9 : loaf || sitting ? 0.25 : -0.3;
    const puff = pose === 'startle' ? 1.6 : 1;
    this.tail.forEach((g, i) => {
      const k = i / this.tail.length;
      const sway = Math.sin(time * (pose === 'wiggle' || pose === 'chatter' ? 9 : 2.2) - i * 0.6) * (pose === 'wiggle' ? 0.25 : 0.14) * (0.3 + k);
      const curl = loaf || sitting ? 0.42 : 0;
      g.rotation.x = damp(g.rotation.x, i === 0 ? lift : (pose === 'trot' ? 0.05 : 0.08) * (1 - k), 8, dt);
      g.rotation.y = damp(g.rotation.y, sway + curl, 8, dt);
      g.scale.setScalar(damp(g.scale.x, i === 0 ? 1 : puff > 1 ? 1.12 : 1, 10, dt));
    });
    if (this.bell.visible) this.bell.rotation.z = Math.sin(time * 12) * Math.min(1, speed) * 0.6;
  }
}

export const CAT_RADIUS = R;
