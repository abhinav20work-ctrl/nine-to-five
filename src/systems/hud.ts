// HUD: a small wall clock, in-world-style prompts, subtitles, polaroid toasts, the sticky
// note of whims, and the overlays (journal, end-of-day page, pause/settings, dream).
import { G, DAY_TYPE_NAMES, fmtHour, rng } from '../game';
import { BEHAVIOURS } from './journal';
import { writeSave } from './save';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Whim { id: string; text: string; need: number; have: number }
const WHIMS: Omit<Whim, 'have'>[] = [
  { id: 'nap-spot', text: 'Nap in three different spots', need: 3 },
  { id: 'knock-off', text: 'Knock something off a table', need: 1 },
  { id: 'chatter', text: 'Chatter at the pigeons', need: 1 },
  { id: 'if-it-fits', text: 'Sit in a box', need: 1 },
  { id: 'vacuum-ride', text: 'Ride the robot vacuum', need: 1 },
  { id: 'knead', text: 'Make biscuits on something soft', need: 2 },
  { id: 'hair-tie', text: 'Find something under the fridge', need: 1 },
  { id: 'sniff-hoodie', text: 'Sniff out his hoodie', need: 1 },
  { id: 'zoomies', text: 'Do three laps of zoomies', need: 3 },
  { id: 'laptop', text: 'Sit on the warm laptop', need: 1 },
  { id: 'toilet-paper', text: 'Unroll the toilet paper', need: 1 },
  { id: 'fridge-top', text: 'Reach the top of the fridge', need: 1 },
  { id: 'cat-tree-top', text: 'Climb to the top of the cat tree', need: 1 },
  { id: 'meow', text: 'Meow five times', need: 5 },
  { id: 'groom', text: 'Have a good groom', need: 2 },
  { id: 'steal-sock', text: 'Steal a sock', need: 1 },
  { id: 'sunbeam-nap', text: 'Nap in a sunbeam', need: 1 },
  { id: 'eat', text: 'Finish breakfast', need: 1 },
  { id: 'pounce', text: 'Pounce from a hiding spot', need: 1 },
  { id: 'climb-curtain', text: 'Climb the curtains', need: 1 },
  { id: 'fly-catch', text: 'Catch the buzzing fly', need: 1 },
  { id: 'piano', text: 'Play the floor piano', need: 1 },
  { id: 'fish-tv', text: 'Watch the fish tank', need: 1 },
  { id: 'mouse-hunt', text: 'Catch the wind-up mouse', need: 1 },
  { id: 'yarn', text: 'Unravel the yarn ball', need: 1 },
];

export class Hud {
  whims: Whim[] = [];
  private subsTimer = 0;
  private bannerTimer = 0;
  private promptKey = '';

  constructor() {
    $('note').addEventListener('click', () => $('note').classList.toggle('min'));
    $('ctrl-toggle').addEventListener('click', () => this.toggleControls());
  }

  /** the light on-screen controls card (H) */
  toggleControls(force?: boolean) {
    const s = G.save.settings;
    s.showControls = force ?? !s.showControls;
    this.syncControls();
    writeSave(G.save);
  }
  syncControls() {
    const on = G.save.settings.showControls;
    $('ctrl').classList.toggle('min', !on);
    $('ctrl-toggle').setAttribute('aria-expanded', String(on));
  }

  show(on: boolean) { $('hud').hidden = !on; }

  newWhims(day: number) {
    const r = rng(day * 31 + 7);
    const pool = [...WHIMS];
    this.whims = [];
    while (this.whims.length < 3 && pool.length) this.whims.push({ ...pool.splice(Math.floor(r() * pool.length), 1)[0], have: 0 });
    this.renderNote();
  }
  whimProgress(id: string) {
    let changed = false;
    for (const w of this.whims) if (w.id === id && w.have < w.need) {
      w.have++; changed = true;
      if (w.have === w.need) { G.sfx.sparkle(); this.banner(`Whim done: ${w.text.toLowerCase()} ✓`, 2.5); }
    }
    if (changed) this.renderNote();
  }
  private renderNote() {
    $('note-list').innerHTML = this.whims.map((w) =>
      `<li class="${w.have >= w.need ? 'done' : ''}">${esc(w.text)}${w.need > 1 ? ` <small>${Math.min(w.have, w.need)}/${w.need}</small>` : ''}</li>`).join('');
  }

