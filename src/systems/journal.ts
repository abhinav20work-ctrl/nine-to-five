// The Cat Journal: his phone album. Every newly discovered behaviour snaps a real photo of
// the moment (a frame of the game) with his caption.
import { G } from '../game';
import { tally, writeSave } from './save';

export interface Behaviour { id: string; title: string; caption: string; cat: 'mischief' | 'comfort' | 'play' }

export const BEHAVIOURS: Behaviour[] = [
  { id: 'zoomies', title: 'Zoomies', caption: '3 a.m. energy, at noon.', cat: 'play' },
  { id: 'golden-zoomies', title: 'Golden-hour zoomies', caption: 'Golden hour = race track.', cat: 'play' },
  { id: 'skid', title: 'Tile drift', caption: 'Drifted round the kitchen. Again.', cat: 'play' },
  { id: 'big-jump', title: 'Big jump', caption: 'Wiggled. Launched. Stuck the landing (mostly).', cat: 'play' },
  { id: 'scramble', title: 'Scramble', caption: 'Missed. Scrambled. Pretended it was on purpose.', cat: 'play' },
  { id: 'climb-curtain', title: 'Curtain climber', caption: 'Who said curtains are ladders?', cat: 'mischief' },
  { id: 'climb-post', title: 'Pole climber', caption: 'Up the sisal like a firefighter.', cat: 'play' },
  { id: 'cat-tree-top', title: 'Top of the tree', caption: '{name}, queen of the cat tree.', cat: 'comfort' },
  { id: 'fridge-top', title: 'Fridge summit', caption: 'Found you on the fridge. HOW.', cat: 'play' },
  { id: 'bookshelf-top', title: 'Bookshelf lookout', caption: 'Supervising from the top shelf.', cat: 'play' },
  { id: 'knock-off', title: 'Gravity test', caption: 'It was on the table. It is now not on the table.', cat: 'mischief' },
  { id: 'mug-broken', title: 'RIP mug', caption: 'My favourite mug. Gone.', cat: 'mischief' },
  { id: 'meow', title: 'Conversation', caption: 'Talks more than my coworkers.', cat: 'play' },
  { id: 'bathroom-echo', title: 'Bathroom concert', caption: 'Best acoustics in the flat.', cat: 'play' },
  { id: 'chatter', title: 'Ekekekek', caption: 'Chattering at the pigeons again.', cat: 'play' },
  { id: 'pigeon-photo', title: 'Pigeon portrait', caption: 'The pigeons posed. So did {name}.', cat: 'play' },
  { id: 'sniff', title: 'Sniffing the invisible', caption: 'Smelling something I cannot see.', cat: 'comfort' },
  { id: 'sniff-hoodie', title: 'Found my hoodie', caption: 'Always finds my hoodie.', cat: 'comfort' },
  { id: 'knead', title: 'Making biscuits', caption: 'Biscuit factory is open.', cat: 'comfort' },
  { id: 'groom', title: 'Spa day', caption: 'Very busy. Very important.', cat: 'comfort' },
  { id: 'loaf', title: 'A perfect loaf', caption: 'Freshly baked.', cat: 'comfort' },
  { id: 'nap', title: 'Out cold', caption: 'Asleep in 0.3 seconds.', cat: 'comfort' },
  { id: 'sunbeam-nap', title: 'Sunbeam nap', caption: 'Following the sun around the flat.', cat: 'comfort' },
  { id: 'deep-nap', title: 'Deep sleep', caption: 'Dreaming of giant moths again?', cat: 'comfort' },
  { id: 'stretch', title: 'The big stretch', caption: 'Post-nap yoga.', cat: 'comfort' },
  { id: 'if-it-fits', title: 'If it fits', caption: 'If it fits, {name} sits.', cat: 'comfort' },
  { id: 'pounce', title: 'Ambush!', caption: 'Ambush from the box!', cat: 'play' },
  { id: 'scratch-post', title: 'Good scratching', caption: 'Using the post! Good cat!', cat: 'comfort' },
  { id: 'scratch-sofa', title: 'Sofa scratch', caption: '...the sofa. Again.', cat: 'mischief' },
  { id: 'laptop', title: 'Warm laptop', caption: 'My laptop: warm and occupied.', cat: 'comfort' },
  { id: 'keyboard', title: 'Important email', caption: "{name} sent an email: 'jjjjjjjjjjkkk'.", cat: 'mischief' },
  { id: 'sink', title: 'Sink cat', caption: 'Found you in the sink AGAIN?', cat: 'comfort' },
  { id: 'toilet-paper', title: 'Paper trail', caption: 'We are out of toilet paper. Somehow.', cat: 'mischief' },
  { id: 'towel', title: 'Towel down', caption: 'The towel is now a bed.', cat: 'mischief' },
  { id: 'tv-birds', title: 'Bird TV', caption: 'Stepped on the remote. Watched birds.', cat: 'play' },
  { id: 'cupboard', title: 'Among the pans', caption: 'Hiding with the saucepans.', cat: 'mischief' },
  { id: 'all-cupboards', title: 'Every cupboard', caption: 'Every. Single. Cupboard. Open.', cat: 'mischief' },
  { id: 'dig-plant', title: 'Gardener', caption: 'The plant had it coming.', cat: 'mischief' },
  { id: 'steal-sock', title: 'Sock thief', caption: 'Where do my socks GO?', cat: 'mischief' },
  { id: 'stash', title: 'Secret stash', caption: 'Found your secret stash under the bed.', cat: 'mischief' },
  { id: 'hair-tie', title: 'Under the fridge', caption: "So THAT's where my hair ties go.", cat: 'mischief' },
  { id: 'water-bowl', title: 'Bowl tipped', caption: 'Water bowl: tipped. Floor: wet.', cat: 'mischief' },
  { id: 'eat', title: 'Breakfast', caption: 'Breakfast of champions.', cat: 'comfort' },
  { id: 'fountain', title: 'Fountain sips', caption: 'Moving water is better water.', cat: 'comfort' },
  { id: 'tap-sip', title: 'Tap water', caption: 'Has a fountain. Drinks from the tap.', cat: 'mischief' },
  { id: 'litter-sprint', title: 'Post-litter sprint', caption: 'The famous post-litter sprint.', cat: 'play' },
  { id: 'vacuum-scared', title: 'Vacuum: 1, cat: 0', caption: 'The vacuum wins round one.', cat: 'play' },
  { id: 'vacuum-ride', title: 'Ride along', caption: 'Brave enough to ride the vacuum!', cat: 'play' },
  { id: 'pet-cam', title: 'Pet-cam wave', caption: 'Posed for the pet cam at lunch.', cat: 'comfort' },
  { id: 'treat', title: 'Lunch treat', caption: 'Treat delivered. Treat destroyed.', cat: 'comfort' },
  { id: 'slow-blink', title: 'Slow blink', caption: 'Slow blinks with the cat across the street.', cat: 'comfort' },
  { id: 'friends', title: 'Best friends', caption: '{name} has a friend across the street.', cat: 'comfort' },
  { id: 'light-chase', title: 'Light hunter', caption: 'Hunting the sparkle on the wall.', cat: 'play' },
  { id: 'moth', title: 'Moth hunter', caption: 'There was a moth. There is no moth.', cat: 'play' },
  { id: 'under-bed', title: 'Dust bunny', caption: 'Came out from under the bed all dusty.', cat: 'comfort' },
  { id: 'parcel-box', title: 'The real present', caption: 'The parcel was for me. The box was for you.', cat: 'comfort' },
  { id: 'rain-window', title: 'Rain watching', caption: 'Rainy day, window seat.', cat: 'comfort' },
  { id: 'flour', title: 'Flour power', caption: 'Why are you... white?', cat: 'mischief' },
  { id: 'puzzle-feeder', title: 'Puzzle solved', caption: 'Kibble puzzle: solved, one piece at a time.', cat: 'play' },
  { id: 'pillow', title: 'His pillow', caption: 'My pillow is apparently yours now.', cat: 'comfort' },
  { id: 'hoodie', title: 'Hoodie nap', caption: 'My hoodie. Your bed.', cat: 'comfort' },
  { id: 'hammock', title: 'Hammock life', caption: 'Using the hammock I bought! Finally!', cat: 'comfort' },
  { id: 'perch', title: 'Window perch', caption: 'The new perch is a hit.', cat: 'comfort' },
  { id: 'chaos-chain', title: 'Lost and found', caption: 'Dug under the sofa. Found the toy mouse from 2024.', cat: 'mischief' },
  { id: 'balcony', title: 'Fresh air', caption: 'Balcony patrol.', cat: 'play' },
  { id: 'fly-catch', title: 'Fly swatter', caption: 'There was a fly. {name} handled it.', cat: 'play' },
  { id: 'piano', title: 'Paw recital', caption: 'Someone played the floor piano. Loudly.', cat: 'play' },
  { id: 'piano-scale', title: 'Perfect scale', caption: 'Do-re-mi-fa... is {name} a prodigy?', cat: 'play' },
  { id: 'fish-tv', title: 'Fish TV', caption: 'Watched the fish for an hour. The fish watched back.', cat: 'comfort' },
  { id: 'tank-tap', title: 'Tap tap tap', caption: 'Please stop tapping the fish tank.', cat: 'mischief' },
  { id: 'mouse-hunt', title: 'Great hunter', caption: 'Caught the wind-up mouse. Proud. So proud.', cat: 'play' },
  { id: 'yarn', title: 'Yarn everywhere', caption: 'The yarn is now a spider web across the hall.', cat: 'mischief' },
  { id: 'gift', title: 'A gift', caption: 'Brought me a sock. Thank you?', cat: 'comfort' },
];
const BY_ID = new Map(BEHAVIOURS.map((b) => [b.id, b]));

