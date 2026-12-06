// Outside world (sky, clouds, city) and the time-of-day lighting that drives the sunbeams.
// The sun's shadow map is only re-rendered when something that casts a shadow actually
// changes (the sun moved, a prop is tumbling, a door swings) instead of every frame.
import * as THREE from 'three/webgpu';
import { Fn, uniform, positionWorld, normalWorld, normalize, mix, smoothstep, vec3, step, fract, floor, hash, color, cameraPosition, length } from 'three/tsl';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { rainAmount } from '../render/materials';

interface Key { h: number; sun: [number, number, number]; sunCol: number; sunI: number; skyTop: number; skyHor: number; hemiSky: number; hemiGround: number; hemiI: number; night: number; lamp: number; }

// Keyframes tuned on the approved style renders.
const KEYS: Key[] = [
  { h: 7.5, sun: [0.55, 0.2, -1], sunCol: 0xffd9a0, sunI: 1.5, skyTop: 0x8fb8f0, skyHor: 0xffd2b0, hemiSky: 0xf2d6dc, hemiGround: 0xd8b4bc, hemiI: 1.9, night: 0.2, lamp: 0 },
  { h: 10, sun: [0.3, 0.45, -1], sunCol: 0xfff0d6, sunI: 2.4, skyTop: 0x4cbff8, skyHor: 0xc8f2ff, hemiSky: 0xffe6e4, hemiGround: 0xe4c2c8, hemiI: 2.3, night: 0, lamp: 0 },
  { h: 13, sun: [0.08, 1.35, -1], sunCol: 0xfffaf0, sunI: 2.5, skyTop: 0x2aa8ff, skyHor: 0xb0eaff, hemiSky: 0xfff0ea, hemiGround: 0xe8ccd0, hemiI: 2.4, night: 0, lamp: 0 },
  { h: 15.5, sun: [-0.5, 0.55, -1], sunCol: 0xffe8c0, sunI: 2.4, skyTop: 0x5ab4f4, skyHor: 0xffe2c0, hemiSky: 0xffe0dc, hemiGround: 0xe6bcc4, hemiI: 2.2, night: 0, lamp: 0 },
  { h: 17, sun: [-1.1, 0.26, -0.7], sunCol: 0xffc07a, sunI: 2.7, skyTop: 0x8c8cf2, skyHor: 0xffb87a, hemiSky: 0xffcfd0, hemiGround: 0xe0a8b4, hemiI: 2.0, night: 0, lamp: 0 },
  { h: 18.4, sun: [-1.2, 0.07, -0.5], sunCol: 0xff9a6a, sunI: 0.9, skyTop: 0x5a4ab0, skyHor: 0xff8a8a, hemiSky: 0xc8a8d8, hemiGround: 0x9a7aa8, hemiI: 1.5, night: 0.6, lamp: 1 },
  { h: 19.5, sun: [-1.2, -0.2, -0.5], sunCol: 0x000000, sunI: 0, skyTop: 0x1e1e66, skyHor: 0x9456a0, hemiSky: 0x8a7ab8, hemiGround: 0x6a5890, hemiI: 1.3, night: 1, lamp: 1 },
];
const RAIN_SKY = new THREE.Color(0x8e9ab4), RAIN_HOR = new THREE.Color(0xb8b4c8), RAIN_HEMI = new THREE.Color(0xd8d0e6);

export class Daylight {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  lamp: THREE.PointLight;
  /** unit vector pointing TOWARD the sun */
  sunDir = new THREE.Vector3(0, 1, 0);
  night = 0;
  rain = 0;
  powerCut = false;
  lightning = 0;
  private uSkyTop = uniform(new THREE.Color());
  private uSkyHor = uniform(new THREE.Color());
  private uNight = uniform(0);
  private lampShade: THREE.Mesh;
  private tmp = { a: new THREE.Color(), b: new THREE.Color() };
  private lastShadowDir = new THREE.Vector3();
  clouds!: THREE.Mesh;

