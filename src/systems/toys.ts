// Little things to play with around the flat:
//  - a fly that gets in a few times a day: creep up while it rests, then swat it (or catch it mid-jump)
//  - a floor piano in the hall: walk the keys, play a scale
//  - a fish tank in the dining corner: sit and watch, or tap the glass (the fish dart)
//  - a wind-up mouse by the cat tree: swat it and it runs, fleeing; catch it
//  - a yarn ball on the toy basket: knock it about and it unravels across the floor
import * as THREE from 'three/webgpu';
import { G } from '../game';
import { PALETTE as C, toon } from '../render/materials';
import type { Prop } from '../physics';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const PIANO = { x0: -1.35, x1: -0.15, z0: -0.95, z1: -0.5 };
const NOTES = [60, 62, 64, 65, 67, 69, 71, 72];
const TANK = new THREE.Vector3(1.5, 0.78, 0.72); // centre of the water
const TANK_HALF = new THREE.Vector3(0.38, 0.18, 0.13);

interface Fish { g: THREE.Group; tail: THREE.Mesh; target: THREE.Vector3; vel: THREE.Vector3; dart: number }

export class Toys {
  // fly
  private fly = new THREE.Group();
  private wings: THREE.Mesh[] = [];
  private flyState: 'away' | 'flying' | 'resting' | 'caught' = 'away';
  private flyVel = new THREE.Vector3();
  private flyTarget = new THREE.Vector3();
  private flyT = 0;
  private flyVisits = 0;
  private flyLeaveAt = 0;
  // piano
  private keys: THREE.Mesh[] = [];
  private lastKey = -1;
  private played: number[] = [];
  private notesToday = 0;
  // tank
  private fish: Fish[] = [];
  private bubbles: THREE.Mesh[] = [];
  private watchT = 0;
  // wind-up mouse
  private mouse = new THREE.Group();
  private mouseKey!: THREE.Mesh;
  private mouseHome = new THREE.Vector3(-3.25, 0, -3.05);
  private mouseRun = 0;
  private mouseYaw = 0.6;
  private mouseCaughtCool = 0;
  // yarn
  private yarn!: Prop;
  private yarnLine!: THREE.Mesh;
  private yarnDirty = 0;
  private yarnPts: THREE.Vector3[] = [];
  private yarnLen = 0;
  private yarnLogged = false;
  private yarnAnchor = new THREE.Vector3(-4.6, 0.19, -4.2);

  private hinted = new Set<string>();
  private probe: any;

