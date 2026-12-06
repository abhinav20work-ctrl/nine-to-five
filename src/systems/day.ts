// The day's schedule: what kind of day it is, timed events (pet-cam treat, parcel, power
// cut, rain and thunder, the light glint, the evening moth, golden hour), and the
// overnight part: "what you do, he buys" progression, tidy-up and saving.
import * as THREE from 'three/webgpu';
import { G, rng, type DayType, DAY_TYPE_NAMES } from '../game';
import { setUnlocked } from '../world/flat';
import { tvOn, unlit, catDust } from '../render/materials';
import { writeSave } from './save';
import type { Prop } from '../physics';

interface Unlock { id: string; name: string; test: () => boolean }

const t = (k: string) => G.save.tallies[`b:${k}`] ?? 0;
const UNLOCKS: Unlock[] = [
  { id: 'scratch-post', name: 'a sisal scratching post (please spare the sofa)', test: () => t('scratch-sofa') >= 2 },
  { id: 'box-fort', name: 'a cardboard box fort', test: () => t('if-it-fits') >= 3 },
  { id: 'window-perch', name: 'a window perch', test: () => t('chatter') >= 3 },
  { id: 'feeder', name: 'a bird feeder for the balcony', test: () => t('pigeon-photo') >= 1 },
  { id: 'plants', name: 'cat grass and a spider plant', test: () => G.save.day >= 2 },
  { id: 'cushions', name: 'squashy floor cushions', test: () => G.save.day >= 4 || t('knead') >= 6 },
  { id: 'fridge-photo', name: 'a print of your best photo, for the fridge', test: () => Object.keys(G.save.journal).length >= 10 },
  { id: 'collar', name: 'a soft collar', test: () => G.save.day >= 3 },
  { id: 'bell', name: 'a tiny bell for the collar', test: () => G.save.day >= 5 },
];

export class DaySystem {
  private fired = new Set<string>();
  private thunderT = 20;
  private treat: Prop | null = null;
  private parcel: Prop | null = null;
  private glint!: THREE.Mesh;
  private moth!: THREE.Group;
  private mothHome = new THREE.Vector3(-5.85, 1.35, 2.45);
  private mothCool = 0;
  private ledOn = unlit(0xff4040);
  private ledOff = unlit(0x4a4a4a);
  private time = 0;