  constructor(scene: THREE.Scene, lampPos: THREE.Vector3, lampShade: THREE.Mesh) {
    this.lampShade = lampShade;
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    s.bias = -0.0005; s.normalBias = 0.025;
    s.autoUpdate = false; s.needsUpdate = true;
    const cam = s.camera as THREE.OrthographicCamera;
    cam.left = -9; cam.right = 9; cam.top = 9; cam.bottom = -9; cam.near = 1; cam.far = 50;
    scene.add(this.sun, this.sun.target);
    this.sun.target.position.set(0, 0.5, -0.5);

    this.hemi = new THREE.HemisphereLight(0xffe6e4, 0xe4c2c8, 2.2);
    scene.add(this.hemi);

    this.lamp = new THREE.PointLight(0xffb468, 0, 7, 1.6);
    this.lamp.position.copy(lampPos);
    scene.add(this.lamp);

    this.buildOutside(scene);
  }

  /** Ask for one shadow-map refresh (props moved, door swung…). */
  touchShadows() { this.sun.shadow.needsUpdate = true; }
  setShadowQuality(size: number) {
    const s = this.sun.shadow;
    if (s.mapSize.x === size) return;
    s.mapSize.set(size, size);
    s.map?.dispose(); (s as any).map = null;
    s.needsUpdate = true;
  }

