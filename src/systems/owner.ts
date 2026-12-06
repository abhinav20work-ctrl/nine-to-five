// Him: the owner. A short morning scene ("Be good, okay?") and the 18:00 homecoming,
// where how the cat is waiting decides the greeting and the mess decides his reaction.
import * as THREE from 'three/webgpu';
import { G } from '../game';
import { toon } from '../render/materials';

interface Step { enter?: () => void; update?: (dt: number, t: number) => boolean; dur?: number }

export type Greeting = 'door' | 'innocent' | 'bowl' | 'gift' | 'busy';
export const GREETING_NAMES: Record<Greeting, string> = {
  door: 'Ran to the door', innocent: 'Played innocent', bowl: 'Sat by the bowl', gift: 'Brought a gift', busy: 'Stayed busy',
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Owner {
  root = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private arms: THREE.Object3D[] = [];
  private torso!: THREE.Object3D;
  private bag!: THREE.Object3D;
  private walkPh = 0;
  private bend = 0;
  private wantBend = 0;
  private script: Step[] = [];
  private stepT = 0;
  private path: THREE.Vector3[] = [];
  private faceTarget: THREE.Vector3 | null = null;
  private cues = new Set<string>();
  /** set by main: called when the homecoming scene is over */
  onHomecomingDone: (greeting: Greeting, reaction: string) => void = () => {};
  onGift: () => void = () => {};
  greeting: Greeting = 'busy';

  init() {
    const hoodie = toon(0xff8a5c), denim = toon(0x4a6a9a), skin = toon(0xf2c4a0), hair = toon(0x3a2a22), shoe = toon(0x3c3444), bagM = toon(0x4a9a8a), white = toon(0xfff4ea);
    const r = this.root;
    for (const s of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(s * 0.1, 0.88, 0);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.68, 4, 10), denim); leg.position.y = -0.43; hip.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoe); foot.position.set(0, -0.84, -0.04); hip.add(foot);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.02, 0.245), white); sole.position.set(0, -0.875, -0.04); hip.add(sole);
      r.add(hip); this.legs.push(hip);
    }
    const torso = new THREE.Group(); torso.position.y = 0.9; r.add(torso); this.torso = torso;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.36, 4, 14), hoodie); body.scale.set(1.05, 1, 0.68); body.position.y = 0.34; torso.add(body);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.02), toon(0xe87a4c)); pocket.position.set(0, 0.2, -0.14); torso.add(pocket);
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.05, 8, 16), hoodie); hood.rotation.x = Math.PI / 2 - 0.3; hood.position.set(0, 0.66, 0.05); torso.add(hood);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), skin); head.position.y = 0.8; head.scale.set(1, 1.1, 1); torso.add(head);
    const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); hairM.position.set(0, 0.83, 0.012); hairM.rotation.x = -0.25; torso.add(hairM);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), shoe); e.position.set(s * 0.045, 0.81, -0.11); torso.add(e); }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), skin); nose.position.set(0, 0.78, -0.125); torso.add(nose);
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.26, 0.6, 0);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.5, 4, 10), hoodie); arm.position.y = -0.3; sh.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skin); hand.position.y = -0.6; sh.add(hand);
      torso.add(sh); this.arms.push(sh);
    }
    this.bag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.14), bagM); this.bag.position.set(0, 0.38, 0.2); torso.add(this.bag);
    r.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
    r.visible = false;
    G.scene.add(r);
  }

  get busy() { return this.script.length > 0; }
  private eye() { return this.root.position.clone().add(V(0, 1.62, 0)); }

  private run(steps: Step[]) { this.script = steps; this.stepT = 0; steps[0]?.enter?.(); }
  private walk(points: THREE.Vector3[]): Step { return { enter: () => (this.path = points.map((p) => p.clone())), update: () => this.path.length === 0 }; }
  private wait(dur: number, enter?: () => void): Step { return { enter, dur }; }
  private line(text: string, mood: 'happy' | 'sigh' | 'neutral', dur = 3.2): Step {
    return { enter: () => { G.hud.say('Him', text, dur); G.sfx.voice(Math.max(2, Math.round(text.length / 6)), mood, this.root.position); }, dur };
  }

  // --- the morning ---------------------------------------------------------------------------
  startIntro() {
    const A = G.flat.A, name = G.save.name;
    this.root.visible = true; this.bag.visible = true; this.cues.clear();
    this.root.position.set(4.55, 0, -2.85); this.root.rotation.y = 0;
    G.flat.doors.front.target = 0;
    G.cat.teleport(V(4.45, 0.14, -2.35), Math.PI * 0.9);
    G.cat.playAction('sit', 3, true);
    G.phase = 'intro';
    G.rig.cut = { pos: V(2.5, 1.35, -2.0), look: V(4.6, 0.55, -2.9), k: 3 };
    this.run([
      this.wait(1.6, () => { this.wantBend = 1; G.sfx.clink(A.bowl); G.sfx.crunch(); }),
      this.line(`Breakfast is served, ${name}.`, 'happy', 2.6),
      { enter: () => { this.wantBend = 0; G.cat.playAction('eat', 4, true); G.sfx.crunch(); }, dur: 0.6 },
      { ...this.walk([V(4.2, 0, -1.2), V(3.95, 0, 1.6), V(3.9, 0, 3.75)]), enter: () => { this.path = [V(4.2, 0, -1.2), V(3.95, 0, 1.6), V(3.9, 0, 3.75)]; G.rig.cut = { pos: V(3.2, 1.3, -0.4), look: V(3.9, 1.2, 3.6), k: 1.6 }; } },
      this.wait(0.7, () => { this.faceTarget = G.cat.pos.clone(); G.rig.cut = { pos: V(3.95, 1.6, 3.35), look: G.cat.pos.clone().add(V(0, 0.1, 0)), k: 1.2 }; }),
      this.line('Be good, okay?', 'happy', 2.8),
      { enter: () => { G.flat.doors.front.target = G.flat.doors.front.openAngle; G.sfx.doorClick(); G.sfx.creak(A.frontDoor); this.faceTarget = null; this.path = [V(3.9, 0, 5.9)]; }, update: () => this.path.length === 0 },
      this.wait(0.8, () => { G.flat.doors.front.target = 0; G.sfx.doorClick(); this.root.visible = false; G.sfx.footsteps(5, A.outside); }),
      { enter: () => { G.rig.cut = null; G.phase = 'play'; G.hud.banner(`Day ${G.save.day}. He'll be home at six.`, 3.5); }, dur: 0.1 },
    ]);
  }

  /** Skip straight to play (continue mid-day, or skip button). */
  skip() {
    this.script = []; this.path = []; this.root.visible = false; this.wantBend = 0;
    G.flat.doors.front.target = 0; G.rig.cut = null;
    if (G.phase === 'intro') { G.phase = 'play'; G.hud.banner(`Day ${G.save.day}. He'll be home at six.`, 3.5); }
  }

  // --- the evening -----------------------------------------------------------------------------
  /** Hour-based cues before 18:00; returns true when the homecoming scene should begin. */
  cuesUpdate(hour: number) {
    const A = G.flat.A;
    const cue = (id: string, at: number, f: () => void) => { if (hour >= at && !this.cues.has(id)) { this.cues.add(id); f(); } };
    cue('hint', 17.85, () => G.hud.banner('He’ll be home any minute. How will you greet him?', 4));
    cue('lift', 17.93, () => G.sfx.liftDing());
    cue('steps', 17.96, () => G.sfx.footsteps(7, A.outside));
    cue('keys', 17.985, () => G.sfx.keys());
    return hour >= 18 && !this.cues.has('home');
  }

  startHomecoming() {
    const A = G.flat.A, cat = G.cat, name = G.save.name;
    this.cues.add('home');
    G.phase = 'homecoming';
    // how is the cat waiting?
    const dDoor = Math.hypot(cat.pos.x - A.frontDoor.x, cat.pos.z - A.frontDoor.z);
    const dBowl = Math.hypot(cat.pos.x - A.bowl.x, cat.pos.z - A.bowl.z);
    const resting = cat.pose === 'loaf' || cat.pose === 'nap' || cat.resting;
    this.greeting = cat.carrying ? 'gift' : dDoor < 2.2 ? 'door' : dBowl < 1.3 ? 'bowl' : resting ? 'innocent' : 'busy';
    if (this.greeting === 'gift') { G.journal.log('gift'); this.onGift(); }
    if (this.greeting === 'door') { cat.teleport(V(3.75, 0.14, 2.9), 0); cat.playAction('sit', 9, true); }

    const mess = G.phys.displaced() + G.mess.size;
    const mug = G.phys.byId('mug');
    const lines: [string, 'happy' | 'sigh' | 'neutral'][] = [];
    const first: Record<Greeting, string> = {
      door: `Hey, you! Were you waiting right here all day, ${name}?`,
      gift: 'Oh! For me? …Thank you, buddy. I think.',
      bowl: 'Okay, okay. Dinner first, then cuddles.',
      innocent: mess > 3 ? 'Who did all thi— …don’t look at me like that.' : `Aww. Long day guarding the sofa, ${name}?`,
      busy: `I'm home! …Too busy for me, huh?`,
    };
    lines.push([first[this.greeting], this.greeting === 'busy' ? 'sigh' : 'happy']);
    let reaction: string;
    if (mug?.broken) reaction = 'My mug! …It’s fine. It’s fine. I have other mugs.';
    else if (mess >= 8) reaction = `Wow. Hurricane ${name} struck again.`;
    else if (mess >= 3) reaction = 'Looks like somebody had a busy day.';
    else if (mess === 0) reaction = 'Spotless. Are you even my cat?';
    else reaction = 'Pretty tidy today. Good job, buddy.';
    lines.push([reaction, mug?.broken || mess >= 8 ? 'sigh' : 'happy']);

    this.root.visible = true; this.bag.visible = true;
    this.root.position.set(3.9, 0, 5.9); this.root.rotation.y = 0;
    G.rig.cut = { pos: V(2.95, 0.95, 1.35), look: V(3.85, 0.75, 3.7), k: 2 };
    this.run([
      this.wait(0.6, () => { G.sfx.doorClick(); G.flat.doors.front.target = G.flat.doors.front.openAngle; G.sfx.creak(A.frontDoor); }),
      this.walk([V(3.9, 0, 3.6)]),
      { enter: () => { this.faceTarget = cat.pos.clone(); if (this.greeting === 'door' || this.greeting === 'gift') this.wantBend = 1; G.flat.doors.front.target = 0; }, dur: 0.4 },
      this.line(lines[0][0], lines[0][1], 3.4),
      this.line(lines[1][0], lines[1][1], 3.4),
      { enter: () => { G.gfx.fx.fade.value = 0; }, update: (dt) => (G.gfx.fx.fade.value = Math.min(1, G.gfx.fx.fade.value + dt * 0.8)) >= 1 },
      { enter: () => { this.wantBend = 0; this.root.visible = false; this.onHomecomingDone(this.greeting, `${lines[0][0]} ${lines[1][0]}`); }, dur: 0.05 },
    ]);
  }

  update(dt: number) {
    // script
    if (this.script.length) {
      const s = this.script[0];
      this.stepT += dt;
      const done = s.update ? s.update(dt, this.stepT) && (!s.dur || this.stepT >= s.dur) : this.stepT >= (s.dur ?? 0);
      if (done) { this.script.shift(); this.stepT = 0; this.script[0]?.enter?.(); }
    }
    if (!this.root.visible) return;
    // walking
    let moving = false;
    if (this.path.length) {
      const p = this.path[0], pos = this.root.position;
      const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
      const step = 1.25 * dt;
      if (d <= step) { pos.x = p.x; pos.z = p.z; this.path.shift(); }
      else { pos.x += (dx / d) * step; pos.z += (dz / d) * step; moving = true; }
      const want = Math.atan2(-dx, -dz);
      let a = want - this.root.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
      this.root.rotation.y += a * Math.min(1, dt * 8);
      this.walkPh += step * 5.2;
    } else if (this.faceTarget) {
      const dx = this.faceTarget.x - this.root.position.x, dz = this.faceTarget.z - this.root.position.z;
      let a = Math.atan2(-dx, -dz) - this.root.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
      this.root.rotation.y += a * Math.min(1, dt * 5);
    }
    const sw = moving ? Math.sin(this.walkPh) * 0.55 : 0;
    this.legs[0].rotation.x = THREE.MathUtils.damp(this.legs[0].rotation.x, sw, 12, dt);
    this.legs[1].rotation.x = THREE.MathUtils.damp(this.legs[1].rotation.x, -sw, 12, dt);
    this.arms[0].rotation.x = THREE.MathUtils.damp(this.arms[0].rotation.x, -sw * 0.8 + this.bend * 0.9, 12, dt);
    this.arms[1].rotation.x = THREE.MathUtils.damp(this.arms[1].rotation.x, sw * 0.8 + this.bend * 0.9, 12, dt);
    this.bend = THREE.MathUtils.damp(this.bend, this.wantBend, 4, dt);
    this.torso.rotation.x = -this.bend * 0.65;
    this.torso.position.y = 0.9 + (moving ? Math.abs(Math.cos(this.walkPh)) * 0.025 : 0);
  }

  /** world position of his eyes (for the camera during scenes) */
  eyePos() { return this.eye(); }
}
