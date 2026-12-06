// Context actions ([F]): knead, scratch, eat, drink, dig, open cupboards, reach under the
// fridge, pick up and drop things. Plus the automatic little moments: stepping on the
// remote, walking on the keyboard, hiding in boxes, knocking things off tables.
import * as THREE from 'three/webgpu';
import { G } from '../game';
import type { Prop } from '../physics';
import { inRect, rect, zoneAt, setUnlocked } from '../world/flat';
import { tvOn, catDust, catDustColor } from '../render/materials';
import { tally, writeSave } from './save';
import type { Naps } from './naps';

interface Act {
  id: string;
  label: string | (() => string);
  at: () => THREE.Vector3;
  r: number;
  dy?: number;
  when?: () => boolean;
  hold?: number;
  act: () => void;
}

const STASH = rect(-4.75, -2.85, 2.55, 4.4);
const _v = new THREE.Vector3(), _m = new THREE.Vector3();

export class Interactions {
  private acts: Act[] = [];
  private holdT = 0;
  private holdId = '';
  private ribbon = 0;
  private hideTime = 0;
  private lastHide: string | null = null;
  private zoomT = 0;
  private typingT = 0;
  private remoteCool = 0;
  private dripT = 0;
  private wasZone = '';
  private fridgeFound = false;
  private feederUses = 0;

  constructor(private naps: Naps) {}