  init() {
    // a watch-face glint dancing over the hall floor and walls
    const gm = unlit(0xfff2c0);
    gm.transparent = true; gm.opacity = 0.85; gm.depthWrite = false;
    this.glint = new THREE.Mesh(new THREE.CircleGeometry(0.07, 18), gm);
    this.glint.rotation.x = -Math.PI / 2; this.glint.visible = false; this.glint.renderOrder = 2;
    G.scene.add(this.glint);
    // the evening moth at the bedroom window
    this.moth = new THREE.Group();
    const wing = unlit(0xe8dcc8);
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CircleGeometry(0.03, 8), wing); w.position.x = s * 0.025; w.rotation.y = s * 0.3; this.moth.add(w); }
    this.moth.visible = false;
    G.scene.add(this.moth);
  }

  static typeFor(day: number): DayType {
    if (day === 1) return 'normal';
    if (day === 2) return 'parcel';
    const r = rng(day * 13 + 5)();
    return r < 0.22 ? 'rainy' : r < 0.38 ? 'parcel' : r < 0.5 ? 'power-cut' : r < 0.66 ? 'laundry' : 'normal';
  }

  /** Set up the morning: day type, whims, what he bought, the cat's gifts. */
  startDay() {
    const s = G.save;
    G.dayType = DaySystem.typeFor(s.day);
    G.mess.clear(); G.napsToday.clear(); G.findsToday = []; G.power = true;
    this.fired.clear(); this.treat = null; this.parcel = null; this.thunderT = 15;
    G.day.rain = G.dayType === 'rainy' ? 1 : 0; G.day.powerCut = false;
    for (const id of s.unlocked) { const u = G.flat.unlocks[id]; if (u) setUnlocked(G.phys, u, true); }
    G.cat.model.setGifts(s.unlocked.includes('collar'), s.unlocked.includes('bell'));
    G.hud.newWhims(s.day);
    G.flat.petCamLed.material = this.ledOff;
    G.day.touchShadows();
  }

  /** What he decides to buy tonight, based on what the cat did. Applied next morning. */
  newPurchases(): string[] {
    const bought: string[] = [];
    for (const u of UNLOCKS) {
      if (G.save.unlocked.includes(u.id) || !u.test()) continue;
      G.save.unlocked.push(u.id); bought.push(u.name);
      if (bought.length >= 2) break; // he's on a budget
    }
    return bought;
  }

  /** Overnight: tidy up, advance the day and save. */
  nextDay(resetOthers: () => void) {
    G.phys.resetAll();
    resetOthers();
    catDust.value = 0;
    G.save.day++; G.save.mid = null;
    writeSave(G.save);
    this.startDay();
  }

  private once(id: string, at: number, f: () => void) {
    if (G.hour >= at && !this.fired.has(id)) { this.fired.add(id); f(); }
  }

  onLand(pos: THREE.Vector3) {
    if (this.glint.visible && Math.hypot(pos.x - this.glint.position.x, pos.z - this.glint.position.z) < 0.3) {
      G.journal.log('light-chase'); G.sfx.pop();
    }
  }

  update(dt: number) {
    this.time += dt;
    const h = G.hour, A = G.flat.A, cat = G.cat;
    const sunny = G.dayType !== 'rainy';
    if (G.phase !== 'play') return;

    // --- pet cam: 13:00 ------------------------------------------------------------------------
    this.once('petcam', 13, () => {
      if (!G.power) return;
      G.flat.petCamLed.material = this.ledOn;
      G.sfx.voice(5, 'happy', A.petCam);
      G.hud.say('Him (pet cam)', `Hey ${G.save.name}! Treat time!`, 3.5);
      this.treat = G.props.spawnSmall('treat', new THREE.Vector3(A.petCam.x, 1.4, A.petCam.z - 0.1), new THREE.Vector3(0, 0.0005, -0.0015));
    });
    if (this.fired.has('petcam') && !this.fired.has('petcam-off') && h > 13.35) { this.fired.add('petcam-off'); G.flat.petCamLed.material = this.ledOff; }
    if (this.fired.has('petcam') && h < 13.35 && cat.pos.distanceTo(A.petCamFloor) < 1.6) G.journal.log('pet-cam');
    if (this.treat && !this.treat.broken && this.treat.mesh.parent) {
      if (cat.pos.distanceTo(this.treat.mesh.position) < 0.28) {
        G.phys.remove(this.treat); this.treat = null;
        cat.playAction('eat', 1.2, true); G.sfx.crunch(); G.journal.log('treat');
      }
    }

    // --- parcel day: 10:30 ----------------------------------------------------------------------
    if (G.dayType === 'parcel') this.once('parcel', 10.5, () => {
      G.sfx.doorbell();
      G.hud.say('Courier', 'Parcel! I’ll leave it inside, he said that’s fine.', 3);
      this.parcel = G.props.makeBox(4.95, 3.65, 0.25, 'parcel', true, [0.5, 0.32, 0.4], 0xc89a62);
      G.sfx.footsteps(4, A.outside);
    });

    // --- power cut: 13:00–15:00 ----------------------------------------------------------------
    if (G.dayType === 'power-cut') {
      this.once('cut', 13.02, () => {
        G.power = false; G.day.powerCut = true; tvOn.value = 0;
        const { ctx, canvas, tex } = G.flat.laptop; ctx.fillStyle = '#111'; ctx.fillRect(0, 0, canvas.width, canvas.height); tex.needsUpdate = true;
        G.sfx.pop(); G.hud.banner('Click. The power went out. So quiet…', 3);
      });
      this.once('restore', 15, () => { G.power = true; G.day.powerCut = false; G.sfx.pop(); G.hud.banner('The fridge hums back to life', 2.5); this.onPowerBack?.(); });
    }

    // --- rain and thunder -------------------------------------------------------------------------
    if (G.dayType === 'rainy') {
      this.thunderT -= dt;
      if (this.thunderT <= 0) {
        this.thunderT = 35 + Math.random() * 60;
        G.day.lightning = G.save.settings.reduceFlash ? 0.25 : 1;
        G.sfx.thunder();
        if (cat.pose !== 'nap' && cat.pos.y < 0.4 && Math.random() < 0.5) cat.startle();
      }
    }

    // --- light glint: sunny mornings ---------------------------------------------------------------
    const glintOn = sunny && h > 10 && h < 11 && G.day.sun.intensity > 0.6;
    this.glint.visible = glintOn;
    if (glintOn) {
      const k = this.time * 0.55;
      this.glint.position.set(-3.2 + Math.sin(k * 1.3) * 1.6 + Math.sin(k * 3.1) * 0.25, 0.006, -2.2 + Math.cos(k * 0.9) * 1.1 + Math.sin(k * 2.3) * 0.2);
      (this.glint.material as THREE.Material).opacity = 0.6 + Math.sin(k * 9) * 0.25;
    }

    // --- evening moth -------------------------------------------------------------------------------
    const mothOn = h > 17.5 && h < 18.6;
    this.moth.visible = mothOn;
    if (mothOn) {
      this.mothCool -= dt;
      const k = this.time;
      this.moth.position.set(this.mothHome.x + 0.12 + Math.sin(k * 2.7) * 0.1, this.mothHome.y + Math.sin(k * 3.3) * 0.25, this.mothHome.z + Math.sin(k * 1.9) * 0.4);
      this.moth.children.forEach((w, i) => (w.rotation.y = (i ? 1 : -1) * (0.3 + Math.abs(Math.sin(k * 30)) * 1.1)));
      this.moth.lookAt(G.camera.position);
      if (this.mothCool <= 0 && cat.pos.distanceTo(this.moth.position) < 0.55) {
        this.mothCool = 4; G.journal.log('moth'); G.sfx.flap(this.moth.position);
        this.mothHome.z = 1.95 + Math.random() * 1.0;
      }
    }

    // --- golden hour ---------------------------------------------------------------------------------
    cat.buffs.golden = sunny && h >= 17 && h < 18.3;
    if (sunny) this.once('golden', 17, () => G.hud.banner('Golden hour: the flat glows. Zoomies feel extra zoomy.', 3.5));

    // --- wash day: fresh laundry in the basket ------------------------------------------------------
    if (G.dayType === 'laundry') this.once('laundry', 9.2, () => G.hud.banner('Wash day: the laundry basket is full of warm clothes', 3.5));
    if (G.dayType === 'rainy') this.once('rainmsg', 9.2, () => G.hud.banner('Rainy day. Perfect for window-watching and naps.', 3.5));
  }

  onPowerBack?: () => void;
  get typeName() { return DAY_TYPE_NAMES[G.dayType]; }
}
