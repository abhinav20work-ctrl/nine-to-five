// WebGPU renderer (auto-falls back to WebGL2) + ink-outline post pass + FXAA.
// Also hosts the cheap full-screen effects the game needs: scent view, hide vignette,
// dream tint, photo flash and fades, all folded into the single outline pass.
import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, normalView, packNormalToRGB, unpackRGBToNormal, uniform, Fn, uv, vec2, vec3, float,
  max, abs, dot, step, mix, min, perspectiveDepthToViewZ, cameraNear, cameraFar, renderOutput, texture,
  smoothstep, length, luminance,
} from 'three/tsl';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { NOISE } from './materials';

export interface Fx {
  scent: { value: number };
  hide: { value: number };
  dream: { value: number };
  flash: { value: number };
  fade: { value: number };
}

export interface Renderer {
  renderer: THREE.WebGPURenderer;
  pipeline: THREE.RenderPipeline;
  resize(): void;
  render(): void;
  backend: string;
  fx: Fx;
  /** Overall pixel-ratio ceiling (quality preset). */
  setPixelRatioCap(cap: number): void;
  /** Dynamic resolution factor 0.5..1 applied on top of the cap. */
  setScale(s: number): void;
  scale(): number;
  pixelRatio(): number;
}

export async function createRenderer(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<Renderer> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  await renderer.init();
  let ratioCap = 1.5, dynScale = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // keep the palette poppy, no filmic desaturation

  const backend = (renderer.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  // --- scene pass with normals in a second target --------------------------------
  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView) }));
  const colorTex = scenePass.getTextureNode('output');
  const normalTex = scenePass.getTextureNode('normal');
  const depthTex = scenePass.getTextureNode('depth');

  const resolution = uniform(new THREE.Vector2(1, 1));
  const lineWidth = uniform(1.15); // in device pixels, scaled by pixel ratio
  const fx: Fx = { scent: uniform(0), hide: uniform(0), dream: uniform(0), flash: uniform(0), fade: uniform(0) };
  const [uScent, uHide, uDream, uFlash, uFade] = [fx.scent, fx.hide, fx.dream, fx.flash, fx.fade] as any[];

  const linearZ = (u: any) => perspectiveDepthToViewZ(depthTex.sample(u).x, cameraNear, cameraFar).negate();

  // Edge detection on depth + normals. Lines wobble and swell a little, like Grease Pencil.
  const inked = Fn(() => {
    const st = uv();
    const wob = texture(NOISE, st.mul(vec2(2.2, 1.6))).r;
    const px = vec2(1.0).div(resolution).mul(lineWidth.mul(float(0.65).add(wob.mul(0.9))));
    const n0 = unpackRGBToNormal(normalTex.sample(st).xyz);
    const z0 = linearZ(st);
    const iz0 = float(1.0).div(z0.max(0.001));
    let e: any = float(0.0);
    // Depth edges use the second difference of 1/z, which is zero across any flat surface no
    // matter how steeply it is viewed: no false lines on walls and floors seen edge-on.
    for (const o of [vec2(1, 0), vec2(0, 1)]) {
      const sa = st.add(o.mul(px)), sb = st.sub(o.mul(px));
      const za = linearZ(sa), zb = linearZ(sb);
      const lap = abs(float(1.0).div(za.max(0.001)).add(float(1.0).div(zb.max(0.001))).sub(iz0.mul(2.0))).div(iz0);
      const na = unpackRGBToNormal(normalTex.sample(sa).xyz), nb = unpackRGBToNormal(normalTex.sample(sb).xyz);
      const dn = max(float(1.0).sub(dot(n0, na)), float(1.0).sub(dot(n0, nb)));
      e = max(e, max(smoothstep(0.06, 0.12, lap), smoothstep(0.3, 0.45, dn)));
    }
    let col: any = colorTex.sample(st).rgb;
    // bright HDR pixels (scent wisps, lamp glow) keep their own colour
    const hot = smoothstep(1.05, 1.7, max(col.r, max(col.g, col.b)));
    const ink = mix(vec3(0.06, 0.012, 0.01), col.mul(0.1), 0.35);
    const far = step(40.0, z0);
    col = mix(col, ink, e.mul(mix(0.9, 0.35, far)).mul(hot.oneMinus()));

    // scent view: the world fades to a dusky grey, smells glow
    const grey = vec3(luminance(col)).mul(0.5).add(vec3(0.05, 0.035, 0.09));
    col = mix(col, mix(grey, col, hot), uScent.mul(0.85));
    // hiding in a box: dark soft vignette
    const r = length(st.sub(0.5).mul(vec2(1.3, 1.0)));
    col = col.mul(float(1.0).sub(uHide.mul(smoothstep(0.25, 0.75, r)).mul(0.8)));
    // dream: lavender wash
    col = mix(col, col.mul(vec3(0.85, 0.75, 1.15)).add(vec3(0.06, 0.03, 0.12)), uDream);
    col = mix(col, vec3(1.0), uFlash);
    return col.mul(float(1.0).sub(uFade));
  })();

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = fxaa(renderOutput(inked));

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.max(0.5, Math.min(window.devicePixelRatio, ratioCap) * dynScale);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resolution.value.set(w * pr, h * pr);
    lineWidth.value = Math.max(1.0, 1.15 * pr);
  }
  resize();
  window.addEventListener('resize', resize);

  return {
    renderer, pipeline, resize, backend, fx,
    render() { pipeline.render(); },
    setPixelRatioCap(cap: number) { ratioCap = cap; resize(); },
    setScale(s: number) { const v = Math.min(1, Math.max(0.5, s)); if (Math.abs(v - dynScale) > 0.001) { dynScale = v; resize(); } },
    scale: () => dynScale,
    pixelRatio: () => renderer.getPixelRatio(),
  };
}
