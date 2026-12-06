// Shared game state. Systems read and write it through the `G` singleton set up in main.ts.
import type * as THREE from 'three/webgpu';
import type { Physics } from './physics';
import type { Flat } from './world/flat';
import type { Props } from './world/props';
import type { CatController } from './cat/catController';
import type { Sfx } from './audio';
import type { Hud } from './systems/hud';
import type { Journal } from './systems/journal';
import type { SaveData } from './systems/save';
import type { CameraRig } from './cameraRig';
import type { Renderer } from './render/renderer';
import type { Daylight } from './world/daylight';
import type { Input } from './input';

export type DayType = 'normal' | 'rainy' | 'parcel' | 'power-cut' | 'laundry';
export const DAY_TYPE_NAMES: Record<DayType, string> = {
  normal: 'A sunny workday', rainy: 'Rainy day', parcel: 'Parcel day', 'power-cut': 'Power-cut day', laundry: 'Wash day',
};

export interface GameState {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  phys: Physics;
  flat: Flat;
  props: Props;
  cat: CatController;
  sfx: Sfx;
  hud: Hud;
  journal: Journal;
  save: SaveData;
  rig: CameraRig;
  gfx: Renderer;
  day: Daylight;
  input: Input;
  hour: number;
  dayType: DayType;
  phase: 'menu' | 'intro' | 'play' | 'homecoming' | 'journal';
  paused: boolean;
  /** special messes made today (besides knocked-over props) */
  mess: Set<string>;
  napsToday: Set<string>;
  findsToday: string[];
  greeting: string | null;
  time: number;
  /** read-only clock speed for systems (x1 normally, x40 asleep) */
  timeScale: number;
  power: boolean;
}

export const G = {} as GameState;

/** Seeded RNG for per-day choices (whims, day type) so a day is stable across reloads. */
export function rng(seed: number) {
  let s = (seed * 2654435761) % 2147483647 || 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export const fmtHour = (h: number) => {
  const hh = Math.floor(h), mm = Math.floor((h % 1) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};
