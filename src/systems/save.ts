// Local save (localStorage). Saved when a day ends and whenever the cat naps.
export interface Settings {
  music: number; sfx: number; sensitivity: number; invertY: boolean;
  sprintToggle: boolean; creepToggle: boolean; quality: 'auto' | 'high' | 'low'; reduceFlash: boolean; showControls: boolean;
}
export interface JournalEntry { day: number; photo?: string }
export interface SaveData {
  v: 1;
  name: string;
  coat: string;
  day: number;
  journal: Record<string, JournalEntry>;
  tallies: Record<string, number>;
  unlocked: string[];
  friendship: number;
  lastBlinkDay: number;
  stash: number;
  settings: Settings;
  mid: { day: number; hour: number; pos: [number, number, number] } | null;
}

const KEY = 'nine-to-five-save-v1';

export const DEFAULT_SETTINGS: Settings = {
  music: 0.7, sfx: 1, sensitivity: 1, invertY: false, sprintToggle: false, creepToggle: false, quality: 'auto', reduceFlash: false, showControls: true,
};

export function freshSave(): SaveData {
  return { v: 1, name: 'Mochi', coat: 'ginger', day: 1, journal: {}, tallies: {}, unlocked: [], friendship: 0, lastBlinkDay: 0, stash: 0, settings: { ...DEFAULT_SETTINGS }, mid: null };
}

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d.v !== 1) return null;
    d.settings = { ...DEFAULT_SETTINGS, ...d.settings };
    return d;
  } catch { return null; }
}

export function writeSave(d: SaveData) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); }
  catch {
    // storage full: drop the oldest photos and try again
    const entries = Object.entries(d.journal).filter(([, e]) => e.photo).sort((a, b) => a[1].day - b[1].day);
    for (const [, e] of entries.slice(0, Math.ceil(entries.length / 2))) delete e.photo;
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* give up quietly */ }
  }
}

export function clearSave() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

export function tally(d: SaveData, key: string, n = 1) { d.tallies[key] = (d.tallies[key] ?? 0) + n; return d.tallies[key]; }
