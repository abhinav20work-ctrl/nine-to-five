// Static batching: every piece of scenery that never moves is baked into one mesh per
// (material, shadow flags, 4 m cell). The flat has ~600 static parts; this brings them
// down to a few dozen draw calls while keeping coarse frustum culling per cell.
import * as THREE from 'three/webgpu';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

interface Group { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }

const CELL = 4;

export class StaticBatcher {
  private groups = new Map<string, Group>();
  parts = 0;

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4, cast = true, receive = true) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    g.clearGroups();
    g.applyMatrix4(matrix);
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const key = `${mat.uuid}|${cast ? 1 : 0}${receive ? 1 : 0}|${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`;
    let grp = this.groups.get(key);
    if (!grp) { grp = { mat, cast, receive, geos: [] }; this.groups.set(key, grp); }
    grp.geos.push(g);
    this.parts++;
  }

  /** Bake a mesh (and its children) that was built with normal transforms. */
  addObject(obj: THREE.Object3D) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.visible) this.add(m.geometry, m.material as THREE.Material, m.matrixWorld, m.castShadow, m.receiveShadow);
    });
  }

  build(parent: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const grp of this.groups.values()) {
      const merged = BufferGeometryUtils.mergeGeometries(grp.geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, grp.mat);
      mesh.castShadow = grp.cast; mesh.receiveShadow = grp.receive;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      parent.add(mesh);
      out.push(mesh);
      for (const g of grp.geos) g.dispose();
    }
    this.groups.clear();
    return out;
  }
}