  init() {
    const scene = G.scene, phys = G.phys, R = phys.R;
    this.probe = new R.Ball(0.04);
    const shadow = (o: THREE.Object3D) => o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });

    // --- fly ---------------------------------------------------------------------------------
    const fb = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), toon(0x2a2430, { painted: false })); fb.scale.set(1, 0.9, 1.4); this.fly.add(fb);
    const wingMat = new THREE.MeshBasicNodeMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.026), wingMat); w.position.set(s * 0.012, 0.01, -0.004); w.rotation.x = -Math.PI / 2;
      this.fly.add(w); this.wings.push(w);
    }
    this.fly.visible = false; scene.add(this.fly);

    // --- floor piano -------------------------------------------------------------------------
    const mat = new THREE.Mesh(new THREE.BoxGeometry(PIANO.x1 - PIANO.x0 + 0.08, 0.01, PIANO.z1 - PIANO.z0 + 0.08), toon(C.ink));
    mat.position.set((PIANO.x0 + PIANO.x1) / 2, 0.005, (PIANO.z0 + PIANO.z1) / 2); mat.receiveShadow = true; scene.add(mat);
    const kw = (PIANO.x1 - PIANO.x0) / NOTES.length;
    const keyCols = [C.coral, C.tangerine, C.sunshine, C.leaf, C.mint, C.sky, C.lavender, C.pink];
    NOTES.forEach((_, i) => {
      const k = new THREE.Mesh(new THREE.BoxGeometry(kw - 0.012, 0.012, PIANO.z1 - PIANO.z0), toon(0xfff8ee));
      k.position.set(PIANO.x0 + kw * (i + 0.5), 0.012, (PIANO.z0 + PIANO.z1) / 2); k.receiveShadow = true;
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), toon(keyCols[i], { painted: false }));
      dot.rotation.x = -Math.PI / 2; dot.position.set(0, 0.0065, 0.12); k.add(dot);
      scene.add(k); this.keys.push(k);
    });
    for (let i = 0; i < NOTES.length - 1; i++) {
      if (i === 2 || i === 6) continue;
      const b = new THREE.Mesh(new THREE.BoxGeometry(kw * 0.5, 0.016, (PIANO.z1 - PIANO.z0) * 0.5), toon(0x3a2a30));
      b.position.set(PIANO.x0 + kw * (i + 1), 0.016, PIANO.z0 + (PIANO.z1 - PIANO.z0) * 0.25); scene.add(b);
    }

    // --- fish tank on a low cabinet ------------------------------------------------------------
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.56, 0.36), toon(C.teal)); cab.position.set(1.6, 0.28, 0.73); shadow(cab); scene.add(cab);
    for (const x of [1.25, 1.95]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.01), toon(0x60d0b2)); d.position.set(x, 0.28, 0.545); scene.add(d); }
    phys.box(1.6, 0.28, 0.73, 0.7, 0.28, 0.18);
    const rim = toon(C.ink);
    const tankBottom = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.04, 0.3), rim); tankBottom.position.set(TANK.x, 0.58, TANK.z); scene.add(tankBottom);
    const tankTop = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.025, 0.3), rim); tankTop.position.set(TANK.x, 0.98, TANK.z); scene.add(tankTop);
    const gravel = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.25), toon(0xf2c8a0)); gravel.position.set(TANK.x, 0.625, TANK.z); scene.add(gravel);
    for (const [x, h, c] of [[-0.25, 0.22, C.leaf], [-0.18, 0.16, 0x3faa52], [0.27, 0.26, C.leaf]] as const) {
      const w = new THREE.Mesh(new THREE.ConeGeometry(0.025, h, 5), toon(c)); w.position.set(TANK.x + x, 0.65 + h / 2, TANK.z - 0.04); scene.add(w);
    }
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon(C.pink)); shell.position.set(TANK.x + 0.12, 0.65, TANK.z); scene.add(shell);
    const water = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.36, 0.28),
      new THREE.MeshBasicNodeMaterial({ color: 0x9fe4ff, transparent: true, opacity: 0.28, depthWrite: false }));
    water.position.copy(TANK); water.renderOrder = 2; scene.add(water);
    phys.box(TANK.x, 0.79, TANK.z, 0.41, 0.21, 0.15);
    const fishCols = [C.tangerine, C.sunshine, C.coral, C.sky];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), toon(fishCols[i], { painted: false })); body.scale.set(0.55, 0.8, 1.3); g.add(body);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.03, 4), toon(fishCols[(i + 1) % 4], { painted: false }));
      tail.rotation.x = -Math.PI / 2; tail.position.z = -0.035; g.add(tail);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), toon(C.ink, { painted: false })); eye.position.set(0.009, 0.005, 0.017); g.add(eye);
      const eye2 = eye.clone(); eye2.position.x = -0.009; g.add(eye2);
      g.position.copy(TANK).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.2, 0));
      scene.add(g);
      this.fish.push({ g, tail, target: g.position.clone(), vel: new THREE.Vector3(), dart: 0 });
    }
    const bubbleMat = new THREE.MeshBasicNodeMaterial({ color: 0xf4fcff, transparent: true, opacity: 0.8, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.006 + (i % 3) * 0.002, 6, 4), bubbleMat);
      b.position.set(TANK.x + 0.3, 0.65 + i * 0.05, TANK.z + 0.05); b.renderOrder = 3; scene.add(b); this.bubbles.push(b);
    }

    // --- wind-up mouse ---------------------------------------------------------------------------
    const mb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), toon(0xb8b0c8)); mb.scale.set(0.8, 0.7, 1.3); mb.position.y = 0.03; this.mouse.add(mb);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CircleGeometry(0.016, 10), toon(C.pink, { side: THREE.DoubleSide, painted: false })); ear.position.set(s * 0.018, 0.062, 0.03); this.mouse.add(ear);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 4), toon(C.pink, { painted: false })); nose.position.set(0, 0.03, 0.054); this.mouse.add(nose);
    const mtail = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0035, 4, 12, Math.PI * 1.2), toon(C.pink)); mtail.position.set(0, 0.03, -0.075); mtail.rotation.y = Math.PI / 2; this.mouse.add(mtail);
    this.mouseKey = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 4, 10), toon(C.sunshine)); this.mouseKey.position.set(0, 0.075, -0.01); this.mouse.add(this.mouseKey);
    shadow(this.mouse);
    this.mouse.position.copy(this.mouseHome); this.mouse.rotation.y = this.mouseYaw; scene.add(this.mouse);

    // --- yarn ball --------------------------------------------------------------------------------
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 2), toon(C.berry));
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.006, 4, 18), toon(0xff7a9a)); ball.add(wrap);
    const wrap2 = wrap.clone(); wrap2.rotation.y = Math.PI / 2; ball.add(wrap2);
    ball.position.set(this.yarnAnchor.x, this.yarnAnchor.y + 0.06, this.yarnAnchor.z);
    shadow(ball); scene.add(ball);
    this.yarn = phys.addProp(ball, { id: 'yarn', mass: 0.06, kind: 'soft', shape: 'ball', friction: 0.9 });
    // rubber duck on the tub rim, begging to be knocked in
    const duck = new THREE.Group();
    const db = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), toon(C.sunshine)); db.scale.set(1, 0.8, 1.2); duck.add(db);
    const dh = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), toon(C.sunshine)); dh.position.set(0, 0.04, 0.025); duck.add(dh);
    const dbk = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.025, 6), toon(C.tangerine)); dbk.rotation.x = Math.PI / 2; dbk.position.set(0, 0.04, 0.055); duck.add(dbk);
    duck.position.set(-0.1, 0.6, 3.76); duck.rotation.y = 0.5; shadow(duck); scene.add(duck);
    phys.addProp(duck, { id: 'duck', mass: 0.03, kind: 'soft', colliders: [R.ColliderDesc.ball(0.04)] });

    this.yarnLine = new THREE.Mesh(new THREE.BufferGeometry(), toon(0xff6a8e, { painted: false }));
    this.yarnLine.frustumCulled = false; this.yarnLine.receiveShadow = true; this.yarnLine.visible = false; scene.add(this.yarnLine);
  }

  resetDay() {
    this.flyState = 'away'; this.fly.visible = false; this.flyVisits = 0;
    this.notesToday = 0; this.played = [];
    this.mouseRun = 0; this.mouse.position.copy(this.mouseHome); this.mouseYaw = 0.6;
    this.yarnPts = []; this.yarnLen = 0; this.yarnLogged = false; this.yarnLine.visible = false;
  }

  private hint(id: string, text: string, secs = 4) {
    if (this.hinted.has(id) || G.save.journal[id]) return;
    this.hinted.add(id); G.hud.banner(text, secs);
  }

  /** the paw's reach point, where swats land */
  private paw(out: THREE.Vector3) {
    const cat = G.cat;
    return out.set(cat.pos.x + Math.sin(cat.yaw) * 0.26, cat.pos.y + 0.1, cat.pos.z + Math.cos(cat.yaw) * 0.26);
  }

  onSwat() {
    const paw = this.paw(_v);
    // the fly
    if ((this.flyState === 'flying' || this.flyState === 'resting') && paw.distanceTo(this.fly.position) < (this.flyState === 'resting' ? 0.3 : 0.24)) this.catchFly();
    // the fish tank glass
    const dx = Math.max(0, Math.abs(paw.x - TANK.x) - 0.42), dy = Math.max(0, Math.abs(THREE.MathUtils.clamp(TANK.y, paw.y, paw.y + 0.45) - TANK.y) - 0.22), dz = Math.max(0, Math.abs(paw.z - TANK.z) - 0.16);
    if (Math.hypot(dx, dy, dz) < 0.12) {
      G.sfx.tapGlass(TANK); G.journal.log('tank-tap');
      for (const f of this.fish) { f.dart = 0.8; f.target.copy(TANK).add(_w.set((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.18)); }
    }
    // the wind-up mouse
    const mp = this.mouse.position;
    if (Math.hypot(paw.x - mp.x, paw.z - mp.z) < 0.22 && paw.y < 0.4 && this.mouseRun <= 0) {
      this.mouseRun = 9 + Math.random() * 4; this.mouseCaughtCool = 0.8;
      this.mouseYaw = G.cat.yaw + (Math.random() - 0.5) * 0.8;
      G.sfx.squeak(mp);
      this.hint('mouse-hunt', 'It\'s off! Chase the wind-up mouse and catch it.', 3);
    }
  }

  private catchFly() {
    this.flyState = 'caught'; this.fly.visible = false;
    G.sfx.sparkle(); G.journal.log('fly-catch');
    G.hud.banner('Got it! The fly is no more.', 2.5);
  }

  update(dt: number) {
    if (G.phase !== 'play' && G.phase !== 'intro') return;
    const cat = G.cat, hour = G.hour, t = G.time;
    this.updateFly(dt, hour, t);
    this.updatePiano();
    this.updateTank(dt, t);
    this.updateMouse(dt, t);
    this.updateYarn();
    void cat;
  }

  // --- fly ----------------------------------------------------------------------------------
  private pickFlyTarget() {
    const rooms: [number, number, number, number][] = [[-5, -0.5, -4, 0.5], [0.9, 5.4, -3.8, 0.6], [-5.2, -1.6, 1.4, 4.1]];
    const near = rooms.find(([a, b, c, d]) => this.fly.position.x > a && this.fly.position.x < b && this.fly.position.z > c && this.fly.position.z < d);
    const [a, b, c, d] = Math.random() < 0.8 && near ? near : rooms[Math.floor(Math.random() * rooms.length)];
    this.flyTarget.set(a + Math.random() * (b - a), 0.3 + Math.random() * 1.3, c + Math.random() * (d - c));
  }

  private updateFly(dt: number, hour: number, t: number) {
    const f = this.fly, cat = G.cat;
    const windows = [10.3, 12.9, 15.6];
    if (this.flyState === 'away' && this.flyVisits < windows.length && hour > windows[this.flyVisits] && G.phase === 'play') {
      this.flyVisits++;
      this.flyState = 'flying'; f.visible = true; this.flyLeaveAt = hour + 1.1;
      f.position.set(-3.3, 1.8, -4.3); // in through the big window
      this.pickFlyTarget(); this.flyT = 0;
      this.hint('fly-catch', 'A fly got in! Creep (Ctrl) up while it rests, then swat (E). Or jump at it.', 5);
    }
    if (this.flyState === 'caught' && this.flyVisits < windows.length && hour > windows[this.flyVisits] - 0.2) this.flyState = 'away';
    if (this.flyState !== 'flying' && this.flyState !== 'resting') return;
    if (hour > this.flyLeaveAt) { f.visible = false; this.flyState = 'away'; return; }

    const d = cat.pos.distanceTo(f.position);
    if (d < 3) G.sfx.buzz(f.position);
    this.flyT -= dt;
    if (this.flyState === 'flying') {
      _v.copy(this.flyTarget).sub(f.position);
      const dist = _v.length();
      _v.normalize().multiplyScalar(1.6);
      _v.x += Math.sin(t * 13.1) * 1.2; _v.y += Math.sin(t * 17.3) * 0.8; _v.z += Math.cos(t * 11.7) * 1.2;
      this.flyVel.lerp(_v, 1 - Math.exp(-6 * dt));
      f.position.addScaledVector(this.flyVel, dt);
      f.lookAt(_w.copy(f.position).add(this.flyVel));
      this.wings.forEach((w, i) => (w.rotation.z = Math.sin(t * 90 + i * Math.PI) * 0.8));
      if (dist < 0.15 || this.flyT < -6) {
        // land on whatever is below the target, sometimes
        if (Math.random() < 0.55) {
          const R = G.phys.R;
          const ray = new R.Ray({ x: f.position.x, y: f.position.y, z: f.position.z }, { x: 0, y: -1, z: 0 });
          const hit = G.phys.world.castRay(ray, 3, true, undefined, undefined, cat.collider);
          if (hit) {
            const toi = (hit as any).timeOfImpact ?? (hit as any).toi;
            this.flyTarget.set(f.position.x, f.position.y - toi + 0.012, f.position.z);
            this.flyState = 'resting'; this.flyT = 3 + Math.random() * 4;
          }
        }
        if (this.flyState === 'flying') { this.pickFlyTarget(); this.flyT = 0; }
      }
      // a mid-air catch: leap at it
      if (!cat.grounded && cat.pos.distanceTo(f.position) < 0.24) this.catchFly();
    } else {
      // resting: drift down to the landing spot, rub hands, take off when the cat rushes in
      f.position.lerp(this.flyTarget, 1 - Math.exp(-5 * dt));
      this.wings.forEach((w) => (w.rotation.z = 0));
      f.rotation.y += Math.sin(t * 3) * dt;
      const startle = d < 0.9 && cat.speed > 0.9 && cat.pose !== 'creep';
      if (this.flyT < 0 || startle) {
        this.flyState = 'flying'; this.flyTarget.copy(f.position).add(_w.set((Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2)); this.flyT = 0.5;
        if (startle) G.sfx.buzz(f.position);
      } else if (d < 1.4) this.hint('fly-rest', 'The fly landed. Creep closer…', 2.5);
      if (!cat.grounded && cat.pos.distanceTo(f.position) < 0.26) this.catchFly();
    }
  }

  // --- floor piano -----------------------------------------------------------------------------
  private updatePiano() {
    const cat = G.cat;
    let key = -1;
    if (cat.grounded && cat.pos.y < 0.25 && cat.pos.x > PIANO.x0 && cat.pos.x < PIANO.x1 && cat.pos.z > PIANO.z0 - 0.05 && cat.pos.z < PIANO.z1 + 0.05) {
      key = Math.min(NOTES.length - 1, Math.floor((cat.pos.x - PIANO.x0) / ((PIANO.x1 - PIANO.x0) / NOTES.length)));
    }
    this.keys.forEach((k, i) => { k.position.y = THREE.MathUtils.lerp(k.position.y, i === key ? 0.006 : 0.012, 0.3); });
    if (key >= 0 && key !== this.lastKey) {
      G.sfx.note(NOTES[key], cat.pos);
      this.notesToday++;
      this.played.push(key); if (this.played.length > 8) this.played.shift();
      if (this.notesToday >= 6) G.journal.log('piano');
      // five rising (or falling) notes in a row
      const p = this.played, n = p.length;
      if (n >= 5) {
        const last = p.slice(n - 5);
        const up = last.every((v, i) => i === 0 || v === last[i - 1] + 1), down = last.every((v, i) => i === 0 || v === last[i - 1] - 1);
        if (up || down) { G.journal.log('piano-scale'); G.sfx.sparkle(); this.played = []; }
      }
      this.hint('piano', 'A floor piano! Walk across the keys. Try a whole scale.', 3.5);
    }
    this.lastKey = key;
  }

  // --- fish tank -----------------------------------------------------------------------------
  private updateTank(dt: number, t: number) {
    const cat = G.cat;
    const toTank = _v.set(TANK.x - cat.pos.x, 0, TANK.z - cat.pos.z);
    const dist = toTank.length();
    const facing = dist > 0.01 ? (Math.sin(cat.yaw) * toTank.x + Math.cos(cat.yaw) * toTank.z) / dist : 0;
    const curious = dist < 1.3;
    for (const f of this.fish) {
      f.dart = Math.max(0, f.dart - dt);
      if (f.g.position.distanceTo(f.target) < 0.05 || Math.random() < dt * 0.3) {
        f.target.copy(TANK).add(_w.set((Math.random() - 0.5) * 0.66, (Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.14));
        // curious fish come to the glass on the cat's side
        if (curious && f.dart <= 0 && Math.random() < 0.6) { f.target.x = THREE.MathUtils.clamp(cat.pos.x, TANK.x - 0.33, TANK.x + 0.33); f.target.z = TANK.z - Math.sign(TANK.z - cat.pos.z || 1) * 0.08; }
      }
      const speed = f.dart > 0 ? 0.9 : 0.12;
      _w.copy(f.target).sub(f.g.position);
      if (_w.lengthSq() > 1e-6) _w.normalize().multiplyScalar(speed);
      f.vel.lerp(_w, 1 - Math.exp(-(f.dart > 0 ? 8 : 2) * dt));
      f.g.position.addScaledVector(f.vel, dt);
      f.g.position.x = THREE.MathUtils.clamp(f.g.position.x, TANK.x - TANK_HALF.x, TANK.x + TANK_HALF.x);
      f.g.position.y = THREE.MathUtils.clamp(f.g.position.y, TANK.y - TANK_HALF.y + 0.04, TANK.y + TANK_HALF.y - 0.02);
      f.g.position.z = THREE.MathUtils.clamp(f.g.position.z, TANK.z - TANK_HALF.z, TANK.z + TANK_HALF.z);
      if (f.vel.lengthSq() > 1e-5) f.g.rotation.y = THREE.MathUtils.damp(f.g.rotation.y, Math.atan2(f.vel.x, f.vel.z), 6, dt);
      f.tail.rotation.y = Math.sin(t * (f.dart > 0 ? 30 : 9)) * 0.5;
    }
    this.bubbles.forEach((b, i) => {
      b.position.y += dt * (0.08 + (i % 3) * 0.02);
      b.position.x = TANK.x + 0.3 + Math.sin(t * 3 + i) * 0.01;
      if (b.position.y > 0.95) b.position.y = 0.65;
    });
    if (dist < 1.5) G.sfx.bubble(TANK);
    // fish TV: sit still facing the tank
    if (dist < 1.0 && facing > 0.6 && cat.speed < 0.08 && !cat.napping) {
      this.watchT += dt;
      if (this.watchT > 3) { G.journal.log('fish-tv'); this.watchT = -999; }
    } else if (this.watchT > 0) this.watchT = 0;
    if (dist < 1.6) this.hint('fish-tv', 'Fish! Sit and watch them, or tap the glass (E).', 3.5);
  }

  // --- wind-up mouse ---------------------------------------------------------------------------
  private updateMouse(dt: number, t: number) {
    const m = this.mouse, cat = G.cat;
    this.mouseCaughtCool -= dt;
    const dx = m.position.x - cat.pos.x, dz = m.position.z - cat.pos.z;
    const d = Math.hypot(dx, dz);
    if (this.mouseRun > 0) {
      this.mouseRun -= dt;
      // flee the cat when it is close, otherwise wander
      if (d < 1.2) {
        const away = Math.atan2(dx, dz);
        const diff = Math.atan2(Math.sin(away - this.mouseYaw), Math.cos(away - this.mouseYaw));
        this.mouseYaw += diff * Math.min(1, dt * 4);
      } else this.mouseYaw += Math.sin(t * 1.7) * dt * 1.5;
      // walls: look ahead and turn away
      const R = G.phys.R;
      const dir = { x: Math.sin(this.mouseYaw), y: 0, z: Math.cos(this.mouseYaw) };
      const hit = G.phys.world.castShape({ x: m.position.x, y: 0.05, z: m.position.z }, { x: 0, y: 0, z: 0, w: 1 }, dir, this.probe, 0, 0.25, true,
        R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, cat.collider, undefined, (c: any) => { const b = c.parent(); return !b || !b.isDynamic() || b.mass() > 0.2; });
      if (hit) this.mouseYaw += (Math.random() < 0.5 ? 1 : -1) * (1.6 + Math.random());
      else {
        const sp = 1.5 * Math.min(1, this.mouseRun / 2 + 0.3);
        m.position.x += dir.x * sp * dt; m.position.z += dir.z * sp * dt;
      }
      m.rotation.y = this.mouseYaw;
      m.position.y = Math.abs(Math.sin(t * 40)) * 0.006;
      this.mouseKey.rotation.z += dt * 20;
      G.sfx.whirr(m.position);
      // caught: the cat gets its paws on it
      if (d < 0.22 && this.mouseCaughtCool <= 0 && cat.pos.y < 0.4) {
        this.mouseRun = 0; G.sfx.squeak(m.position); G.sfx.sparkle();
        G.journal.log('mouse-hunt'); cat.playAction('eat', 0.6, false);
        G.hud.banner('Caught it! Swat it again for another round.', 2.5);
      }
      if (this.mouseRun <= 0) m.position.y = 0;
    } else if (d < 1.0) this.hint('mouse-wind', 'A wind-up mouse. Swat it (E) to set it running.', 3);
  }

  // --- yarn -------------------------------------------------------------------------------------
  private updateYarn() {
    const p = this.yarn.body.translation();
    const pos = _v.set(p.x, Math.max(0.006, p.y - 0.05), p.z);
    const last = this.yarnPts.length ? this.yarnPts[this.yarnPts.length - 1] : this.yarnAnchor;
    const step = pos.distanceTo(last);
    if (step > 0.07 && this.yarnPts.length < 400) {
      this.yarnPts.push(pos.clone()); this.yarnLen += step; this.yarnDirty++;
      if (this.yarnLen > 3 && !this.yarnLogged) { this.yarnLogged = true; G.journal.log('yarn'); G.mess.add('yarn'); }
    }
    // rebuild the strand as a thin tube, a few times a second at most
    if (this.yarnDirty > 0 && Math.floor(G.time * 6) !== Math.floor((G.time - 1 / 60) * 6)) {
      this.yarnDirty = 0;
      const pts = [this.yarnAnchor, ...this.yarnPts, pos.clone()];
      const curve = new THREE.CatmullRomCurve3(pts);
      this.yarnLine.geometry.dispose();
      this.yarnLine.geometry = new THREE.TubeGeometry(curve, Math.min(600, pts.length * 3), 0.006, 4, false);
      this.yarnLine.visible = true;
    }
    if (G.cat.pos.distanceTo(this.yarnAnchor) < 0.9) this.hint('yarn', 'A ball of yarn. Knock it down and bat it around (E).', 3);
  }
}
