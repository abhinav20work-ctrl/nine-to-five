// Cat movement on a Rapier kinematic character controller.
// Verbs: trot, creep, zoomies (skids on tiles), wiggle-charged jump, scramble up ledges,
// climb curtains and sisal posts, swat, loaf/nap, plus timed actions (knead, groom…).
import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Physics, Prop } from '../physics';
import { CatModel, CAT_RADIUS, Coat, Pose } from './catModel';
import type { Intent } from '../input';
import type { Flat, HideSpot } from '../world/flat';
import { inRect } from '../world/flat';

const SPEED = { creep: 0.55, trot: 1.5, zoom: 5.2 };
const GRAVITY = 15;
const JUMP_MIN = 2.6, JUMP_MAX = 5.4;
const WIGGLE_TIME = 0.75;
const CLIMB_SPEED = 0.95;

export interface CatEvents {
  onJump(charge: number, pounce: boolean): void;
  onLand(impact: number, airTime: number, pounce: boolean): void;
  onSwat(hit: Prop | null): void;
  onSkid(): void;
  onScramble(): void;
  onClimb(): void;
}

interface Action { pose: Pose; t: number; dur: number; lock: boolean; done?: () => void }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();

export class CatController {
  model: CatModel;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  private cc: RAPIER.KinematicCharacterController;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = Math.PI;
  grounded = false;
  pose: Pose = 'idle';
  wiggle = 0;
  idleTime = 0;
  napping = false;
  resting = false;          // loaf toggled on
  restTime = 0;
  climbing = false;
  hidden: HideSpot | null = null;
  carrying: Prop | null = null;
  energy = 0.7;
  buffs = { rested: 0, sprint: 0, golden: false };
  /** collider handle → velocity of moving platforms (the robot vacuum) */
  platforms = new Map<number, THREE.Vector3>();
  groundHandle = -1;
  speed = 0;
  sprintToggle = false;
  creepToggle = false;
  private sprintOn = false;
  private creepOn = false;
  private action: Action | null = null;
  private wasJumpHeld = false;
  private turnRate = 0;
  private skidCooldown = 0;
  private airTime = 0;
  private jumpLock = 0;
  private snapping = true;
  private pounce = false;
  private scrambleT = 0;
  private climbDir = new THREE.Vector3();
  private climbHandle = -1;
  private push = new THREE.Vector3();
  private ray: RAPIER.Ray;
  private probe: RAPIER.Ball;