  init() {
    const A = G.flat.A, cat = () => G.cat;
    const near = (p: THREE.Vector3, r: number, dy = 0.45) => {
      const c = cat().pos; return Math.hypot(c.x - p.x, c.z - p.z) < r && Math.abs(c.y - 0.13 - p.y) < dy;
    };
    const fixed = (v: THREE.Vector3) => () => v;
    const add = (a: Act) => this.acts.push(a);

    add({
      id: 'knead', label: () => `Knead ${this.softSpot()?.name.toLowerCase() ?? ''}`, at: () => cat().pos, r: 1, hold: 0.5,
      when: () => !!this.softSpot() && !cat().carrying,
      act: () => {
        const s = this.softSpot()!;
        cat().playAction('knead', 2.6);
        s.kneaded = Math.min(0.3, (s.kneaded ?? 0) + 0.15);
        G.journal.log('knead');
        if (s.id === 'hoodie') G.journal.log('sniff-hoodie');
      },
    });
    add({
      id: 'scratch-post', label: 'Scratch the post', at: fixed(A.scratchPost), r: 0.5, when: () => G.flat.unlocks['scratch-post'].on,
      act: () => { cat().playAction('scratch', 2); G.sfx.scratch(); G.journal.log('scratch-post'); },
    });
    for (const arm of [A.sofaArmA, A.sofaArmB]) add({
      id: 'scratch-sofa', label: 'Scratch the sofa arm', at: () => _v.set(arm.x + 0.55, 0, arm.z), r: 0.4,
      act: () => { cat().playAction('scratch', 2); G.sfx.scratch(); G.journal.log('scratch-sofa'); G.mess.add('sofa'); },
    });
    add({ id: 'eat', label: 'Eat breakfast', at: fixed(A.bowl), r: 0.42, act: () => { cat().playAction('eat', 2.4); G.sfx.crunch(); setTimeout(() => G.sfx.crunch(), 900); G.journal.log('eat'); } });
    add({ id: 'fountain', label: 'Drink from the fountain', at: fixed(A.fountain), r: 0.42, act: () => { cat().playAction('eat', 2); G.sfx.lap(); G.journal.log('fountain'); } });
    add({ id: 'tap', label: 'Sip from the dripping tap', at: fixed(A.sink), r: 0.3, dy: 0.3, act: () => { cat().playAction('eat', 2); G.sfx.lap(); G.journal.log('tap-sip'); } });
    add({
      id: 'feeder', label: 'Paw out a kibble', at: fixed(A.feeder), r: 0.45,
      act: () => {
        cat().playAction('dig', 0.9); G.sfx.pop();
        const f = A.feeder;
        G.props.spawnSmall('kibble', new THREE.Vector3(f.x + (Math.random() - 0.5) * 0.1, 0.12, f.z + 0.2), new THREE.Vector3((Math.random() - 0.5) * 0.002, 0.001, 0.003));
        if (++this.feederUses >= 3) G.journal.log('puzzle-feeder');
      },
    });
    add({
      id: 'litter', label: 'Dig in the litter box', at: () => _v.set(A.litter.x, 0, A.litter.z), r: 0.24,
      act: () => {
        cat().playAction('dig', 2, true, () => {
          cat().buffs.sprint = 6; G.hud.banner('Post-litter sprint!', 2); G.journal.log('litter-sprint');
        });
        G.sfx.dig();
      },
    });
    add({
      id: 'plant', label: () => (G.flat.soil.visible ? 'Dig some more' : 'Dig in the plant pot'), at: fixed(A.plant), r: 0.5,
      act: () => { cat().playAction('dig', 1.6); G.sfx.dig(); G.flat.soil.visible = true; G.mess.add('plant'); G.journal.log('dig-plant'); },
    });
    for (const n of [1, 2, 3]) {
      const name = `cupboard${n}`;
      add({
        id: name, label: () => (G.flat.doors[name].isOpen ? 'Nudge the cupboard shut' : 'Paw the cupboard open'), at: fixed(A[name]), r: 0.42,
        act: () => {
          const d = G.flat.doors[name];
          d.target = d.isOpen ? 0 : d.openAngle;
          cat().model.swat(); G.sfx.creak(A[name]);
          if (!d.isOpen) {
            G.mess.add(name);
            if (['cupboard1', 'cupboard2', 'cupboard3'].every((k) => k === name || G.flat.doors[k].isOpen)) G.journal.log('all-cupboards');
          }
          G.day.touchShadows();
        },
      });
    }
    add({
      id: 'fridge', label: 'Reach under the fridge', at: fixed(A.fridgeFront), r: 0.42, dy: 0.15, hold: 0.6,
      act: () => {
        cat().playAction('dig', 1.4, true, () => {
          if (!this.fridgeFound) {
            this.fridgeFound = true;
            G.props.spawnSmall(Math.random() < 0.7 ? 'hair-tie' : 'cap', new THREE.Vector3(A.fridgeFront.x, 0.03, A.fridgeFront.z + 0.08), new THREE.Vector3(0, 0, 0.002));
            G.sfx.pop(); G.journal.log('hair-tie');
          } else G.hud.say(G.save.name, '(nothing else under there… today)', 2);
        });
      },
    });
    add({
      id: 'roll', label: 'Unroll the toilet paper', at: () => _v.set(A.toiletRoll.x - 0.15, 0, A.toiletRoll.z), r: 0.4,
      when: () => this.ribbon < 3.2, act: () => this.unroll(),
    });
    add({
      id: 'pen', label: 'Dig under the sofa', at: fixed(A.sofaFront), r: 0.75, hold: 0.6,
      when: () => { const p = G.props.byId('pen'); if (!p) return false; const t = p.body.translation(); return t.x < -4.98 && t.z > -3.3 && t.z < -0.7; },
      act: () => {
        cat().playAction('dig', 1.5, true, () => {
          const p = G.props.byId('pen')!;
          p.body.setTranslation({ x: -4.8, y: 0.02, z: cat().pos.z }, true);
          G.props.spawnSmall('mouse', new THREE.Vector3(-4.85, 0.04, cat().pos.z + 0.15), new THREE.Vector3(0.004, 0.001, 0.001));
          G.journal.log('chaos-chain'); G.sfx.sparkle();
        });
      },
    });
    // carrying
    add({
      id: 'pickup', label: () => `Pick up the ${this.niceName(this.carryable()!)}`, at: () => cat().pos, r: 1,
      when: () => !cat().carrying && !!this.carryable(), act: () => this.pickUp(this.carryable()!),
    });
    add({ id: 'drop', label: () => `Drop the ${this.niceName(cat().carrying!)}`, at: () => cat().pos, r: 1, when: () => !!cat().carrying, act: () => this.drop() });
  }

  niceName(p: Prop) { return p.id.replace(/-[a-z0-9]{5}$/, '').replace(/\d+$/, '').replace(/-/g, ' '); }

  private softSpot() {
    const s = this.naps.spotAt(G.cat.pos);
    return s && s.softness >= 0.6 ? s : null;
  }