  update(dt: number) {
    // clock
    const h = G.hour;
    $('clock-h').setAttribute('transform', `rotate(${((h % 12) / 12) * 360} 30 30)`);
    $('clock-m').setAttribute('transform', `rotate(${(h % 1) * 360} 30 30)`);
    $('clock-time').textContent = fmtHour(h);
    $('day-label').textContent = `Day ${G.save.day} · ${DAY_TYPE_NAMES[G.dayType]}`;
    // status chips
    const chips: string[] = [];
    const c = G.cat;
    if (c.buffs.rested > 0) chips.push('<span class="chip sun">Well-rested</span>');
    if (c.buffs.golden) chips.push('<span class="chip gold">Golden hour</span>');
    if (c.energy < 0.15) chips.push('<span class="chip">Sleepy</span>');
    if (c.carrying) chips.push(`<span class="chip">Carrying ${esc(c.carrying.id.replace(/[-\d]+$/, '').replace(/-[a-z0-9]{5}$/, ''))}</span>`);
    if (c.hidden) chips.push(`<span class="chip">Hiding in ${esc(c.hidden.name)}</span>`);
    if (!G.power) chips.push('<span class="chip">Power cut</span>');
    const html = chips.join('');
    if ($('status').innerHTML !== html) $('status').innerHTML = html;
    if (this.subsTimer > 0) { this.subsTimer -= dt; if (this.subsTimer <= 0) $('subs').classList.remove('on'); }
    if (this.bannerTimer > 0) { this.bannerTimer -= dt; if (this.bannerTimer <= 0) $('banner').classList.remove('on'); }
  }

  prompt(key: string | null, label = '', progress = 0) {
    const el = $('prompt');
    if (!key) { if (this.promptKey) { el.classList.remove('on'); this.promptKey = ''; } return; }
    const k = `${key}|${label}`;
    if (k !== this.promptKey) {
      el.innerHTML = `<kbd>${esc(key)}</kbd> ${esc(label)}<i class="ring"></i>`;
      el.classList.add('on'); this.promptKey = k;
    }
    (el.querySelector('.ring') as HTMLElement).style.setProperty('--p', String(progress));
  }

  say(who: string, text: string, secs = 3.2) {
    $('subs').innerHTML = `<b>${esc(who)}</b> ${esc(text)}`;
    $('subs').classList.add('on');
    this.subsTimer = secs;
  }
  banner(text: string, secs = 3) {
    $('banner').textContent = text; $('banner').classList.add('on'); this.bannerTimer = secs;
  }
  napInfo(text: string | null) {
    const el = $('naptag');
    if (!text) { el.classList.remove('on'); return; }
    el.textContent = text; el.classList.add('on');
  }
  rhythm(on: boolean, beat = 0, streak = 0, patience = 3) {
    const el = $('rhythm');
    el.classList.toggle('on', on);
    if (!on) return;
    el.style.setProperty('--beat', String(beat));
    $('rhythm-info').textContent = `Chirp on the hop! ${'♥'.repeat(Math.max(0, patience))}  streak ${streak}/4`;
  }

  polaroid(title: string, caption: string, photo?: string) {
    const card = document.createElement('div');
    card.className = 'polaroid';
    card.innerHTML = `${photo ? `<img alt="" src="${photo}">` : '<div class="nophoto"></div>'}<b>${esc(title)}</b><span>${esc(caption)}</span>`;
    $('toasts').appendChild(card);
    setTimeout(() => card.classList.add('out'), 4200);
    setTimeout(() => card.remove(), 5000);
  }

  // --- overlays --------------------------------------------------------------------------
  toggleJournal(force?: boolean) {
    const el = $('journal');
    const on = force ?? el.hidden;
    el.hidden = !on;
    if (!on) return;
    const found = BEHAVIOURS.filter((b) => G.save.journal[b.id]);
    $('journal-count').textContent = `${found.length} / ${BEHAVIOURS.length} moments · stash under the bed: ${G.save.stash}`;
    $('journal-grid').innerHTML = BEHAVIOURS.map((b) => {
      const e = G.save.journal[b.id];
      if (!e) return '<figure class="locked"><div class="nophoto">?</div><figcaption>???</figcaption></figure>';
      const cap = esc(b.caption.replace('{name}', G.save.name));
      return `<figure>${e.photo ? `<img alt="" src="${e.photo}">` : '<div class="nophoto"></div>'}<figcaption><b>${esc(b.title)}</b>${cap}<small>Day ${e.day}</small></figcaption></figure>`;
    }).join('');
  }

