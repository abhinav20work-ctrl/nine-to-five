// Nine to Five: a workday in a 14th-floor flat, as the cat.
import * as THREE from 'three/webgpu';
import { G } from './game';
import { createRenderer } from './render/renderer';
import { brushAmount } from './render/materials';
import { Physics } from './physics';
import { buildFlat, updateDoors, zoneAt, ZONE_NAMES } from './world/flat';
import { buildProps } from './world/props';
import { Daylight } from './world/daylight';
import { CatController } from './cat/catController';
import { COATS } from './cat/catModel';
import { CameraRig } from './cameraRig';
import { Input, type Intent } from './input';
import { Sfx } from './audio';
import { Hud, applySettings } from './systems/hud';
import { Journal } from './systems/journal';
import { loadSave, freshSave, writeSave, clearSave, type SaveData } from './systems/save';
import { Naps } from './systems/naps';
import { Interactions } from './systems/interactions';
import { Scent } from './systems/scent';
import { Birds } from './systems/birds';
import { Vacuum } from './systems/vacuum';
import { Owner, GREETING_NAMES } from './systems/owner';
import { DaySystem } from './systems/day';
import { Toys } from './systems/toys';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const HOURS_PER_SEC = 9 / (10 * 60); // 09:00 → 18:00 in ~10 real minutes
const START_HOUR = 8.85;

const NO_INTENT: Intent = {
  moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, creep: false, sprintPressed: false, creepPressed: false,
  jumpHeld: false, swat: false, meow: false, loafPressed: false, fastForward: false,
  interact: false, interactPressed: false, sniff: false, groom: false, blink: false,
};

