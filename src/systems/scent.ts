// Scent view (hold R): the world dims and smells glow. His things, food, the litter box,
// toys and the stranger cat on the balcony each leave a coloured trail.
import * as THREE from 'three/webgpu';
import { G } from '../game';
import { scentSpriteMaterial } from '../render/materials';

interface Source { name: string; hex: number; at: () => THREE.Vector3; journal?: string; sprites: THREE.Sprite[] }

export class Scent {
  private sources: Source[] = [];
  private group = new THREE.Group();
  private amount = 0;
  private t = 0;

  init() {
    const A = G.flat.A;
    const fixed = (v: THREE.Vector3) => () => v;
    const prop = (id: string, fallback: THREE.Vector3) => () => G.props.byId(id)?.mesh.position ?? fallback;
    const defs: Omit<Source, 'sprites'>[] = [
      { name: 'his hoodie', hex: 0xff6c9a, at: fixed(A.hoodie), journal: 'sniff-hoodie' },
      { name: 'his pillow', hex: 0xff6c9a, at: () => new THREE.Vector3(-3.8, 0.75, 4.1) },
      { name: 'his jacket', hex: 0xff6c9a, at: () => new THREE.Vector3(5.85, 1.3, 1.7) },
      { name: 'breakfast', hex: 0xffc83a, at: fixed(A.bowl) },
      { name: 'the litter box', hex: 0x7ee05a, at: fixed(A.litter) },
      { name: 'toy mouse', hex: 0x5ab4ff, at: prop('toy-mouse', A.spawn) },
      { name: 'a stranger cat', hex: 0xb07cff, at: () => new THREE.Vector3(-0.7, 0.2, -4.9) },
      { name: 'the pigeons', hex: 0xd0d0ff, at: () => new THREE.Vector3(-3.4, 1.05, -6.3) },
    ];
    for (const d of defs) {
      const mat = scentSpriteMaterial(d.hex);
      const sprites: THREE.Sprite[] = [];
      for (let i = 0; i < 7; i++) { const s = new THREE.Sprite(mat); s.scale.setScalar(0.08 + (i % 3) * 0.04); this.group.add(s); sprites.push(s); }
      this.sources.push({ ...d, sprites });
    }
    this.group.visible = false;
    G.scene.add(this.group);
  }

  update(dt: number, sniffing: boolean) {
    this.amount = THREE.MathUtils.damp(this.amount, sniffing ? 1 : 0, 6, dt);
    G.gfx.fx.scent.value = this.amount;
    this.group.visible = this.amount > 0.02;
    if (!this.group.visible) return;
    this.t += dt;
    const cat = G.cat.pos;
    for (const s of this.sources) {
      const p = s.at();
      s.sprites.forEach((sp, i) => {
        const ph = this.t * 0.6 + i * 0.9;
        const rise = (ph % 1.6) / 1.6;
        sp.position.set(p.x + Math.sin(ph * 2.1 + i) * 0.12, p.y + 0.05 + rise * 0.6, p.z + Math.cos(ph * 1.7 + i) * 0.12);
        sp.material.opacity = 1;
        sp.scale.setScalar((0.06 + (i % 3) * 0.035) * (1 - rise * 0.5) * this.amount);
      });
      if (sniffing && s.journal && cat.distanceTo(p) < 1.3) G.journal.log(s.journal);
    }
    if (sniffing && this.amount > 0.9) G.journal.log('sniff');
  }
}
