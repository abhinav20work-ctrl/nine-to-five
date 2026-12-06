// The robot vacuum: leaves its dock at 11:30, bumps around the open-plan rooms for an
// hour and goes home. The cat can ride it (it is a moving platform) or be spooked by it.
import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import { G } from '../game';
import { toon, unlit } from '../render/materials';

const BOUNDS = { x0: -5.75, x1: 5.75, z0: -4.3, z1: 0.8 };
const SPEED = 0.34;
const RADIUS = 0.17;

export class Vacuum {
  mesh = new THREE.Group();
  body!: RAPIER.RigidBody;
  collider!: RAPIER.Collider;
  /** 0..1 motor loudness for the ambience mixer */
  loudness = 0;
  private state: 'docked' | 'cleaning' | 'homing' = 'docked';
  private heading = Math.PI;
  private turnT = 0;
  private turnDir = 1;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private ray: any;
  private scareCool = 0;
  private rode = 0;
  private led!: THREE.Mesh;
  private ledOn = unlit(0x5af0a0);
  private ledOff = unlit(0x3a4a44);
  private brush!: THREE.Mesh;
  private ranToday = false;

  init() {
    const R = G.phys.R;
    const dock = G.flat.A.vacuumDock;
    this.pos.set(dock.x - 0.25, 0.045, dock.z);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, 0.07, 28), toon(0xf4f0ea));
    const top = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS * 0.82, RADIUS * 0.86, 0.012, 28), toon(0x3c3444));
    top.position.y = 0.04;
    const bump = new THREE.Mesh(new THREE.TorusGeometry(RADIUS, 0.012, 6, 28, Math.PI), toon(0x9aa8b4));
    bump.rotation.x = Math.PI / 2; bump.rotation.z = Math.PI; bump.position.y = -0.005;
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), this.ledOff); this.led.position.set(0, 0.05, -0.08);
    this.brush = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.005, 0.01), toon(0xff9642)); this.brush.position.set(0.11, -0.035, -0.1);
    this.mesh.add(shell, top, bump, this.led, this.brush);
    this.mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    G.scene.add(this.mesh);
    this.body = G.phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, this.pos.y, this.pos.z));
    this.collider = G.phys.world.createCollider(R.ColliderDesc.cylinder(0.035, RADIUS).setFriction(1.2), this.body);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    this.sync();
  }

  private blocked(angle: number, dist: number) {
    this.ray.origin = { x: this.pos.x, y: 0.06, z: this.pos.z };
    this.ray.dir = { x: -Math.sin(angle), y: 0, z: -Math.cos(angle) };
    const hit = G.phys.world.castRay(this.ray, RADIUS + dist, true, undefined, undefined, this.collider, undefined,
      (c: any) => c.handle !== G.cat.collider.handle);
    return !!hit;
  }

  update(dt: number) {
    const hour = G.hour;
    const cat = G.cat;
    this.scareCool -= dt;
    const shouldRun = G.power && G.phase === 'play' && hour >= 11.5 && hour < 12.5 && !this.ranToday;
    if (this.state === 'docked' && shouldRun) {
      this.state = 'cleaning'; this.ranToday = true; this.heading = Math.PI / 2; G.sfx.pop();
      G.hud.banner('The robot vacuum woke up', 2);
    }
    if (this.state === 'cleaning' && (hour >= 12.5 || !G.power)) this.state = 'homing';

    this.vel.set(0, 0, 0);
    if (this.state !== 'docked' && G.power) {
      const dock = G.flat.A.vacuumDock;
      if (this.state === 'homing') {
        const tx = dock.x - 0.25 - this.pos.x, tz = dock.z - this.pos.z;
        if (Math.hypot(tx, tz) < 0.08 || hour > 13.2) {
          this.pos.set(dock.x - 0.25, 0.045, dock.z); this.state = 'docked'; this.heading = Math.PI;
        } else if (this.turnT <= 0) {
          const want = Math.atan2(-tx, -tz);
          let d = want - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
          this.heading += THREE.MathUtils.clamp(d, -2 * dt, 2 * dt);
        }
      }
      if (this.state !== 'docked') {
        if (this.turnT > 0) {
          this.turnT -= dt; this.heading += this.turnDir * 2.2 * dt;
        } else if (this.blocked(this.heading, 0.06)) {
          this.turnT = 0.5 + Math.random() * 0.9; this.turnDir = Math.random() < 0.5 ? -1 : 1;
          G.sfx.impact('hard', 2, this.pos);
        } else {
          this.vel.set(-Math.sin(this.heading) * SPEED, 0, -Math.cos(this.heading) * SPEED);
          const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
          if (this.state === 'cleaning' && (nx < BOUNDS.x0 || nx > BOUNDS.x1 || nz < BOUNDS.z0 || nz > BOUNDS.z1)) {
            this.vel.set(0, 0, 0); this.turnT = 0.8 + Math.random() * 0.6; this.turnDir = Math.random() < 0.5 ? -1 : 1;
          } else { this.pos.x = nx; this.pos.z = nz; }
        }
      }
    }
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });
    this.body.setNextKinematicRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.heading));
    this.sync();

    // riding and spooking
    const moving = this.state !== 'docked' && G.power;
    if (moving) cat.platforms.set(this.collider.handle, this.vel.clone()); else cat.platforms.delete(this.collider.handle);
    const riding = moving && cat.groundHandle === this.collider.handle;
    if (riding) { this.rode += dt; if (this.rode > 2) G.journal.log('vacuum-ride'); } else this.rode = 0;
    const d = Math.hypot(cat.pos.x - this.pos.x, cat.pos.z - this.pos.z);
    if (moving && !riding && this.scareCool <= 0 && d < 0.5 && cat.pos.y < 0.3 && this.vel.lengthSq() > 0.01) {
      const toCat = Math.atan2(-(cat.pos.x - this.pos.x), -(cat.pos.z - this.pos.z));
      let a = toCat - this.heading; a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) < 0.9) {
        this.scareCool = 6;
        cat.yaw = toCat + Math.PI; cat.startle(); G.sfx.meow('mrrp');
        G.journal.log('vacuum-scared');
      }
    }
    this.loudness = THREE.MathUtils.damp(this.loudness, moving ? 1 : 0, 4, dt);
    this.led.material = moving ? this.ledOn : this.ledOff;
    this.brush.rotation.y += dt * (moving ? 18 : 0);
  }

  private sync() {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
  }

  get position() { return this.pos; }
  reset() {
    const dock = G.flat.A.vacuumDock;
    this.state = 'docked'; this.ranToday = false; this.heading = Math.PI;
    this.pos.set(dock.x - 0.25, 0.045, dock.z);
    this.body.setTranslation(this.pos, true); this.sync();
  }
}