  private buildOutside(scene: THREE.Scene) {
    const { uSkyTop, uSkyHor, uNight } = this;
    const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    skyMat.colorNode = Fn(() => {
      const d = normalize(positionWorld.sub(cameraPosition));
      const g = smoothstep(-0.05, 0.45, d.y);
      const base = mix(uSkyHor, uSkyTop, g);
      const cell = floor(d.mul(140.0));
      const star = step(0.992, hash(cell.x.add(cell.y.mul(57.0)).add(cell.z.mul(113.0)))).mul(step(0.08, d.y)).mul(uNight);
      return mix(base, vec3(1.0, 0.95, 0.8), star);
    })();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 12), skyMat);
    sky.frustumCulled = false; sky.renderOrder = -1;
    scene.add(sky);

    // city: a ring of pastel blocks merged into ONE draw call, windows lit at night
    const geos: THREE.BufferGeometry[] = [];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let ring = 0; ring < 3; ring++) {
      const dist = 26 + ring * 15;
      const n = 30 + ring * 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.08;
        const x = Math.sin(a) * dist, z = -Math.cos(a) * dist;
        if (x < -4 && x > -20 && z < -8 && z > -24) continue; // the neighbour's terrace
        const w = (2 + rnd() * 3) * (dist / 30), d = 2.5 + rnd() * 3;
        // we're on the 14th floor: most rooftops sit below eye level
        const top = (-0.22 + rnd() * 0.2 + (rnd() > 0.85 ? 0.1 : 0)) * dist;
        const g = new THREE.BoxGeometry(w, top + 40, d);
        g.rotateY(-a);
        g.translate(x, (top - 40) / 2, z);
        geos.push(g);
      }
    }
    const city = BufferGeometryUtils.mergeGeometries(geos)!;
    const cityMat = new THREE.MeshBasicNodeMaterial();
    cityMat.colorNode = Fn(() => {
      const p = positionWorld;
      const far = smoothstep(22.0, 60.0, length(p.xz));
      const day = mix(color(0x9ab8f0), color(0xf4c8d8), hash(floor(p.x.add(p.z).div(2.5))).mul(0.6));
      const body = mix(day, color(0x2a2a5c), uNight);
      const wx = fract(p.x.add(p.z).mul(1.6)), wy = fract(p.y.mul(1.2));
      const isWin = step(0.3, wx).mul(step(wx, 0.7)).mul(step(0.3, wy)).mul(step(wy, 0.75));
      const lit = step(0.5, hash(floor(p.x.add(p.z).mul(1.6)).add(floor(p.y.mul(1.2)).mul(91.0))));
      const win = mix(body.mul(0.88).add(color(0x2b6fb8).mul(0.08)), color(0xffd478), lit.mul(uNight));
      const c = mix(body, win, isWin);
      return mix(c, mix(uSkyHor, uSkyTop, 0.3), far.mul(0.55));
    })();
    scene.add(new THREE.Mesh(city, cityMat));

    const cloudMat = new THREE.MeshBasicNodeMaterial();
    cloudMat.colorNode = mix(color(0xffe4ee), color(0xffffff), step(0.0, normalWorld.y.add(0.15)));
    const cloudGeos: THREE.BufferGeometry[] = [];
    for (const [cx, cy, cz, s] of [[-14, 9, -45, 3], [6, 12, -50, 3.6], [22, 8, -42, 2.6], [-30, 14, -55, 4], [-48, 10, 10, 3.4], [-45, 12, -20, 3]]) {
      for (let k = 0; k < 5; k++) {
        const g = new THREE.IcosahedronGeometry(s * (0.55 + (k % 3) * 0.2), 1);
        g.scale(1.4, 0.8, 1); g.translate(cx + (k - 2) * s * 0.9, cy + (k % 2) * s * 0.35, cz);
        cloudGeos.push(g);
      }
    }
    this.clouds = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(cloudGeos)!, cloudMat);
    scene.add(this.clouds);
  }

  /** hour in [0, 24). */
  update(hour: number, dt: number) {
    let i = 0;
    while (i < KEYS.length - 2 && hour > KEYS[i + 1].h) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((hour - a.h) / (b.h - a.h), 0, 1);
    const lerpCol = (x: number, y: number, out: THREE.Color) => out.set(x).lerp(this.tmp.b.set(y), t);
    const rain = this.rain;

    const dir = new THREE.Vector3(...a.sun).normalize().lerp(new THREE.Vector3(...b.sun).normalize(), t).normalize();
    this.sunDir.copy(dir);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 20);
    lerpCol(a.sunCol, b.sunCol, this.sun.color);
    this.sun.intensity = THREE.MathUtils.lerp(a.sunI, b.sunI, t) * (1 - rain * 0.88);
    this.sun.visible = this.sun.intensity > 0.02;
    lerpCol(a.hemiSky, b.hemiSky, this.hemi.color);
    lerpCol(a.hemiGround, b.hemiGround, this.hemi.groundColor);
    this.hemi.color.lerp(RAIN_HEMI, rain * 0.5);
    this.lightning = Math.max(0, this.lightning - dt * 3);
    this.hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t) * (1 - rain * 0.15) + this.lightning * 3;
    lerpCol(a.skyTop, b.skyTop, this.uSkyTop.value as THREE.Color);
    lerpCol(a.skyHor, b.skyHor, this.uSkyHor.value as THREE.Color);
    (this.uSkyTop.value as THREE.Color).lerp(RAIN_SKY, rain * 0.75);
    (this.uSkyHor.value as THREE.Color).lerp(RAIN_HOR, rain * 0.75);
    const night = THREE.MathUtils.lerp(a.night, b.night, t);
    this.night = night;
    this.uNight.value = night;
    this.clouds.visible = night < 0.7;
    rainAmount.value = rain;
    const lamp = this.powerCut ? 0 : Math.max(THREE.MathUtils.lerp(a.lamp, b.lamp, t), rain * 0.6);
    this.lamp.intensity = lamp * 3.2;
    const shade = this.lampShade.material as THREE.MeshToonNodeMaterial;
    shade.emissive?.setRGB(lamp * 0.9, lamp * 0.7, lamp * 0.3);

    // the sun crawls: refresh its shadow only once it has moved a visible amount
    if (this.sun.visible && this.lastShadowDir.angleTo(dir) > 0.004) { this.lastShadowDir.copy(dir); this.touchShadows(); }
  }
}