  dayPage(data: { greeting: string; reaction: string; mess: number; naps: number; finds: string[]; bought: string[]; whims: Whim[] }, onNext: () => void) {
    const el = $('daypage');
    const photos = data.finds.slice(0, 6).map((id) => {
      const e = G.save.journal[id]; const b = BEHAVIOURS.find((x) => x.id === id);
      return `<figure>${e?.photo ? `<img alt="" src="${e.photo}">` : '<div class="nophoto"></div>'}<figcaption>${esc(b?.caption.replace('{name}', G.save.name) ?? id)}</figcaption></figure>`;
    }).join('');
    el.innerHTML = `
      <div class="page">
        <h2>Day ${G.save.day} <small>${esc(DAY_TYPE_NAMES[G.dayType])}</small></h2>
        <p class="greet">You greeted him: <b>${esc(data.greeting)}</b></p>
        <p class="quote">“${esc(data.reaction)}”</p>
        <ul class="facts">
          <li>Naps: <b>${data.naps}</b></li>
          <li>Things out of place: <b>${data.mess}</b> (tidied overnight)</li>
          <li>Whims: <b>${data.whims.filter((w) => w.have >= w.need).length} / ${data.whims.length}</b></li>
        </ul>
        ${photos ? `<div class="strip">${photos}</div>` : '<p class="quiet">A quiet day. Napping is a valid way to play.</p>'}
        ${data.bought.length ? `<p class="bought">He's buying something: <b>${esc(data.bought.join(', '))}</b></p>` : ''}
        <button id="next-day" type="button">Next morning</button>
      </div>`;
    el.hidden = false;
    ($('next-day') as HTMLButtonElement).onclick = () => { el.hidden = true; onNext(); };
    ($('next-day') as HTMLButtonElement).focus();
  }

  pauseMenu(on: boolean, onResume: () => void, onQuality: (q: string) => void) {
    const el = $('pause');
    el.hidden = !on;
    if (!on) return;
    const s = G.save.settings;
    const set = (id: string, v: string | number | boolean) => {
      const i = $(id) as HTMLInputElement;
      if (i.type === 'checkbox') i.checked = !!v; else i.value = String(v);
    };
    set('set-music', s.music); set('set-sfx', s.sfx); set('set-sens', s.sensitivity); set('set-invert', s.invertY);
    set('set-sprint', s.sprintToggle); set('set-creep', s.creepToggle); set('set-quality', s.quality); set('set-flash', s.reduceFlash); set('set-controls', s.showControls);
    const read = () => {
      s.music = +($('set-music') as HTMLInputElement).value; s.sfx = +($('set-sfx') as HTMLInputElement).value;
      s.sensitivity = +($('set-sens') as HTMLInputElement).value; s.invertY = ($('set-invert') as HTMLInputElement).checked;
      s.sprintToggle = ($('set-sprint') as HTMLInputElement).checked; s.creepToggle = ($('set-creep') as HTMLInputElement).checked;
      s.reduceFlash = ($('set-flash') as HTMLInputElement).checked;
      s.showControls = ($('set-controls') as HTMLInputElement).checked; this.syncControls();
      const q = ($('set-quality') as HTMLSelectElement).value as any;
      if (q !== s.quality) { s.quality = q; onQuality(q); }
      applySettings(); writeSave(G.save);
    };
    el.querySelectorAll('input,select').forEach((i) => ((i as HTMLInputElement).onchange = read));
    ($('resume') as HTMLButtonElement).onclick = onResume;
    ($('resume') as HTMLButtonElement).focus();
  }

  dream(on: boolean) { $('dream').classList.toggle('on', on); }
}

export function applySettings() {
  const s = G.save.settings;
  G.sfx.setVolumes(s.music, s.sfx);
  G.input.sensitivity = 0.0025 * s.sensitivity;
  G.input.invertY = s.invertY;
  G.cat.sprintToggle = s.sprintToggle;
  G.cat.creepToggle = s.creepToggle;
  G.hud?.syncControls();
}
