// Keyboard, mouse (pointer lock) and gamepad, merged into one intent per frame.
export interface Intent {
  moveX: number; moveY: number;   // -1..1, camera relative (y = forward)
  lookX: number; lookY: number;   // radians this frame
  sprint: boolean; creep: boolean; sprintPressed: boolean; creepPressed: boolean;
  jumpHeld: boolean; swat: boolean; meow: boolean; loafPressed: boolean; fastForward: boolean;
  interact: boolean; interactPressed: boolean; sniff: boolean; groom: boolean; blink: boolean;
}

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseDX = 0; private mouseDY = 0;
  private clicked = false;
  private prevPad: boolean[] = [];
  locked = false;
  sensitivity = 0.0025;
  invertY = false;
  /** last device used, for prompts */
  device: 'keys' | 'pad' = 'keys';

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.device = 'keys';
      if (e.repeat) return;
      this.keys.add(e.code); this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft', 'F3', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) { Promise.resolve(canvas.requestPointerLock?.()).catch(() => {}); return; }
      if (e.button === 0) this.clicked = true;
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
  }

  lock() { if (!this.locked) Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {}); }

  read(dt: number): Intent {
    const k = (c: string) => this.keys.has(c);
    const p = (c: string) => this.pressed.has(c);
    let mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    let my = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
    let lx = this.mouseDX * this.sensitivity + ((k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0)) * 2.2 * dt;
    let ly = this.mouseDY * this.sensitivity + ((k('ArrowDown') ? 1 : 0) - (k('ArrowUp') ? 1 : 0)) * 1.4 * dt;
    let sprint = k('ShiftLeft') || k('ShiftRight');
    let sprintPressed = p('ShiftLeft') || p('ShiftRight');
    let creep = k('ControlLeft') || k('KeyC');
    let creepPressed = p('ControlLeft') || p('KeyC');
    let jumpHeld = k('Space');
    let swat = this.clicked || p('KeyE');
    let meow = p('KeyQ');
    let loafPressed = p('KeyZ');
    let interact = k('KeyF');
    let interactPressed = p('KeyF');
    let sniff = k('KeyR');
    let groom = p('KeyG');
    let blink = p('KeyB');
    let fastForward = k('KeyT');

    const pad = navigator.getGamepads?.().find((g) => g && g.connected);
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      const edge = (i: number) => b(i) && !this.prevPad[i];
      if (pad.buttons.some((x) => x.pressed) || pad.axes.some((a) => Math.abs(a) > 0.3)) this.device = 'pad';
      mx += dz(pad.axes[0]); my -= dz(pad.axes[1]);
      lx += dz(pad.axes[2]) * 2.6 * dt; ly += dz(pad.axes[3]) * 1.8 * dt;
      sprint ||= b(5) || b(7); sprintPressed ||= edge(5) || edge(7);
      creep ||= b(6); creepPressed ||= edge(6);
      jumpHeld ||= b(0); swat ||= edge(2); meow ||= edge(3); loafPressed ||= edge(1);
      interact ||= b(4); interactPressed ||= edge(4);
      sniff ||= b(10); groom ||= edge(12); blink ||= edge(13);
      fastForward ||= b(15);
      this.prevPad = pad.buttons.map((x) => x.pressed);
    }
    if (this.invertY) ly = -ly;

    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.mouseDX = 0; this.mouseDY = 0; this.clicked = false; this.pressed.clear();
    return { moveX: mx, moveY: my, lookX: lx, lookY: ly, sprint, creep, sprintPressed, creepPressed, jumpHeld, swat, meow, loafPressed, fastForward, interact, interactPressed, sniff, groom, blink };
  }

  /** Consume one-shot keys that the UI handles. */
  consume(code: string) { const had = this.pressed.has(code); this.pressed.delete(code); return had; }
  padButtonEdge(i: number) {
    const pad = navigator.getGamepads?.().find((g) => g && g.connected);
    return !!pad && !!pad.buttons[i]?.pressed && !this.prevPad[i];
  }
}