async function boot() {
  const canvas = $<HTMLCanvasElement>('game');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 140);
  const phys = new Physics();
  const [gfx] = await Promise.all([createRenderer(canvas, scene, camera), phys.init()]);

  const flat = buildFlat(scene, phys);
  const props = buildProps(scene, phys, flat);
  const day = new Daylight(scene, flat.lamp.pos, flat.lamp.shade);
  const save: SaveData = loadSave() ?? freshSave();
  const hasSave = !!localStorage.getItem('nine-to-five-save-v1');

  Object.assign(G, {
    scene, camera, phys, flat, props, day, gfx, save,
    hour: START_HOUR, dayType: 'normal', phase: 'menu', paused: false,
    mess: new Set<string>(), napsToday: new Set<string>(), findsToday: [], greeting: null, time: 0, timeScale: 1, power: true,
  });
  const sfx = (G.sfx = new Sfx());
  const hud = (G.hud = new Hud());
  const journal = (G.journal = new Journal());
  const input = (G.input = new Input(canvas));
  const naps = new Naps();
  const interactions = new Interactions(naps);
  const scent = new Scent(), birds = new Birds(), vacuum = new Vacuum(), owner = new Owner(), daySys = new DaySystem(), toys = new Toys();

  const coatOf = (id: string) => COATS.find((c) => c.id === id) ?? COATS[0];
  const cat = (G.cat = new CatController(phys, flat, scene, flat.A.bedSpawn, {
    onJump: (c) => sfx.jump(c),
    onLand: (impact, _air, pounce) => {
      sfx.land(impact); interactions.onLand(pounce); daySys.onLand(cat.pos);
      if (cat.model.bell.visible && impact > 2) sfx.bell();
    },
    onSwat: (hit) => { sfx.swat(!!hit); interactions.onSwat(hit); toys.onSwat(); },
    onSkid: () => { sfx.skid(); journal.log('skid'); },
    onScramble: () => { sfx.scramble(); journal.log('scramble'); },
    onClimb: () => interactions.onClimb(),
  }, coatOf(save.coat)));
  const rig = (G.rig = new CameraRig(camera, phys));

  phys.onImpact = (p, f) => { sfx.impact(p.kind, f, p.mesh.position); interactions.onImpact(p, f); };
  phys.onKnock = (p, d) => interactions.onKnock(p, d);

  naps.init(); interactions.init(); scent.init(); birds.init(); vacuum.init(); owner.init(); daySys.init(); toys.init();
  daySys.onPowerBack = () => interactions.drawLaptopIdle();
  owner.onGift = () => interactions.drop();
  applySettings();

  // --- quality ---------------------------------------------------------------------------------
  let dynRes = true;
  function applyQuality(q: string) {
    dynRes = q === 'auto';
    if (q === 'low') { gfx.setPixelRatioCap(1); gfx.setScale(0.75); brushAmount.value = 0; day.setShadowQuality(1024); }
    else if (q === 'high') { gfx.setPixelRatioCap(2); gfx.setScale(1); brushAmount.value = 1; day.setShadowQuality(2048); }
    else { gfx.setPixelRatioCap(1.5); gfx.setScale(1); brushAmount.value = 1; day.setShadowQuality(2048); }
  }
  applyQuality(save.settings.quality);

  // --- menu scene: the cat dozing on his bed ----------------------------------------------------
  cat.teleport(flat.A.bedSpawn, Math.PI * 0.6);
  cat.pose = 'nap';
  rig.cut = { pos: new THREE.Vector3(-2.3, 1.35, 1.55), look: flat.A.bedSpawn.clone(), k: 2 };
  G.hour = 8.6;
  day.update(G.hour, 0.016);
  await gfx.renderer.compileAsync(scene, camera);

  // --- start card -------------------------------------------------------------------------------
  $('loading').hidden = true;
  const start = $('start');
  start.hidden = false;
  hud.show(false);
  const nameIn = $<HTMLInputElement>('cat-name');
  nameIn.value = save.name;
  let coatId = save.coat;
  const chips = $('coats');
  chips.innerHTML = COATS.map((c) => `<button type="button" class="coat" data-id="${c.id}" aria-pressed="${c.id === coatId}" style="--c:#${c.base.toString(16).padStart(6, '0')}">${c.name}</button>`).join('');
  chips.querySelectorAll<HTMLButtonElement>('.coat').forEach((b) => b.addEventListener('click', () => {
    coatId = b.dataset.id!;
    chips.querySelectorAll('.coat').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    cat.setCoat(coatOf(coatId));
  }));
  const cont = $<HTMLButtonElement>('continue');
  cont.hidden = !hasSave;
  if (hasSave) cont.textContent = `Continue · Day ${save.day}`;
  $('play').textContent = hasSave ? 'New game' : 'Start the day';

  function begin(fresh: boolean) {
    const name = nameIn.value.trim().slice(0, 16) || 'Mochi';
    if (fresh) {
      const settings = G.save.settings;
      clearSave();
      G.save = freshSave(); G.save.settings = settings;
    }
    G.save.name = name; G.save.coat = coatId;
    cat.setCoat(coatOf(coatId));
    writeSave(G.save);
    start.hidden = true;
    sfx.start(); applySettings();
    input.lock();
    hud.show(true);
    daySys.startDay();
    const mid = G.save.mid;
    if (!fresh && mid && mid.day === G.save.day) {
      G.hour = mid.hour; cat.teleport(new THREE.Vector3(...mid.pos)); owner.skip(); G.phase = 'play';
      hud.banner(`Day ${G.save.day}. Picking up where you napped.`, 3);
    } else {
      G.hour = START_HOUR; owner.startIntro();
    }
  }
  $('play').addEventListener('click', () => begin(true));
  cont.addEventListener('click', () => begin(false));

  // --- end of the day ---------------------------------------------------------------------------
  owner.onHomecomingDone = (greeting, reaction) => {
    G.phase = 'journal';
    const data = {
      greeting: GREETING_NAMES[greeting], reaction, mess: phys.displaced() + G.mess.size, naps: G.napsToday.size,
      finds: [...G.findsToday], bought: daySys.newPurchases(), whims: hud.whims,
    };
    writeSave(G.save);
    document.exitPointerLock?.();
    hud.dayPage(data, () => {
      daySys.nextDay(() => { interactions.resetDay(); birds.reset(); vacuum.reset(); toys.resetDay(); });
      G.hour = START_HOUR;
      owner.startIntro();
      input.lock();
    });
  };

  // --- pause / overlays -------------------------------------------------------------------------
  let wasLocked = false;
  const setPaused = (on: boolean) => {
    if (G.paused === on) return;
    G.paused = on;
    hud.pauseMenu(on, () => { setPaused(false); input.lock(); }, (q) => applyQuality(q));
    if (on) document.exitPointerLock?.();
  };
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked && (G.phase === 'play' || G.phase === 'intro') && $('journal').hidden) setPaused(true);
    wasLocked = locked;
  });
  $('journal-close').addEventListener('click', () => { hud.toggleJournal(false); input.lock(); });

  // --- the loop -----------------------------------------------------------------------------------
  const stats = $('stats');
  let showStats = false;
  let fpsAcc = 0, fpsFrames = 0, fps = 0;
  let base = 1 / 60, slowT = 0, fastT = 0, baseSamples = 0;
  const clock = new THREE.Timer();
  const flatZoneOutdoor = (z: string) => (z === 'balconyA' || z === 'balconyB' ? 1 : 0);

  function frame(ts: number) {
    clock.update(ts);
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05);
    G.time += dt;

    // keys that work everywhere in-game
    const inGame = G.phase === 'play' || G.phase === 'intro';
    if (input.consume('F3')) { showStats = !showStats; stats.hidden = !showStats; }
    if (inGame && input.consume('KeyP')) setPaused(!G.paused);
    if (input.consume('KeyH')) hud.toggleControls();
    if (inGame && input.consume('Escape') && !G.paused) setPaused(true);
    if (G.phase === 'play' && !G.paused && input.consume('KeyJ')) { const open = !!$('journal').hidden; hud.toggleJournal(open); if (open) document.exitPointerLock?.(); else input.lock(); }
    if (input.consume('KeyN')) $('note').classList.toggle('min');
    if (G.phase === 'intro' && (input.consume('Enter') || input.consume('Backspace'))) owner.skip();

    const overlay = G.paused || !$('journal').hidden;
    const live = !overlay && G.phase !== 'menu' && G.phase !== 'journal';
    const intent = G.phase === 'play' && live ? input.read(dt) : (input.read(dt), NO_INTENT);

    if (live) {
      if (intent.meow) { sfx.meow(Math.random() < 0.3 ? 'chirp' : 'meow'); journal.log('meow'); }
      if (intent.swat && !cat.busy) cat.swat();
      phys.step(dt, (fdt) => cat.update(fdt, intent, rig.yaw));
      phys.sync();

      // clock
      G.timeScale = cat.pose === 'nap' ? naps.sleepSpeed() : intent.fastForward ? 30 : 1;
      const gameDt = G.phase === 'play' ? dt * HOURS_PER_SEC * G.timeScale : 0;
      if (G.phase === 'play') G.hour = Math.min(18, G.hour + gameDt);

      if (G.phase === 'play') {
        interactions.update(dt, intent);
        naps.update(dt, gameDt);
        scent.update(dt, intent.sniff);
        birds.update(dt, intent.meow, intent.blink);
        toys.update(dt);
        if (owner.cuesUpdate(G.hour)) owner.startHomecoming();
      } else { scent.update(dt, false); }
      vacuum.update(dt);
      daySys.update(dt);
      owner.update(dt);
      journal.update(dt);
    }

    // world presentation
    day.update(G.hour, dt);
    for (const c of flat.clocks) { c.hour.rotation.z = -((G.hour % 12) / 12) * Math.PI * 2; c.minute.rotation.z = -(G.hour % 1) * Math.PI * 2; }
    updateDoors(phys, flat, dt);
    if (phys.awakeCount() > 0 || Object.values(flat.doors).some((d) => Math.abs(d.angle - d.target) > 0.01) || vacuum.loudness > 0.01 || G.phase !== 'play') day.touchShadows();
    gfx.fx.flash.value = Math.max(0, gfx.fx.flash.value - dt * 2.5);
    if (G.phase !== 'homecoming') gfx.fx.fade.value = Math.max(0, gfx.fx.fade.value - dt * 1.2);

    // audio
    const zone = zoneAt(cat.pos.x, cat.pos.z);
    sfx.listener.copy(cat.pos);
    sfx.setPurr(cat.pose === 'nap' || cat.actionPose === 'knead');
    sfx.update(G.hour, {
      outdoors: flatZoneOutdoor(zone), rain: day.rain, fridge: G.power ? 1 : 0, vacuum: vacuum.loudness,
      fountain: G.power ? 1 / (1 + cat.pos.distanceTo(flat.A.fountain) * 1.5) : 0, napping: cat.pose === 'nap', paused: overlay || G.phase === 'menu',
    });

    cat.render(dt, G.time);
    const look = live && G.phase === 'play' ? intent : NO_INTENT;
    rig.update(dt, cat.pos, G.phase === 'menu' ? 0 : look.lookX, look.lookY, Math.hypot(cat.vel.x, cat.vel.z), cat.collider, cat.pose === 'nap');
    // never render the cat from inside its own head
    cat.model.root.visible = rig.cut !== null || camera.position.distanceTo(cat.pos) > 0.2;
    if (live || G.phase === 'menu') hud.update(dt);
    gfx.render();
    if (G.phase === 'play') journal.capture(canvas);

    // dynamic resolution: hold the display's refresh rate by trading pixels
    if (!document.hidden && raw > 0 && raw < 0.2) {
      if (baseSamples < 90) { baseSamples++; base = Math.min(base, raw); if (baseSamples < 30) base = Math.min(raw, 1 / 30); }
      if (dynRes && baseSamples >= 90) {
        // only chase a stable >=55 fps; on 120-240 Hz screens jitter alone shouldn't cost pixels
        if (raw > Math.max(base * 1.35, 1 / 55)) { slowT += raw; fastT = 0; } else if (raw < Math.max(base * 1.1, 1 / 70)) { fastT += raw; slowT = Math.max(0, slowT - raw); }
        if (slowT > 0.75) { gfx.setScale(Math.max(0.6, gfx.scale() - 0.1)); slowT = 0; }
        if (fastT > 4 && gfx.scale() < 1) { gfx.setScale(Math.min(1, gfx.scale() + 0.05)); fastT = 0; }
      }
    }
    fpsAcc += raw; fpsFrames++;
    if (fpsAcc >= 0.5) {
      fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0;
      if (showStats) {
        const info = gfx.renderer.info;
        stats.textContent = `${gfx.backend}  ${fps.toFixed(0)} fps  scale ${gfx.scale().toFixed(2)}\n` +
          `draws ${info.render.drawCalls}  tris ${(info.render.triangles / 1000).toFixed(1)}k\n` +
          `awake props ${phys.awakeCount()}/${phys.props.length}\n` +
          `${ZONE_NAMES[zone]}  pose ${cat.pose}  x${G.timeScale.toFixed(0)}`;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.addEventListener('beforeunload', () => {
    if (G.phase === 'play') { G.save.mid = { day: G.save.day, hour: G.hour, pos: [cat.pos.x, cat.pos.y, cat.pos.z] }; writeSave(G.save); }
  });

  // debug handle for automated checks
  (window as any).__game = {
    G, owner, birds, vacuum, daySys, interactions, naps, toys,
    setHour: (h: number) => { G.hour = h; }, skipIntro: () => owner.skip(), start: () => $('play').click(),
  };
}

boot().catch((err) => {
  console.error(err);
  const l = $('loading');
  l.hidden = false;
  l.innerHTML = `<p>Couldn't start: ${String(err?.message ?? err)}</p>`;
});
