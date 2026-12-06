// Napping is a real mechanic: every spot has warmth, softness, safety and his scent; the
// sunbeam adds warmth; kneading adds softness. Sleep fast-forwards the clock, a great nap
// leaves the cat well-rested, and very deep naps play a short silly dream.
import * as THREE from 'three/webgpu';
import { G } from '../game';
import type { NapSpot } from '../world/flat';
import { CAT_RADIUS } from '../cat/catModel';
import { writeSave } from './save';
import { catDust } from '../render/materials';

const _p = new THREE.Vector3();

export class Naps {
  current: NapSpot | null = null;
  comfort = 0;
  sunny = false;
  private napHours = 0;
  private wasResting = false;
  private wasNapping = false;
  private recalc = 0;
  private dreamT = 0;
  private dreamed = false;
  private ray: any;

  init() { this.ray = new G.phys.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }); }

  spotAt(pos: THREE.Vector3): NapSpot | null {
    let best: NapSpot | null = null, bd = Infinity;
    for (const s of G.flat.naps) {
      if (s.active && !s.active()) continue;
      const sp = s.follow ? s.follow() : s.pos;
      const d = Math.hypot(pos.x - sp.x, pos.z - sp.z);
      if (d > s.r || Math.abs(pos.y - sp.y) > (s.dy ?? 0.3)) continue;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Is this point lit by the sun right now? One ray toward the sun (glass lets light through). */
  inSun(p: THREE.Vector3): boolean {
    const day = G.day;
    if (!day.sun.visible || day.sun.intensity < 0.6) return false;
    const d = day.sunDir;
    this.ray.origin = { x: p.x, y: p.y + 0.12, z: p.z };
    this.ray.dir = { x: d.x, y: d.y, z: d.z };
    const hit = G.phys.world.castRay(this.ray, 30, true, undefined, undefined, G.cat.collider, undefined, (c: any) => !G.phys.glass.has(c.handle));
    return !hit;
  }

  comfortOf(s: NapSpot | null, sunny: boolean) {
    const base = s ? (s.warmth + s.softness + s.safety + s.scent) / 4 : 0.2;
    const knead = s?.kneaded ?? 0;
    const wash = s?.id === 'laundry' && G.dayType === 'laundry' ? 0.15 : 0;
    const rain = G.dayType === 'rainy' && s && s.softness > 0.6 ? 0.1 : 0;
    return Math.min(1, base + (sunny ? 0.3 : 0) + knead + wash + rain);
  }

  update(dt: number, gameDt: number) {
    const cat = G.cat;
    const resting = cat.pose === 'loaf' || cat.pose === 'nap';
    const napping = cat.pose === 'nap';
    if (resting) {
      this.recalc -= dt;
      if (!this.wasResting || this.recalc <= 0) {
        this.recalc = 0.5;
        _p.copy(cat.pos); _p.y -= CAT_RADIUS * 0.4;
        this.current = this.spotAt(cat.pos);
        this.sunny = this.inSun(_p);
        this.comfort = this.comfortOf(this.current, this.sunny);
      }
      const stars = Math.max(1, Math.round(this.comfort * 5));
      G.hud.napInfo(`${this.current?.name ?? 'A patch of floor'}${this.sunny ? ' · in the sun' : ''}  ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`);
      if (!this.wasResting) {
        G.journal.log('loaf');
        if (this.current?.journal === 'if-it-fits') G.journal.log('if-it-fits');
        if (G.dayType === 'rainy' && this.current && /sill|perch/.test(this.current.id)) G.journal.log('rain-window');
      }
    } else if (this.wasResting) G.hud.napInfo(null);

    if (napping) {
      if (!this.wasNapping) {
        this.napHours = 0; this.dreamed = false;
        G.journal.log('nap');
        const id = this.current?.id ?? 'floor';
        if (!G.napsToday.has(id)) { G.napsToday.add(id); G.hud.whimProgress('nap-spot'); }
        if (this.sunny) G.journal.log('sunbeam-nap');
        if (this.current?.journal && this.current.journal !== 'if-it-fits') G.journal.log(this.current.journal);
        // save on any nap spot
        G.save.mid = { day: G.save.day, hour: G.hour, pos: [cat.pos.x, cat.pos.y, cat.pos.z] };
        writeSave(G.save);
      }
      this.napHours += gameDt;
      cat.energy = Math.min(1, cat.energy + gameDt * this.comfort * 0.5);
      if (!this.dreamed && this.comfort > 0.72 && this.napHours > 1.1) {
        this.dreamed = true; this.dreamT = 7;
        G.journal.log('deep-nap');
      }
    } else if (this.wasNapping) {
      if (this.napHours > 0.4 && this.comfort >= 0.5) {
        cat.buffs.rested = 60 + this.comfort * 60;
        G.hud.banner('Well-rested: zoomier zoomies, higher jumps', 3);
      }
      if (this.napHours > 0.15) { cat.playAction('stretch', 1.3, false); G.journal.log('stretch'); }
      this.dreamT = 0;
    }
    if (this.dreamT > 0) this.dreamT -= dt;
    const dreaming = this.dreamT > 0 && napping;
    G.hud.dream(dreaming);
    G.gfx.fx.dream.value = THREE.MathUtils.damp(G.gfx.fx.dream.value, dreaming ? 0.9 : napping ? 0.25 : 0, 2, dt);
    // dust and flour fade when grooming
    if (cat.actionPose === 'groom') catDust.value = Math.max(0, catDust.value - dt * 0.6);
    this.wasResting = resting; this.wasNapping = napping;
  }

  /** Clock speed while asleep: comfier naps skip time faster. */
  sleepSpeed() { return 25 + this.comfort * 35; }
}