export class Journal {
  private pending: string[] = [];
  private cooldown = 0;

  title(id: string) { return BY_ID.get(id)?.title ?? id; }
  caption(id: string) { return (BY_ID.get(id)?.caption ?? '').replace('{name}', G.save.name); }
  has(id: string) { return !!G.save.journal[id]; }
  count() { return Object.keys(G.save.journal).length; }

  /** Something the cat just did. Counts toward whims/progression; new ones get a photo. */
  log(id: string) {
    if (G.phase !== 'play' && G.phase !== 'homecoming') return;
    tally(G.save, `b:${id}`);
    G.hud.whimProgress(id);
    if (!BY_ID.has(id)) return;
    if (!G.findsToday.includes(id)) G.findsToday.push(id);
    if (this.has(id) || this.pending.includes(id)) return;
    G.save.journal[id] = { day: G.save.day };
    this.pending.push(id);
  }

  update(dt: number) { this.cooldown -= dt; }

  /** Called right after a frame is rendered: snap the photo while the canvas is fresh. */
  capture(canvas: HTMLCanvasElement) {
    if (!this.pending.length || this.cooldown > 0) return;
    const id = this.pending.shift()!;
    this.cooldown = 1.2;
    let photo: string | undefined;
    try {
      const w = 240, h = Math.round((240 * canvas.height) / canvas.width);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(canvas, 0, 0, w, h);
      photo = c.toDataURL('image/jpeg', 0.72);
      if (photo.length < 2000) photo = undefined; // blank frame
    } catch { photo = undefined; }
    G.save.journal[id] = { day: G.save.day, photo };
    G.sfx.shutter();
    G.gfx.fx.flash.value = G.save.settings.reduceFlash ? 0.08 : 0.35;
    G.hud.polaroid(this.title(id), this.caption(id), photo);
    writeSave(G.save);
  }
}