  constructor(private phys: Physics, private flat: Flat, private scene: THREE.Scene, spawn: THREE.Vector3, private ev: CatEvents, coat?: Coat) {
    const R = phys.R;
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z));
    this.collider = phys.world.createCollider(R.ColliderDesc.ball(CAT_RADIUS).setFriction(0), this.body);
    this.cc = phys.world.createCharacterController(0.01);
    this.cc.enableAutostep(0.07, 0.05, false);
    this.cc.enableSnapToGround(0.05);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.cc.setCharacterMass(4.5);
    this.pos.copy(spawn);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.probe = new R.Ball(0.08);
    this.model = new CatModel(coat);
    scene.add(this.model.root);
  }

  setCoat(coat: Coat) {
    this.scene.remove(this.model.root);
    this.model = new CatModel(coat);
    this.scene.add(this.model.root);
  }

  teleport(p: THREE.Vector3, yaw?: number) {
    this.pos.copy(p); this.vel.set(0, 0, 0);
    this.body.setTranslation(p, true); this.body.setNextKinematicTranslation(p);
    if (yaw !== undefined) this.yaw = yaw;
    this.climbing = false; this.resting = false; this.action = null;
  }

  playAction(pose: Pose, dur: number, lock = true, done?: () => void) { this.action = { pose, t: 0, dur, lock, done }; this.resting = false; }
  get busy() { return this.action !== null; }
  get actionPose() { return this.action?.pose ?? null; }
  addPush(x: number, z: number) { this.push.x += x; this.push.z += z; }
  startle() {
    this.playAction('startle', 0.55);
    this.vel.y = 2.4; this.grounded = false; this.jumpLock = 0.12;
    this.vel.x -= Math.sin(this.yaw) * 1.2; this.vel.z -= Math.cos(this.yaw) * 1.2;
  }

  private floorFriction(): number {
    const { x, z, y } = this.pos;
    if (y > CAT_RADIUS + 0.05) return 9;                 // furniture tops
    for (const fz of this.flat.floorZones) if (inRect(fz.r, x, z)) return fz.f;
    return 8;                                            // wood
  }

  get speedMul() {
    return (this.buffs.rested > 0 ? 1.12 : 1) * (this.buffs.golden ? 1.1 : 1) * (this.buffs.sprint > 0 ? 1.15 : 1) * (this.energy < 0.15 ? 0.8 : 1);
  }

  update(dt: number, intent: Intent, camYaw: number) {
    // input toggles (accessibility: hold or toggle)
    if (this.sprintToggle) { if (intent.sprintPressed) this.sprintOn = !this.sprintOn; } else this.sprintOn = intent.sprint;
    if (this.creepToggle) { if (intent.creepPressed) this.creepOn = !this.creepOn; } else this.creepOn = intent.creep;
    const sprint = this.sprintOn || this.buffs.sprint > 0, creep = this.creepOn && !sprint;
    if (intent.loafPressed) this.resting = !this.resting && this.grounded;

    // --- desired horizontal velocity (camera relative) -------------------------------
    const fwd = _f.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = _r.set(-fwd.z, 0, fwd.x);
    const wish = _w.set(0, 0, 0).addScaledVector(fwd, intent.moveY).addScaledVector(right, intent.moveX);
    let moving = wish.lengthSq() > 0.01;
    const act = this.action;
    if (act) {
      act.t += dt;
      const cancel = !act.lock ? moving || intent.jumpHeld : act.t > 0.35 && (moving || intent.jumpHeld) && act.pose !== 'startle';
      if (act.t >= act.dur || cancel) { this.action = null; act.done?.(); }
    }
    if (this.action) { moving = false; wish.set(0, 0, 0); }
    if (moving || intent.jumpHeld) this.resting = false;
    const loafing = this.resting && this.grounded && !moving;

    // --- climbing ---------------------------------------------------------------------------
    if (this.climbing) { this.updateClimb(dt, intent, wish); this.finishPose(dt, sprint, creep, false, loafing); return; }

    const charging = intent.jumpHeld && this.grounded && !this.action;
    let top = (sprint ? SPEED.zoom : creep ? SPEED.creep : SPEED.trot) * this.speedMul;
    if (this.carrying) top = Math.min(top, SPEED.trot * 1.4);
    if (charging || loafing) top = 0;
    wish.multiplyScalar(top);

    const horiz = _h.set(this.vel.x, 0, this.vel.z);
    const k = this.grounded ? this.floorFriction() : 1.2;
    const before = horiz.length();
    horiz.lerp(wish, 1 - Math.exp(-k * dt));
    if (this.grounded && before > 3 && k < 3.5 && moving && horiz.dot(wish) / (horiz.length() * wish.length() + 1e-6) < 0.3 && this.skidCooldown <= 0) {
      this.ev.onSkid(); this.skidCooldown = 0.6;
    }
    this.skidCooldown -= dt;
    this.vel.x = horiz.x; this.vel.z = horiz.z;
    if (sprint && this.grounded && before > 2) this.energy = Math.max(0, this.energy - dt * (this.buffs.golden ? 0.004 : 0.012));

    // --- wiggle-charged jump ------------------------------------------------------------
    if (charging) this.wiggle = Math.min(1, this.wiggle + dt / WIGGLE_TIME);
    if (this.wasJumpHeld && !intent.jumpHeld && this.grounded && !this.action) {
      const c = this.wiggle;
      const jmax = JUMP_MAX * (this.buffs.rested > 0 ? 1.1 : 1);
      this.vel.y = THREE.MathUtils.lerp(JUMP_MIN, jmax, c);
      const boost = 0.6 + c * 1.4;
      this.vel.x += Math.sin(this.yaw) * boost; this.vel.z += Math.cos(this.yaw) * boost;
      this.grounded = false; this.jumpLock = 0.15;
      this.pounce = !!this.hidden;
      this.resting = false;
      this.ev.onJump(c, this.pounce);
    }
    if (!intent.jumpHeld) this.wiggle = 0;
    this.wasJumpHeld = intent.jumpHeld;

    // --- gravity + collide-and-slide ----------------------------------------------------
    this.vel.y -= GRAVITY * dt;
    this.jumpLock -= dt;
    this.scrambleT -= dt;
    const wantSnap = this.vel.y <= 0 && this.jumpLock <= 0;
    if (wantSnap !== this.snapping) { if (wantSnap) this.cc.enableSnapToGround(0.05); else this.cc.disableSnapToGround(); this.snapping = wantSnap; }
    const plat = this.grounded ? this.platforms.get(this.groundHandle) : undefined;
    const desired = {
      x: this.vel.x * dt + this.push.x + (plat ? plat.x * dt : 0),
      y: this.vel.y * dt,
      z: this.vel.z * dt + this.push.z + (plat ? plat.z * dt : 0),
    };
    this.push.set(0, 0, 0);
    this.bodyProbe(desired, dt);
    this.cc.computeColliderMovement(this.collider, desired);
    const m = this.cc.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.jumpLock <= 0 && this.cc.computedGrounded();

    // climbable surface in front while pushing into it?
    if (!this.action) {
      for (let i = 0; i < this.cc.numComputedCollisions(); i++) {
        const c = this.cc.computedCollision(i)?.collider;
        if (!c || this.phys.tags.get(c.handle) !== 'climb') continue;
        const ct = c.translation();
        const dir = _v.set(ct.x - this.pos.x, 0, ct.z - this.pos.z);
        if (dir.lengthSq() < 1e-6) continue;
        dir.normalize();
        const along = moving ? _h.copy(wish).normalize() : _h.set(this.vel.x, 0, this.vel.z).normalize();
        if (along.lengthSq() > 0.5 && along.dot(dir) > 0.5 && (moving || !this.grounded)) {
          this.climbing = true; this.climbHandle = c.handle; this.climbDir.copy(dir);
          this.vel.set(0, 0, 0); this.yaw = Math.atan2(dir.x, dir.z);
          this.ev.onClimb();
          break;
        }
      }
    }

    if (this.grounded) {
      if (!wasGrounded && this.airTime > 0.12) {
        this.ev.onLand(Math.abs(this.vel.y), this.airTime, this.pounce);
        this.model.land(Math.abs(this.vel.y));
        this.pounce = false;
      }
      this.vel.y = Math.max(this.vel.y, -0.5);
      this.airTime = 0;
      this.groundHandle = this.groundUnder();
    } else { this.airTime += dt; this.groundHandle = -1; }

    // blocked: lose that part of the velocity, or scramble up a ledge we nearly reached
    if (dt > 0) {
      const ax = m.x / dt, az = m.z / dt, ay = m.y / dt;
      const blocked = Math.abs(ax) < Math.abs(this.vel.x) * 0.4 && Math.abs(az) < Math.abs(this.vel.z) * 0.4 && Math.hypot(this.vel.x, this.vel.z) > 0.5;
      if (!this.grounded && !this.climbing && blocked && this.vel.y < 1.5 && this.scrambleT <= 0) this.tryScramble();
      if (this.scrambleT <= 0) {
        if (Math.abs(ax) < Math.abs(this.vel.x) * 0.5) this.vel.x = ax;
        if (Math.abs(az) < Math.abs(this.vel.z) * 0.5) this.vel.z = az;
        if (this.vel.y > 0 && this.jumpLock <= 0 && ay < this.vel.y * 0.5) this.vel.y = ay;
      }
    }
    const t = this.body.translation();
    this.pos.set(t.x + m.x, t.y + m.y, t.z + m.z);
    this.body.setNextKinematicTranslation(this.pos);
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    // --- facing ------------------------------------------------------------------------
    const prevYaw = this.yaw;
    if (this.speed > 0.08 && !charging && !this.action && !this.climbing) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      const d = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
      this.yaw += d * (1 - Math.exp(-(sprint ? 7 : 11) * dt));
    } else if (charging && intent.moveX * intent.moveX + intent.moveY * intent.moveY > 0.01) {
      const tx = fwd.x * intent.moveY + right.x * intent.moveX, tz = fwd.z * intent.moveY + right.z * intent.moveX;
      const target = Math.atan2(tx, tz);
      const d = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
      this.yaw += d * (1 - Math.exp(-10 * dt));
    }
    this.turnRate = dt > 0 ? Math.atan2(Math.sin(this.yaw - prevYaw), Math.cos(this.yaw - prevYaw)) / dt : 0;
    this.finishPose(dt, sprint, creep, charging, loafing);
  }

  private finishPose(dt: number, sprint: boolean, creep: boolean, charging: boolean, loafing: boolean) {
    const speed = this.speed;
    if (this.action) this.pose = this.action.pose;
    else if (this.climbing || this.scrambleT > 0) this.pose = 'climb';
    else if (!this.grounded && this.airTime > 0.06) this.pose = 'air';
    else if (charging) this.pose = 'wiggle';
    else if (loafing) this.pose = this.restTime > 1.5 ? 'nap' : 'loaf';
    else if (speed < 0.08) this.pose = this.hidden ? 'hide' : this.idleTime > 4 ? 'sit' : 'idle';
    else if (sprint && speed > 2.2) this.pose = 'zoom';
    else if (creep) this.pose = 'creep';
    else this.pose = 'trot';
    this.restTime = loafing ? this.restTime + dt : 0;
    this.idleTime = speed < 0.08 && !loafing && this.grounded ? this.idleTime + dt : 0;
    this.napping = this.pose === 'nap';
    this.buffs.rested = Math.max(0, this.buffs.rested - dt);
    this.buffs.sprint = Math.max(0, this.buffs.sprint - dt);
  }

  private updateClimb(dt: number, intent: Intent, wish: THREE.Vector3) {
    const toward = wish.lengthSq() > 0.01 ? _h.copy(wish).normalize().dot(this.climbDir) : 0;
    let vy = 0;
    if (toward > 0.3) vy = CLIMB_SPEED;
    else if (toward < -0.5) vy = -CLIMB_SPEED;
    const jumpOff = intent.jumpHeld && !this.wasJumpHeld;
    this.wasJumpHeld = intent.jumpHeld;
    if (jumpOff || (toward < -0.5 && this.pos.y < CAT_RADIUS + 0.12)) {
      this.climbing = false;
      this.vel.set(-this.climbDir.x * 1.6, jumpOff ? 2.6 : 0, -this.climbDir.z * 1.6);
      this.jumpLock = 0.12; this.grounded = false;
      this.yaw += Math.PI;
      return;
    }
    const desired = { x: this.climbDir.x * 0.02, y: vy * dt, z: this.climbDir.z * 0.02 };
    this.cc.computeColliderMovement(this.collider, desired);
    const m = this.cc.computedMovement();
    let touching = false;
    for (let i = 0; i < this.cc.numComputedCollisions(); i++) if (this.cc.computedCollision(i)?.collider?.handle === this.climbHandle) touching = true;
    const t = this.body.translation();
    this.pos.set(t.x + m.x, t.y + m.y, t.z + m.z);
    this.body.setNextKinematicTranslation(this.pos);
    this.speed = Math.abs(vy);
    this.vel.set(0, 0, 0);
    if (!touching && vy > 0) {
      // reached the top: haul ourselves over the edge
      this.climbing = false;
      this.vel.set(this.climbDir.x * 1.4, 2.4, this.climbDir.z * 1.4);
      this.jumpLock = 0.1; this.grounded = false;
      this.ev.onScramble();
    }
  }

  /**
   * The collider is a ball around the chest, but the head and rump stick out of it. Sweep a
   * small ball forward and back from the centre; if the head or rump would be inside a wall or
   * a piece of furniture, cancel the motion into it and ease the cat back out.
   */
  private bodyProbe(desired: { x: number; y: number; z: number }, dt: number) {
    if (this.climbing || this.scrambleT > 0) return;
    const R = this.phys.R;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const origin = { x: this.pos.x, y: this.pos.y + 0.02, z: this.pos.z };
    // only solid things: scenery and heavy props, never mugs and toys
    const solid = (c: RAPIER.Collider) => { const b = c.parent(); return !b || !b.isDynamic() || b.mass() > 0.4; };
    for (const [s, reach] of [[1, 0.17], [-1, 0.11]] as const) {
      const dir = { x: fx * s, y: 0, z: fz * s };
      const hit = this.phys.world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, dir, this.probe, 0, reach, true,
        R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.collider, undefined, solid);
      if (!hit) continue;
      const toi = (hit as any).time_of_impact ?? (hit as any).timeOfImpact ?? (hit as any).toi ?? reach;
      // obstacle normal, flattened; make sure it points back at the cat
      const n1 = (hit as any).normal1 ?? { x: -dir.x, y: 0, z: -dir.z };
      let nx = -n1.x, nz = -n1.z;
      const nl = Math.hypot(nx, nz);
      if (nl < 0.3) continue;            // a floor or table top under the probe: not a wall
      nx /= nl; nz /= nl;
      if (nx * dir.x + nz * dir.z > 0) { nx = -nx; nz = -nz; }
      const into = desired.x * nx + desired.z * nz;
      if (into < 0) { desired.x -= nx * into; desired.z -= nz * into; }
      const pen = reach - toi;
      if (pen > 0.002) { const k = Math.min(pen, Math.min(1, dt * 14) * pen + 0.002); desired.x += nx * k; desired.z += nz * k; }
    }
  }

  private groundUnder(): number {
    this.ray.origin = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    this.ray.dir = { x: 0, y: -1, z: 0 };
    const hit = this.phys.world.castRay(this.ray, CAT_RADIUS + 0.08, true, undefined, undefined, this.collider);
    return hit ? hit.collider.handle : -1;
  }

  /** Mid-air and blocked: is there a ledge just above our paws? Scramble onto it. */
  private tryScramble() {
    const f = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const feet = this.pos.y - CAT_RADIUS;
    this.ray.origin = { x: this.pos.x + f.x * (CAT_RADIUS + 0.14), y: feet + 0.62, z: this.pos.z + f.z * (CAT_RADIUS + 0.14) };
    this.ray.dir = { x: 0, y: -1, z: 0 };
    const hit = this.phys.world.castRay(this.ray, 0.62, true, this.phys.R.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.collider);
    if (!hit) return;
    const toi = (hit as any).timeOfImpact ?? (hit as any).toi;
    const rise = 0.62 - toi;
    if (rise < 0.04 || rise > 0.55) return;
    this.vel.y = Math.sqrt(2 * GRAVITY * (rise + 0.1));
    this.vel.x = f.x * 1.2; this.vel.z = f.z * 1.2;
    this.scrambleT = 0.28; this.jumpLock = 0.08;
    this.ev.onScramble();
  }

  /** Swat: knock the nearest prop in front of the right paw. */
  swat(): Prop | null {
    const R = this.phys.R;
    const f = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const reach = this.pos.clone().addScaledVector(f, 0.24).add(new THREE.Vector3(0, 0.1, 0));
    let best: { p: Prop; d: number } | null = null;
    this.phys.world.intersectionsWithShape(reach, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(0.22), (c) => {
      const p = this.phys.propOf(c);
      if (p && !p.held && !p.broken) {
        const t = p.body.translation();
        const d = reach.distanceTo(_h.set(t.x, t.y, t.z));
        if (!best || d < best.d) best = { p, d };
      }
      return true;
    });
    this.model.swat();
    const hit = (best as { p: Prop; d: number } | null)?.p ?? null;
    if (hit) {
      if (hit.pinned) this.phys.release(hit);
      const m = hit.body.mass();
      const side = new THREE.Vector3(f.z, 0, -f.x).multiplyScalar(0.25);
      const imp = f.clone().add(side).multiplyScalar(1.6 * m).add(new THREE.Vector3(0, 0.9 * m, 0));
      hit.body.applyImpulse(imp, true);
      hit.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 0.02 * m, y: (Math.random() - 0.5) * 0.02 * m, z: (Math.random() - 0.5) * 0.02 * m }, true);
    }
    this.ev.onSwat(hit);
    return hit;
  }

  render(dt: number, time: number) {
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = this.yaw;
    this.model.update(dt, this.pose, this.speed, this.wiggle, this.turnRate, time);
  }
}
