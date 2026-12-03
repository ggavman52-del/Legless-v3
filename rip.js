// rip.js — bloodless "rip apart" mechanic.
// When the monster catches a monkey, the monkey's head, body, arms and hands tear off
// and tumble away as loose pieces, with a puff of grey dust and sparks. No blood, no gore.
// Pieces bounce on the floor, then shrink away. Tweak the numbers below to taste.
import * as THREE from 'three';

const CFG = {
  gravity: 9,
  life: 6,            // seconds before pieces finish shrinking away
  shrink: 1.5,        // last N seconds of life are spent shrinking to nothing
  burst: 3.2,         // outward launch speed
  lift: 2.4,          // upward launch speed
  spin: 9,            // max spin speed (rad/s)
  puffCount: 36,      // dust + spark particles per rip
  puffLife: 1.3
};

const rand = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

export class RipSystem {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.pieces = [];
    this.puffs = [];
  }

  // Rip a networked avatar (built by buildLook in game.js). `from` = where the monster is.
  ripAvatar(av, from) {
    if (!av || !av.head) return;
    const parts = [av.head, av.body, ...(av.hands || []), ...(av.arms || [])];
    const center = av.cp ? av.cp.clone() : new THREE.Vector3();
    for (const obj of parts) {
      obj.updateWorldMatrix(true, false);
      obj.matrixWorld.decompose(_v, _q, _s);
      const piece = obj.clone(true);
      piece.position.copy(_v); piece.quaternion.copy(_q); piece.scale.copy(_s);
      piece.visible = true;
      this._launch(piece, _v.clone(), from, center, obj === av.head ? 0.17 : 0.1);
    }
    this._puff(center, av.scale || 1);
  }

  // Rip yourself (first person): a simple burst of monkey pieces around your position.
  ripSelf(pos, from, color = 0x6b4423) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const mk = (geo, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(pos.x + x, Math.max(0.1, pos.y + y), pos.z + z);
      this._launch(m, m.position.clone(), from, pos, 0.12);
    };
    mk(new THREE.SphereGeometry(0.17, 12, 10), 0, 0.05, 0);
    mk(new THREE.ConeGeometry(0.19, 0.55, 10), 0, -0.3, 0);
    mk(new THREE.SphereGeometry(0.09, 10, 8), -0.3, -0.2, -0.2);
    mk(new THREE.SphereGeometry(0.09, 10, 8), 0.3, -0.2, -0.2);
    mk(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), -0.2, -0.2, 0);
    mk(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), 0.2, -0.2, 0);
    this._puff(pos, 1);
  }

  _launch(obj, pos, from, center, radius) {
    // Fly away from the monster (or outward from the body if unknown).
    const dir = new THREE.Vector3().subVectors(pos, from || center);
    dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(rand(-1, 1), 0, rand(-1, 1));
    dir.normalize();
    const side = new THREE.Vector3().subVectors(pos, center); side.y = 0;
    const vel = dir.multiplyScalar(CFG.burst * rand(0.6, 1.2)).add(side.multiplyScalar(4));
    vel.y = CFG.lift * rand(0.5, 1.2);
    this.root.add(obj);
    this.pieces.push({
      obj, vel, r: radius, age: 0, base: obj.scale.clone(),
      spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(CFG.spin)
    });
  }

  // Grey dust and warm sparks. Deliberately not red.
  _puff(center, scale) {
    const n = CFG.puffCount;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = [];
    const palette = [[0.7, 0.7, 0.72], [0.85, 0.85, 0.85], [1, 0.95, 0.6], [0.55, 0.6, 0.65]];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = center.x; pos[i * 3 + 1] = center.y - 0.1; pos[i * 3 + 2] = center.z;
      const c = palette[(Math.random() * palette.length) | 0];
      col.set(c, i * 3);
      vel.push(new THREE.Vector3(rand(-1, 1), rand(0.2, 1.4), rand(-1, 1)).multiplyScalar(rand(1, 3) * scale));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, sizeAttenuation: true });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
    this.root.add(pts);
    this.puffs.push({ pts, geo, mat, vel, age: 0 });
  }

  update(dt) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i], o = p.obj;
      p.age += dt;
      p.vel.y -= CFG.gravity * dt;
      o.position.addScaledVector(p.vel, dt);
      o.rotation.x += p.spin.x * dt; o.rotation.y += p.spin.y * dt; o.rotation.z += p.spin.z * dt;
      if (o.position.y < p.r) {                       // floor bounce
        o.position.y = p.r;
        if (p.vel.y < 0) p.vel.y *= -0.35;
        p.vel.x *= 0.7; p.vel.z *= 0.7; p.spin.multiplyScalar(0.7);
        if (Math.abs(p.vel.y) < 0.4) p.vel.y = 0;
      }
      const left = CFG.life - p.age;
      if (left < CFG.shrink) o.scale.copy(p.base).multiplyScalar(Math.max(0, left / CFG.shrink));
      if (left <= 0) { this.root.remove(o); this.pieces.splice(i, 1); }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i]; f.age += dt;
      const a = f.geo.attributes.position;
      for (let k = 0; k < f.vel.length; k++) {
        f.vel[k].y -= 2.5 * dt;
        a.setXYZ(k, a.getX(k) + f.vel[k].x * dt, Math.max(0.02, a.getY(k) + f.vel[k].y * dt), a.getZ(k) + f.vel[k].z * dt);
      }
      a.needsUpdate = true;
      f.mat.opacity = Math.max(0, 1 - f.age / CFG.puffLife);
      if (f.age >= CFG.puffLife) { this.root.remove(f.pts); f.geo.dispose(); f.mat.dispose(); this.puffs.splice(i, 1); }
    }
  }

  clear() {
    for (const p of this.pieces) this.root.remove(p.obj);
    for (const f of this.puffs) { this.root.remove(f.pts); f.geo.dispose(); f.mat.dispose(); }
    this.pieces.length = 0; this.puffs.length = 0;
  }
}
