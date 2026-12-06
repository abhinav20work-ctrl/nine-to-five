// The window is cat TV: pigeons visit the balcony rail (chirp in rhythm with their hops and
// they stay for a photo), and the neighbour's cat sits on the terrace across the way
// (slow-blink at it over several days and you become friends).
import * as THREE from 'three/webgpu';
import { G } from '../game';
import { toon } from '../render/materials';
import { CatModel, COATS } from '../cat/catModel';
import { writeSave } from './save';

interface Pigeon { g: THREE.Group; slot: THREE.Vector3; hop: number; wing: THREE.Mesh[]; offset: THREE.Vector3 }
const BEAT = 0.9;

export class Birds {
  private pigeons: Pigeon[] = [];
  private state: 'away' | 'arriving' | 'perched' | 'leaving' = 'away';
  private t = 0;
  private stayUntil = 0;
  private cooldown = 0;
  private beatT = 0;
  private streak = 0;
  private patience = 3;
  private photoDone = false;
  near = false;
  neighbour!: CatModel;
  private nbBlink = 0;
  private blinkReply = -1;
  private hinted = false;

  init() {
    const body = toon(0xb8b4d0), head = toon(0x9a96b8), ring = toon(0x7ed8be), beak = toon(0xff9642), eye = toon(0x2a1612, { painted: false }), wingM = toon(0xa09cc0);
    for (const slot of G.flat.pigeonSlots.slice(0, 3)) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), body); b.scale.set(0.07, 0.065, 0.11); b.position.y = 0.07; g.add(b);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), head); h.position.set(0, 0.15, 0.07); g.add(h);
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 14), ring); r.rotation.x = Math.PI / 2 - 0.4; r.position.set(0, 0.11, 0.06); g.add(r);
      const bk = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.035, 6), beak); bk.rotation.x = Math.PI / 2; bk.position.set(0, 0.145, 0.12); g.add(bk);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), eye); e.position.set(s * 0.03, 0.16, 0.1); g.add(e); }
      const wings: THREE.Mesh[] = [];
      for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), wingM); w.scale.set(0.02, 0.05, 0.09); w.position.set(s * 0.065, 0.08, -0.01); g.add(w); wings.push(w); }
      for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 4), beak); l.position.set(s * 0.02, 0.015, 0.0); g.add(l); }
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      g.visible = false;
      G.scene.add(g);
      this.pigeons.push({ g, slot, hop: 0, wing: wings, offset: new THREE.Vector3((Math.random() - 0.5) * 20, 8 + Math.random() * 4, -14 - Math.random() * 6) });
    }
    // the neighbour's cat
    this.neighbour = new CatModel(COATS[3], { shared: true });
    this.neighbour.root.scale.setScalar(1.7);
    this.neighbour.root.position.copy(G.flat.A.neighbour).add(new THREE.Vector3(0, 0.13 * 1.7, 0));
    const toBalcony = G.flat.A.balcony.clone().sub(G.flat.A.neighbour);
    this.neighbour.root.rotation.y = Math.atan2(toBalcony.x, toBalcony.z);
    G.scene.add(this.neighbour.root);
  }

  private visitWindows(): [number, number][] {
    const w: [number, number][] = G.dayType === 'rainy' ? [[16.6, 17.6]] : [[9.4, 10.9], [16.4, 17.8]];
    if (G.flat.unlocks.feeder.on) w.push([13.4, 14.6]);
    return w;
  }

  update(dt: number, meow: boolean, blink: boolean) {
    this.t += dt;
    const hour = G.hour, cat = G.cat;
    const centre = G.flat.pigeonSlots[1];
    const dist = Math.hypot(cat.pos.x - centre.x, cat.pos.z - centre.z);
    this.near = this.state === 'perched' && dist < 2.8;

    // --- schedule -------------------------------------------------------------------------
    this.cooldown -= dt * G.timeScale;
    const inWindow = this.visitWindows().some(([a, b]) => hour >= a && hour < b);
    if (this.state === 'away' && inWindow && this.cooldown <= 0 && G.phase === 'play') { this.state = 'arriving'; this.t = 0; this.stayUntil = Math.min(hour + 0.9, 18); this.photoDone = false; this.streak = 0; this.patience = 3; this.pigeons.forEach((p) => (p.g.visible = true)); }
    if (this.state === 'perched' && (hour > this.stayUntil || !inWindow && hour > this.stayUntil - 0.5)) this.leave();
    if (this.state === 'perched' && cat.pose === 'zoom' && dist < 1.4) this.leave();

    // --- animation ---------------------------------------------------------------------------
    this.pigeons.forEach((p, i) => {
      const g = p.g;
      if (this.state === 'arriving' || this.state === 'leaving') {
        const k = this.state === 'arriving' ? Math.min(1, this.t / 2.5) : 1 - Math.min(1, this.t / 2);
        const e = 1 - Math.pow(1 - k, 3);
        g.position.copy(p.slot).addScaledVector(p.offset, 1 - e);
        g.rotation.y = Math.atan2(-p.offset.x, -p.offset.z) * (this.state === 'arriving' ? 1 : -1);
        p.wing.forEach((w, s) => (w.rotation.z = Math.sin(this.t * 30 + i) * 0.9 * (s ? 1 : -1)));
      } else if (this.state === 'perched') {
        p.hop = Math.max(0, p.hop - dt * 4);
        g.position.copy(p.slot); g.position.y += Math.sin(p.hop * Math.PI) * 0.05;
        g.rotation.y = THREE.MathUtils.damp(g.rotation.y, Math.atan2(cat.pos.x - p.slot.x, cat.pos.z - p.slot.z) * 0.5 + Math.sin(this.t * 0.3 + i) * 0.5, 3, dt);
        p.wing.forEach((w) => (w.rotation.z = 0));
      }
    });
    if (this.state === 'arriving' && this.t > 2.5) { this.state = 'perched'; this.beatT = 0; G.sfx.coo(centre); }
    if (this.state === 'leaving' && this.t > 2) { this.state = 'away'; this.pigeons.forEach((p) => (p.g.visible = false)); }

    // --- chatter rhythm mini-game -------------------------------------------------------------
    if (this.state === 'perched') {
      this.beatT += dt;
      if (this.beatT >= BEAT) {
        this.beatT -= BEAT;
        const p = this.pigeons[Math.floor(Math.random() * this.pigeons.length)]; p.hop = 1;
        if (dist < 4) G.sfx.coo(p.slot);
      }
      if (this.near && meow) {
        const off = Math.min(this.beatT, BEAT - this.beatT);
        cat.playAction('chatter', 0.8, false);
        G.journal.log('chatter');
        if (off < 0.2) {
          this.streak++; G.sfx.chatter();
          if (this.streak >= 4 && !this.photoDone) {
            this.photoDone = true; this.stayUntil += 1.2;
            G.journal.log('pigeon-photo'); G.sfx.sparkle();
            G.hud.banner('Perfect! The pigeons are staying a while', 3);
          }
        } else {
          this.patience--; this.streak = 0; G.sfx.meow('chirp');
          if (this.patience <= 0) this.leave();
        }
      }
    }
    G.hud.rhythm(this.near && !this.photoDone, this.beatT / BEAT, this.streak, this.patience);

    // --- the neighbour's cat --------------------------------------------------------------------
    const present = hour > 9.6 && hour < 17.6 && G.dayType !== 'rainy' || G.save.friendship >= 3 && hour < 18.5;
    this.neighbour.root.visible = present;
    if (present) {
      this.nbBlink -= dt;
      if (this.blinkReply > 0) { this.blinkReply -= dt; if (this.blinkReply <= 0) { this.nbBlink = 1.4; G.sfx.meow('mrrp'); } }
      const pose = this.nbBlink > 0 ? 'blink' : Math.sin(this.t * 0.05) > 0.6 ? 'loaf' : 'sit';
      this.neighbour.update(dt, pose, 0, 0, 0, this.t);
      if (!this.hinted && G.cat.pos.z < -4.4 && G.phase === 'play') { this.hinted = true; G.hud.banner('The cat across the way is watching you. Hop on the bench, then B to slow-blink.', 4.5); }
      if (blink && this.lookingAtNeighbour()) {
        cat.playAction('blink', 1.4, false);
        G.journal.log('slow-blink');
        if (G.save.lastBlinkDay !== G.save.day) {
          G.save.lastBlinkDay = G.save.day; G.save.friendship++; writeSave(G.save);
          G.hud.banner(G.save.friendship >= 3 ? 'You and the cat across the way are friends now' : 'The cat across the way noticed you…', 3);
        }
        if (G.save.friendship >= 2 || Math.random() < 0.4) this.blinkReply = 1.3;
        if (G.save.friendship >= 3) G.journal.log('friends');
      }
    }
  }

  private lookingAtNeighbour() {
    // aim is judged flat (yaw only): the low camera often can't tilt up enough to frame it
    const cam = G.camera;
    const to = this.neighbour.root.position.clone().sub(cam.position).setY(0).normalize();
    const fwd = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    return to.dot(fwd) > 0.95 && G.cat.pos.z < -2;
  }

  private leave() {
    if (this.state !== 'perched') return;
    this.state = 'leaving'; this.t = 0; this.cooldown = 1.5;
    G.sfx.flap(G.flat.pigeonSlots[1]);
  }

  reset() { this.hinted = false; this.state = 'away'; this.pigeons.forEach((p) => (p.g.visible = false)); this.cooldown = 0; }
}