  private carryable(): Prop | null {
    const c = G.cat;
    _v.set(c.pos.x + Math.sin(c.yaw) * 0.18, c.pos.y - 0.08, c.pos.z + Math.cos(c.yaw) * 0.18);
    let best: Prop | null = null, bd = 0.24;
    for (const p of G.phys.props) {
      if (!p.carryable || p.held || p.broken) continue;
      const t = p.body.translation();
      const d = Math.hypot(t.x - _v.x, (t.y - _v.y) * 0.7, t.z - _v.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  pickUp(p: Prop) {
    G.cat.carrying = p; p.held = true;
    if (p.pinned) G.phys.release(p);
    G.phys.setActive(p, false);
    G.sfx.pop();
    if (p.id.startsWith('sock')) G.journal.log('steal-sock');
  }

  drop() {
    const p = G.cat.carrying; if (!p) return;
    G.cat.carrying = null; p.held = false;
    G.cat.model.mouthWorld(_m);
    _m.y = Math.max(_m.y, 0.05);
    p.body.setTranslation(_m, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    G.phys.setActive(p, true);
    if (inRect(STASH, _m.x, _m.z) && _m.y < 0.3) {
      G.save.stash++; tally(G.save, 'stash'); writeSave(G.save);
      G.journal.log('stash'); G.hud.banner(`Added to the secret stash (${G.save.stash})`, 2.4);
    }
  }

  unroll() {
    this.ribbon = Math.min(3.2, this.ribbon + 0.65);
    const r = G.flat.ribbon;
    r.vertical.visible = r.floor.visible = true;
    r.vertical.scale.y = Math.min(0.58, this.ribbon);
    r.floor.scale.x = Math.max(0.001, this.ribbon - 0.58);
    r.roll.scale.set(1 - this.ribbon * 0.12, 1, 1 - this.ribbon * 0.12);
    G.cat.model.swat(); G.sfx.paper();
    G.mess.add('toilet-paper'); G.journal.log('toilet-paper');
    G.day.touchShadows();
  }

  resetDay() {
    this.ribbon = 0; this.fridgeFound = false; this.feederUses = 0;
    const r = G.flat.ribbon;
    r.vertical.visible = r.floor.visible = false; r.roll.scale.set(1, 1, 1);
    G.flat.soil.visible = false; G.flat.puddle.visible = false;
    for (const d of Object.values(G.flat.doors)) d.target = 0;
    for (const s of G.flat.naps) s.kneaded = 0;
    tvOn.value = 0; catDust.value = 0;
  }

  // --- event hooks from main ------------------------------------------------------------------
  onSwat(hit: Prop | null) {
    const c = G.cat, A = G.flat.A;
    if (!hit && Math.hypot(c.pos.x - A.toiletRoll.x, c.pos.z - A.toiletRoll.z) < 0.5 && this.ribbon < 3.2) this.unroll();
    if (!hit) return;
    if (hit.id === 'remote') this.toggleTv();
    if (hit.id === 'water' && !G.flat.puddle.visible) {
      G.flat.puddle.visible = true; G.flat.puddle.position.set(hit.mesh.position.x + Math.sin(c.yaw) * 0.25, 0.008, hit.mesh.position.z + Math.cos(c.yaw) * 0.25);
      G.mess.add('water'); G.journal.log('water-bowl'); G.sfx.lap();
    }
    if (hit.id === 'towel') { G.mess.add('towel'); G.journal.log('towel'); }
    if (hit.id === 'flour') this.flourPoof(hit);
    G.day.touchShadows();
  }

  onKnock(p: Prop, drop: number) {
    if (G.cat.pos.distanceTo(p.mesh.position) < 3 && drop > 0.35) G.journal.log('knock-off');
    if (p.id === 'flour') this.flourPoof(p);
  }

  onImpact(p: Prop, force: number) {
    if (!p.breakable || p.broken || force < 28) return;
    const t = p.body.translation();
    if (Math.hypot(t.x - p.home.p.x, t.z - p.home.p.z) < 0.12 && t.y > p.home.p.y - 0.2) return;
    if (p.body.linvel().y > -0.6 && force < 60) return;
    G.props.shatter(p);
    G.sfx.shatter(p.mesh.position);
    G.mess.add(`broken-${p.id}`);
    if (p.id === 'mug') G.journal.log('mug-broken');
  }

  private flourPoof(p: Prop) {
    if (G.mess.has('flour')) return;
    G.mess.add('flour');
    const f = G.flat.flourPoof;
    f.position.copy(p.mesh.position); f.visible = true; f.scale.setScalar(0.2);
    G.sfx.poof();
    if (G.cat.pos.distanceTo(p.mesh.position) < 1.0) { catDustColor.value.set(0xfffaf0); catDust.value = 1; G.journal.log('flour'); }
  }

  private toggleTv() {
    if (this.remoteCool > 0 || !G.power) return;
    this.remoteCool = 1.5;
    tvOn.value = tvOn.value > 0.5 ? 0 : 1;
    G.sfx.pop();
    if (tvOn.value > 0.5) G.journal.log('tv-birds');
  }

  onClimb() {
    const c = G.cat.pos;
    G.journal.log(c.z < -4.2 && c.x > -5.3 ? 'climb-curtain' : 'climb-post');
  }
  onLand(pounce: boolean) {
    if (!pounce) return;
    const c = G.cat.pos;
    for (const p of G.phys.props) {
      if (p.held || p.broken || p.mass > 0.2) continue;
      const t = p.body.translation();
      if (Math.hypot(t.x - c.x, t.z - c.z) < 0.4) { p.body.applyImpulse({ x: 0, y: p.mass * 1.2, z: 0 }, true); break; }
    }
    G.journal.log('pounce');
  }

  // --- per frame ------------------------------------------------------------------------------
  update(dt: number, intent: { interact: boolean; interactPressed: boolean; groom: boolean; meow: boolean }) {
    const cat = G.cat, A = G.flat.A;
    this.remoteCool -= dt;

    // carried item rides in the cat's mouth
    if (cat.carrying) {
      cat.model.mouthWorld(_m);
      cat.carrying.mesh.position.copy(_m);
      cat.carrying.mesh.rotation.set(0, cat.yaw + Math.PI / 2, 0);
    }

    // pick the best context action
    let best: Act | null = null, bd = Infinity;
    if (!cat.busy && cat.grounded && !cat.climbing) {
      for (const a of this.acts) {
        if (a.when && !a.when()) continue;
        const p = a.at();
        const d = Math.hypot(cat.pos.x - p.x, cat.pos.z - p.z);
        if (d > a.r || Math.abs(cat.pos.y - 0.13 - p.y) > (a.dy ?? 0.45)) continue;
        // the drop/pickup/knead actions are "here" actions: rank them behind specific ones
        const rank = a.id === 'drop' ? 5 : a.id === 'pickup' ? 3 : a.id === 'knead' ? 4 : d;
        if (rank < bd) { bd = rank; best = a; }
      }
    }
    const key = G.input.device === 'pad' ? 'LB' : 'F';
    if (best) {
      const label = typeof best.label === 'function' ? best.label() : best.label;
      if (best.hold) {
        if (intent.interact && this.holdId === best.id) this.holdT += dt;
        else if (intent.interactPressed) { this.holdId = best.id; this.holdT = 0; }
        else if (!intent.interact) { this.holdT = 0; this.holdId = ''; }
        G.hud.prompt(key, `${label} (hold)`, Math.min(1, this.holdT / best.hold));
        if (this.holdId === best.id && this.holdT >= best.hold) { this.holdT = 0; this.holdId = ''; best.act(); }
      } else {
        G.hud.prompt(key, label, 0);
        if (intent.interactPressed) best.act();
      }
    } else G.hud.prompt(null);

    // groom: any time
    if (intent.groom && cat.grounded && !cat.busy) { cat.playAction('groom', 3); G.journal.log('groom'); }

    // stepping on the remote / walking on the keyboard
    const remote = G.props.byId('remote');
    if (remote && !remote.held) {
      const t = remote.body.translation();
      if (Math.hypot(t.x - cat.pos.x, t.z - cat.pos.z) < 0.1 && cat.pos.y - 0.13 - t.y < 0.06 && cat.pos.y > t.y) this.toggleTv();
    }
    if (Math.hypot(cat.pos.x - A.laptop.x, cat.pos.z - A.laptop.z) < 0.16 && cat.pos.y > 0.82 && cat.pos.y < 1.0 && G.power) {
      this.typingT -= dt;
      if (cat.speed > 0.05 || cat.actionPose === 'knead') {
        if (this.typingT <= 0) { this.typingT = 0.08; G.sfx.typing(); this.typeGibberish(); }
        G.journal.log('keyboard');
      }
    }

    // hiding spots
    let hide = null as typeof cat.hidden;
    for (const h of G.flat.hides) {
      if (h.active && !h.active()) continue;
      const p = h.follow ? h.follow() : h.pos;
      if (Math.hypot(cat.pos.x - p.x, cat.pos.z - p.z) < h.r && cat.pos.y - 0.13 < h.maxY - 0.05 && cat.pos.y - 0.13 >= (h.minY ?? -0.05)) { hide = h; break; }
    }
    if (hide && (!cat.hidden || cat.hidden.id !== hide.id)) {
      if (['box', 'bag', 'laundry', 'fort', 'parcel'].some((k) => hide!.id.startsWith(k))) G.journal.log('if-it-fits');
      if (hide.id === 'cupboard') G.journal.log('cupboard');
      if (hide.id === 'parcel') G.journal.log('parcel-box');
    }
    if (hide) this.hideTime += dt; else {
      if (this.lastHide === 'underbed' && this.hideTime > 2.5) { catDustColor.value.set(0xb8aca6); catDust.value = Math.max(catDust.value, 0.7); G.journal.log('under-bed'); }
      this.hideTime = 0;
    }
    this.lastHide = hide?.id ?? null;
    cat.hidden = hide;
    G.gfx.fx.hide.value = THREE.MathUtils.damp(G.gfx.fx.hide.value, hide ? 0.65 : 0, 6, dt);

    // high places
    const y = cat.pos.y;
    if (cat.grounded) {
      if (y > 1.95 && Math.hypot(cat.pos.x + 5.58, cat.pos.z + 4.1) < 0.4) G.journal.log('cat-tree-top');
      if (y > 1.9 && cat.pos.x > 5.3 && cat.pos.z < -3.8) G.journal.log('fridge-top');
      if (y > 1.55 && cat.pos.x < -4.5 && cat.pos.z > 0.5) G.journal.log('bookshelf-top');
    }
    // zoomies laps
    if (cat.pose === 'zoom') {
      this.zoomT += dt;
      if (this.zoomT > 3) { this.zoomT = 0; G.journal.log('zoomies'); if (G.hour > 16.9 && G.hour < 18.3) G.journal.log('golden-zoomies'); }
    } else this.zoomT = Math.max(0, this.zoomT - dt * 0.5);
    // balconies, bathroom echo
    const zone = zoneAt(cat.pos.x, cat.pos.z);
    if (zone !== this.wasZone && (zone === 'balconyA' || zone === 'balconyB')) G.journal.log('balcony');
    this.wasZone = zone;
    G.sfx.echo = zone === 'bath';
    if (intent.meow && zone === 'bath') G.journal.log('bathroom-echo');
    // drip drip
    this.dripT -= dt;
    const drip = G.flat.drip;
    drip.position.y -= dt * 0.9;
    if (drip.position.y < 0.75) { drip.position.y = 0.97; if (Math.hypot(cat.pos.x - A.sink.x, cat.pos.z - A.sink.z) < 2.5) G.sfx.drip(A.sink); }
    // flour cloud fades
    const f = G.flat.flourPoof;
    if (f.visible) { f.scale.multiplyScalar(1 + dt * 1.5); if (f.scale.x > 1.4) f.visible = false; }
    // the scratching post exists once he bought it
    if (!G.flat.unlocks['scratch-post'].on && G.save.unlocked.includes('scratch-post')) setUnlocked(G.phys, G.flat.unlocks['scratch-post'], true);
  }

  private typeGibberish() {
    const { ctx, tex, canvas } = G.flat.laptop;
    const keys = 'jjjkkkllaaassdffg;;;   ';
    (this as any)._typed = (((this as any)._typed ?? '') + keys[Math.floor(Math.random() * keys.length)]).slice(-140);
    ctx.fillStyle = '#f4f8ff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#3b6fd8'; ctx.fillRect(0, 0, canvas.width, 22);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('Re: Q3 report', 8, 15);
    ctx.fillStyle = '#334'; ctx.font = '14px monospace';
    const t: string = (this as any)._typed;
    for (let i = 0; i < 6; i++) ctx.fillText(t.slice(i * 24, i * 24 + 24), 8, 44 + i * 18);
    tex.needsUpdate = true;
  }

  drawLaptopIdle() {
    const { ctx, tex, canvas } = G.flat.laptop;
    ctx.fillStyle = G.power ? '#7cc8ff' : '#1a1a24'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (G.power) {
      ctx.fillStyle = '#ffe7a8'; ctx.beginPath(); ctx.arc(200, 40, 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6fcf6a'; ctx.fillRect(0, 110, 256, 50);
    }
    tex.needsUpdate = true;
    (this as any)._typed = '';
  }
}
