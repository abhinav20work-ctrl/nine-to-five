// Thin wrapper around Rapier: fixed-step world, static colliders, knockable props.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';

export type R = typeof RAPIER;
export type PropKind = 'soft' | 'hard' | 'glass' | 'paper';

export interface PropOpts {
  mass: number;
  kind: PropKind;
  shape?: 'box' | 'ball' | 'cylinder';
  colliders?: RAPIER.ColliderDesc[];
  id?: string;
  /** held in place (on a rail, a holder, a hook) until swatted */
  pinned?: boolean;
  breakable?: boolean;
  carryable?: boolean;
  /** an "extra" (shard, treat, kibble) removed when the flat is tidied overnight */
  temporary?: boolean;
  friction?: number;
}

export interface Prop extends Required<Pick<PropOpts, 'mass' | 'kind'>> {
  id: string;
  mesh: THREE.Object3D;
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  pinned: boolean;
  wasPinned: boolean;
  breakable: boolean;
  carryable: boolean;
  temporary: boolean;
  broken: boolean;
  held: boolean;
  home: { p: THREE.Vector3; q: THREE.Quaternion };
  fallStart: number | null;
}

export class Physics {
  R!: R;
  world!: RAPIER.World;
  events!: RAPIER.EventQueue;
  props: Prop[] = [];
  /** colliders that let light through (window glass), ignored by sun rays */
  glass = new Set<number>();
  /** tags on static colliders: 'climb' (curtains, sisal posts) */
  tags = new Map<number, string>();
  private colliderToProp = new Map<number, Prop>();
  private acc = 0;
  readonly dt = 1 / 60;
  private nextId = 0;
  onImpact: (prop: Prop, force: number) => void = () => {};
  /** a prop fell from a height and came to rest lower down (mug off the table…) */
  onKnock: (prop: Prop, drop: number) => void = () => {};

  async init() {
    await RAPIER.init();
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.dt;
    this.events = new RAPIER.EventQueue(true);
  }

