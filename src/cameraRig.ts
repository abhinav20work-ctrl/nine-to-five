// Low third-person camera that hugs the floor and pulls in instead of clipping walls.
import * as THREE from 'three/webgpu';
import { Physics } from './physics';

export class CameraRig {
  yaw = 0;      // world yaw the camera looks along (0 = toward -Z)
  pitch = 0.12; // radians, positive looks down
  private dist = 1.15;
  private cur = new THREE.Vector3();
  private look = new THREE.Vector3();
  private ray: any;
  private ball: any;
  /** cutscene override: camera eases to `pos` while looking at `look` */
  cut: { pos: THREE.Vector3; look: THREE.Vector3; k?: number } | null = null;

  constructor(public camera: THREE.PerspectiveCamera, private phys: Physics) {
    this.ray = new phys.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.ball = new phys.R.Ball(0.09);
  }

  update(dt: number, target: THREE.Vector3, lookX: number, lookY: number, speed: number, excludeCollider: any, napping: boolean) {
    if (this.cut) {
      const k = this.cut.k ?? 2.5;
      if (this.cur.lengthSq() === 0) this.cur.copy(this.cut.pos);
      this.cur.x = THREE.MathUtils.damp(this.cur.x, this.cut.pos.x, k, dt);
      this.cur.y = THREE.MathUtils.damp(this.cur.y, this.cut.pos.y, k, dt);
      this.cur.z = THREE.MathUtils.damp(this.cur.z, this.cut.pos.z, k, dt);
      if (this.look.lengthSq() === 0) this.look.copy(this.cut.look);
      this.look.lerp(this.cut.look, 1 - Math.exp(-k * 1.5 * dt));
      this.camera.position.copy(this.cur);
      this.camera.lookAt(this.look);
      // keep the follow yaw pointing the way the cutscene camera faces, so control resumes smoothly
      this.yaw = Math.atan2(this.cur.x - this.look.x, this.cur.z - this.look.z);
      return;
    }
    this.yaw -= lookX;
    this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -0.35, 1.1);
    const want = napping ? 0.8 : 1.15 + Math.min(speed, 5) * 0.08; // pull back a little at speed
    this.dist = THREE.MathUtils.damp(this.dist, want, 3, dt);

    const pivot = new THREE.Vector3(target.x, target.y + 0.12, target.z);
    const back = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    // keep the lens low: ~25 cm off the floor at rest
    back.y += 0.05;
    back.normalize();

    // wall/furniture check: sweep a ball (bigger than the near plane) from the pivot toward the
    // wanted camera spot, so the lens can never end up inside or right against a wall.
    // Static scenery always blocks; of the props only the big ones (the cardboard box) do,
    // so small knick-knacks never make the camera jitter.
    const solid = (c: any) => { const b = c.parent(); return !b || !b.isDynamic() || b.mass() > 0.4; };
    const hit = this.phys.world.castShape(
      { x: pivot.x, y: pivot.y, z: pivot.z }, { x: 0, y: 0, z: 0, w: 1 }, { x: back.x, y: back.y, z: back.z }, this.ball,
      0, this.dist, true, this.phys.R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, excludeCollider, undefined, solid);
    let toi = hit ? ((hit as any).time_of_impact ?? (hit as any).timeOfImpact ?? this.dist) : this.dist;
    if (hit && toi < 0.01) {
      // the pivot itself is snug against something (under the bed): fall back to a thin ray
      this.ray.origin = { x: pivot.x, y: pivot.y, z: pivot.z };
      this.ray.dir = { x: back.x, y: back.y, z: back.z };
      const r = this.phys.world.castRay(this.ray, this.dist, true, undefined, undefined, excludeCollider, undefined, solid);
      toi = r ? Math.max(0.06, ((r as any).timeOfImpact ?? (r as any).toi) - 0.07) : this.dist;
    }
    const d = Math.max(0.04, toi - 0.02);

    const wantPos = pivot.clone().addScaledVector(back, d);
    // squeezed against a wall: rise up and look down over the cat instead of sitting in its ears
    const squeeze = THREE.MathUtils.clamp(1 - d / Math.max(0.3, this.dist), 0, 1);
    if (squeeze > 0.05) {
      this.ray.origin = { x: wantPos.x, y: wantPos.y, z: wantPos.z };
      this.ray.dir = { x: 0, y: 1, z: 0 };
      const up = this.phys.world.castRay(this.ray, 0.6, true, undefined, undefined, excludeCollider, undefined, solid);
      const room = up ? Math.max(0, ((up as any).timeOfImpact ?? (up as any).toi) - 0.1) : 0.6;
      wantPos.y += Math.min(room, squeeze * 0.5);
    }
    wantPos.y = Math.max(wantPos.y, 0.08);
    // snap in fast when blocked, ease out slowly
    const k = d < this.cur.distanceTo(pivot) ? 30 : 8;
    if (this.cur.lengthSq() === 0) this.cur.copy(wantPos);
    this.cur.x = THREE.MathUtils.damp(this.cur.x, wantPos.x, k, dt);
    this.cur.y = THREE.MathUtils.damp(this.cur.y, wantPos.y, k, dt);
    this.cur.z = THREE.MathUtils.damp(this.cur.z, wantPos.z, k, dt);
    // never trail behind a wall: if the eased position is further out than the free distance, snap
    if (hit && this.cur.distanceTo(pivot) > d + 0.01) this.cur.copy(wantPos);
    this.look.lerp(pivot.clone().add(new THREE.Vector3(0, 0.05, 0)), 1 - Math.exp(-20 * dt));
    if (this.look.lengthSq() === 0) this.look.copy(pivot);

    this.camera.position.copy(this.cur);
    this.camera.lookAt(this.look);
  }
}