  /** Fixed box, centre + half extents, optional yaw. */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw = 0, friction = 0.8) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const desc = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(friction);
    return this.world.createCollider(desc);
  }

  cylinder(cx: number, cy: number, cz: number, halfH: number, r: number) {
    return this.world.createCollider(this.R.ColliderDesc.cylinder(halfH, r).setTranslation(cx, cy, cz).setFriction(0.8));
  }

  tag(c: RAPIER.Collider, t: string) { this.tags.set(c.handle, t); return c; }

  /** Dynamic prop. Shape is built from the mesh bounding box unless given. */
  addProp(mesh: THREE.Object3D, opts: PropOpts): Prop {
    mesh.updateMatrixWorld(true);
    const p = mesh.position, q = mesh.quaternion;
    const desc = (opts.pinned ? this.R.RigidBodyDesc.fixed() : this.R.RigidBodyDesc.dynamic())
      .setTranslation(p.x, p.y, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.15).setAngularDamping(0.4).setCanSleep(true).setCcdEnabled(opts.mass < 0.1);
    const body = this.world.createRigidBody(desc);
    const descs: RAPIER.ColliderDesc[] = opts.colliders ?? [];
    if (descs.length === 0) {
      const saved = mesh.quaternion.clone();
      mesh.quaternion.identity(); mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      mesh.quaternion.copy(saved); mesh.updateMatrixWorld(true);
      const size = box.getSize(new THREE.Vector3());
      const off = box.getCenter(new THREE.Vector3()).sub(mesh.position);
      if (opts.shape === 'ball') descs.push(this.R.ColliderDesc.ball(Math.max(size.x, size.y, size.z) / 2));
      else if (opts.shape === 'cylinder') descs.push(this.R.ColliderDesc.cylinder(size.y / 2, Math.max(size.x, size.z) / 2).setTranslation(off.x, off.y, off.z));
      else descs.push(this.R.ColliderDesc.cuboid(Math.max(0.004, size.x / 2), Math.max(0.004, size.y / 2), Math.max(0.004, size.z / 2)).setTranslation(off.x, off.y, off.z));
    }
    const each = opts.mass / descs.length;
    const prop: Prop = {
      id: opts.id ?? `prop${this.nextId++}`, mesh, body, colliders: [], kind: opts.kind, mass: opts.mass,
      pinned: !!opts.pinned, wasPinned: !!opts.pinned, breakable: !!opts.breakable, carryable: !!opts.carryable,
      temporary: !!opts.temporary, broken: false, held: false,
      home: { p: mesh.position.clone(), q: mesh.quaternion.clone() }, fallStart: null,
    };
    for (const d of descs) {
      d.setMass(each).setFriction(opts.friction ?? 0.6).setRestitution(opts.kind === 'soft' ? 0.05 : 0.25)
        .setActiveEvents(this.R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(opts.mass * 6);
      const c = this.world.createCollider(d, body);
      prop.colliders.push(c);
      this.colliderToProp.set(c.handle, prop);
    }
    this.props.push(prop);
    return prop;
  }

  propOf(collider: RAPIER.Collider): Prop | undefined { return this.colliderToProp.get(collider.handle); }
  byId(id: string) { return this.props.find((p) => p.id === id); }

  /** A pinned prop comes loose (towel off the rail, sock off the drying rack). */
  release(p: Prop) {
    if (!p.pinned) return;
    p.pinned = false;
    p.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    p.body.wakeUp();
  }

  /** Remove a prop's body from the simulation without deleting it (broken, picked up). */
  setActive(p: Prop, on: boolean) {
    p.body.setEnabled(on);
    if (on) p.body.wakeUp();
  }

  remove(p: Prop) {
    for (const c of p.colliders) this.colliderToProp.delete(c.handle);
    this.world.removeRigidBody(p.body);
    p.mesh.removeFromParent();
    this.props.splice(this.props.indexOf(p), 1);
  }

  /** Overnight tidy-up: every prop back home, extras swept away. */
  resetAll() {
    for (const p of [...this.props]) {
      if (p.temporary) { this.remove(p); continue; }
      p.broken = false; p.held = false; p.mesh.visible = true; p.fallStart = null;
      p.body.setEnabled(true);
      if (p.wasPinned && !p.pinned) { p.body.setBodyType(this.R.RigidBodyType.Fixed, false); p.pinned = true; }
      p.body.setTranslation(p.home.p, false);
      p.body.setRotation(p.home.q, false);
      if (!p.pinned) { p.body.setLinvel({ x: 0, y: 0, z: 0 }, false); p.body.setAngvel({ x: 0, y: 0, z: 0 }, false); p.body.sleep(); }
      p.mesh.position.copy(p.home.p); p.mesh.quaternion.copy(p.home.q);
    }
  }

  /** How many props are noticeably out of place. */
  displaced(): number {
    let n = 0;
    for (const p of this.props) {
      if (p.temporary) continue;
      if (p.broken) { n++; continue; }
      const t = p.body.translation();
      if (Math.hypot(t.x - p.home.p.x, t.y - p.home.p.y, t.z - p.home.p.z) > 0.35) n++;
    }
    return n;
  }

  /** Advance with a fixed timestep; returns the number of steps taken. */
  step(frameDt: number, beforeStep: (dt: number) => void): number {
    this.acc = Math.min(this.acc + frameDt, 0.2);
    let n = 0;
    while (this.acc >= this.dt) {
      beforeStep(this.dt);
      this.world.step(this.events);
      this.events.drainContactForceEvents((ev) => {
        const a = this.colliderToProp.get(ev.collider1());
        const b = this.colliderToProp.get(ev.collider2());
        const f = ev.totalForceMagnitude();
        if (a) this.onImpact(a, f);
        if (b) this.onImpact(b, f);
      });
      this.acc -= this.dt;
      n++;
    }
    return n;
  }

  /** Copy body transforms to meshes (only for bodies that are awake). */
  sync() {
    for (const p of this.props) {
      if (p.held || p.broken || p.pinned || p.body.isSleeping()) continue;
      const t = p.body.translation(), r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      const vy = p.body.linvel().y;
      if (p.fallStart === null && vy < -1.0) p.fallStart = t.y;
      else if (p.fallStart !== null && Math.abs(vy) < 0.15) {
        const drop = p.fallStart - t.y + 0.1;
        if (drop > 0.35) this.onKnock(p, drop);
        p.fallStart = null;
      }
      // anything that escaped the flat goes back home
      if (t.y < -2) { p.body.setTranslation(p.home.p, true); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    }
  }

  awakeCount() { let n = 0; for (const p of this.props) if (!p.pinned && !p.broken && !p.body.isSleeping()) n++; return n; }
}
