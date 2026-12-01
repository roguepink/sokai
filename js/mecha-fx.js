// 召喚ロボの係: ロボの 大きな演出(どれも 決まった数を 使い回す。毎フレーム new しない)。
//   beam(i, …)   光線(ビームライフル・胸の大出力ビーム)。円柱 1 本(まん中ほど 明るく 光る作りの 材質)= 描く回数 1
//   missile(…)   ミサイル(まとめ描き 1 回。けむりの すじ・火の光)
//   dome(…)      衝撃波の 半球(広がって 消える)
//   portal(…)    空の 渦(雲が うずまき、まん中が 光る)+ 光の柱。召喚と 帰るとき
import * as THREE from '../vendor/three/build/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { Engine } from './engine.js';
import { FX } from './fx.js';

const rnd = Math.random;
const MAXM = 32, NBEAM = 3;
const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

// 光線: 面が こちらを向くほど 明るい(ふちは すける)+ 流れる すじ
const BEAM_V = `varying vec3 vN; varying vec3 vV; varying vec2 vUv;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_F = `uniform vec3 uColor; uniform float uAlpha; uniform float uTime; uniform float uLen;
varying vec3 vN; varying vec3 vV; varying vec2 vUv;
void main() {
  float f = abs(dot(normalize(vN), normalize(vV)));
  float s = 0.82 + 0.18 * sin(vUv.y * uLen * 0.25 - uTime * 50.0) + 0.1 * sin(vUv.y * uLen * 0.07 + uTime * 23.0);
  float core = pow(f, 7.0);
  vec3 c = mix(uColor * 1.5, vec3(1.8), core) * (0.9 + 2.4 * core) * s;
  float a = pow(f, 1.1) * uAlpha;
  float end = smoothstep(0.0, 0.02, vUv.y) * smoothstep(1.0, 0.985, vUv.y);
  gl_FragColor = vec4(c * a * end, 1.0);
}`;
// 衝撃波の 半球: ふちが 光る
const DOME_F = `uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = pow(f, 2.5) * uAlpha; gl_FragColor = vec4(uColor * a, 1.0); }`;
// 空の渦
const PORTAL_V = `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const PORTAL_F = `uniform float uTime; uniform float uAmt; varying vec2 vP;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float r = length(vP), a = atan(vP.y, vP.x);
  float sw = a + 3.2 / (r + 0.25) - uTime * 0.8;
  vec2 q = vec2(cos(sw), sin(sw)) * r * 4.0;
  float c = n(q * 1.3) * 0.6 + n(q * 3.1 + uTime * 0.3) * 0.4;
  float edge = smoothstep(1.0, 0.55, r);
  float hole = smoothstep(0.05, 0.32, r);
  vec3 cloud = mix(vec3(0.05, 0.06, 0.1), vec3(0.3, 0.33, 0.42), c);
  vec3 light = vec3(0.75, 0.95, 1.0) * (1.0 - smoothstep(0.0, 0.3, r)) * 1.2;
  float rim = smoothstep(0.45, 0.25, abs(r - 0.36 - 0.03 * sin(a * 6.0 + uTime * 4.0))) * 0.6;
  vec3 col = cloud * hole + light + vec3(0.4, 0.85, 1.0) * rim * c;
  float al = edge * uAmt * (0.75 + 0.25 * c);
  gl_FragColor = vec4(col, al);
}`;

function beamMat(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 }, uTime: { value: 0 }, uLen: { value: 50 } },
    vertexShader: BEAM_V, fragmentShader: BEAM_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}

export const MechaFX = {
  beams: [], miss: [], mMesh: null, dome: null, portalMesh: null, pillar: null,
  _time: 0,

  init(scene) {
    // 光線(高さ 1 の 円柱。下の はし = 0)
    const bg = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true); bg.translate(0, 0.5, 0);
    for (let i = 0; i < NBEAM; i++) {
      const me = new THREE.Mesh(bg, beamMat(0x66e8ff));
      me.visible = false; me.frustumCulled = false; me.renderOrder = 6;
      scene.add(me);
      this.beams.push({ me, life: 0 });
    }
    // ミサイル(+y が 前)
    const parts = [new THREE.CylinderGeometry(0.42, 0.5, 5.2, 8), new THREE.ConeGeometry(0.42, 1.6, 8)];
    parts[1].translate(0, 3.4, 0);
    for (let k = 0; k < 4; k++) { const f = new THREE.BoxGeometry(0.08, 1.2, 0.9); f.translate(0, -2.1, 0.5); f.rotateY(k * Math.PI / 2); parts.push(f); }
    const mg = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    const mm = this.mMesh = new THREE.InstancedMesh(mg, new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.4, metalness: 0.4, emissive: 0x302018 }), MAXM);
    mm.count = 0; mm.frustumCulled = false; mm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mm);
    for (let i = 0; i < MAXM; i++) this.miss.push({ on: false });
    // 衝撃波の 半球
    const dg = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const dm = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0xbfe8ff) }, uAlpha: { value: 0 } }, vertexShader: BEAM_V, fragmentShader: DOME_F,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.dome = { me: new THREE.Mesh(dg, dm), t: 1, dur: 1, r: 1, x: 0, z: 0 };
    this.dome.me.visible = false; this.dome.me.frustumCulled = false; this.dome.me.renderOrder = 5;
    scene.add(this.dome.me);
    // 空の渦 + 光の柱
    const pm = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uAmt: { value: 0 } }, vertexShader: PORTAL_V, fragmentShader: PORTAL_F, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const pg = new THREE.CircleGeometry(1, 48); pg.rotateX(Math.PI / 2);
    this.portalMesh = new THREE.Mesh(pg, pm);
    this.portalMesh.visible = false; this.portalMesh.frustumCulled = false; this.portalMesh.renderOrder = 4;
    scene.add(this.portalMesh);
    this.pillar = new THREE.Mesh(bg, beamMat(0x9fe8ff));
    this.pillar.visible = false; this.pillar.frustumCulled = false; this.pillar.renderOrder = 6;
    scene.add(this.pillar);
    this.portal = { on: false, amt: 0, x: 0, z: 0, y: 330, r: 340, pill: 0 };
  },

  reset() {
    for (const b of this.beams) { b.life = 0; b.me.visible = false; }
    for (const m of this.miss) m.on = false;
    this.mMesh.count = 0;
    this.dome.t = this.dome.dur; this.dome.me.visible = false;
    this.portal.on = false; this.portal.amt = 0; this.portal.pill = 0; this.portalMesh.visible = false; this.pillar.visible = false;
  },

  // 光線 i を (x0,y0,z0) → (x1,y1,z1) に。r = 太さ(m)。このステップだけ(毎ステップ 呼ぶ)
  beam(i, x0, y0, z0, x1, y1, z1, r, color, alpha = 1) {
    const b = this.beams[i]; if (!b) return;
    _d.set(x1 - x0, y1 - y0, z1 - z0);
    const len = _d.length() || 0.01;
    _q.setFromUnitVectors(_up, _d.multiplyScalar(1 / len));
    b.me.position.set(x0, y0, z0); b.me.quaternion.copy(_q); b.me.scale.set(r, len, r);
    const U = b.me.material.uniforms;
    if (color != null) U.uColor.value.setHex(color);
    U.uAlpha.value = alpha; U.uLen.value = len;
    b.life = 0.06; b.me.visible = true;
  },

  // ミサイル: 発射の位置 → 少し 上へ 飛んでから 曲がって ねらう所へ(ty = ねらう高さ)。当たったら onHit(x, y, z)
  missile(x, y, z, vx, vy, vz, tx, ty, tz, onHit, delay = 0) {
    for (const m of this.miss) if (!m.on) {
      Object.assign(m, { on: true, x, y, z, vx, vy, vz, tx, ty, tz, onHit, t: -delay, smokeT: rnd() * 0.05, spd: 150 + rnd() * 40 });
      return m;
    }
    return null;
  },

  // 衝撃波の 半球(r = 広がる 大きさ m)
  shock(x, z, r, dur = 0.8, color = 0xbfe8ff) {
    const d = this.dome; Object.assign(d, { x, z, r, dur, t: 0 }); d.me.material.uniforms.uColor.value.setHex(color);
  },

  // 空の渦(on = true で 出る / false で 消える)
  setPortal(on, x, z, pill = 0) {
    const p = this.portal; p.on = on;
    if (x !== undefined) { p.x = x; p.z = z; }
    p.pill = pill;
  },

  update(dt) {
    this._time += dt;
    const T = this._time % 1000;
    for (const b of this.beams) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.me.material.uniforms.uTime.value = T;
      if (b.life <= 0) b.me.visible = false;
    }
    // ミサイル
    let n = 0;
    const mm = this.mMesh;
    for (const m of this.miss) {
      if (!m.on) continue;
      m.t += dt;
      if (m.t < 0) continue;
      // はじめは 上へ、だんだん ねらう所へ 曲がる
      const dx = m.tx - m.x, dy = m.ty - m.y, dz = m.tz - m.z, d = Math.hypot(dx, dy, dz) || 1;
      const steer = Math.min(1, m.t * 1.4) * 9;
      m.vx += (dx / d * m.spd - m.vx) * Math.min(1, steer * dt);
      m.vy += (dy / d * m.spd - m.vy) * Math.min(1, steer * dt) - 6 * dt * (m.t < 0.4 ? 0 : 1);
      m.vz += (dz / d * m.spd - m.vz) * Math.min(1, steer * dt);
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      if (d < 6 || m.y <= 0.5 || m.t > 4) {
        m.on = false;
        if (m.onHit) try { m.onHit(m.x, Math.max(0, m.y), m.z); } catch (e) { /* そのまま */ }
        continue;
      }
      _d.set(m.vx, m.vy, m.vz).normalize();
      _q.setFromUnitVectors(_up, _d);
      _p.set(m.x, m.y, m.z); _s.set(1.9, 1.9, 1.9);
      mm.setMatrixAt(n++, _m.compose(_p, _q, _s));
      // 火と けむり
      const bx = m.x - _d.x * 3.2, by = m.y - _d.y * 3.2, bz = m.z - _d.z * 3.2;
      if (FX.glow) FX.glow(bx, by, bz, 2.6, 0xffb060, 3);
      if ((m.smokeT -= dt) <= 0 && FX.smoke) { m.smokeT = 0.045; FX.smoke(bx, by, bz, 2.2, 0.9, 0xc8c4bc, -_d.x * 4, -_d.y * 4 + 1, -_d.z * 4, 0.5); }
    }
    mm.count = n; mm.instanceMatrix.needsUpdate = true;
    // 衝撃波
    const D = this.dome;
    if (D.t < D.dur) {
      D.t += dt;
      const u = Math.min(1, D.t / D.dur), e = 1 - Math.pow(1 - u, 3);
      D.me.visible = u < 1;
      D.me.position.set(D.x, -D.r * 0.08, D.z);
      D.me.scale.set(D.r * e, D.r * e * 0.55, D.r * e);
      D.me.material.uniforms.uAlpha.value = (1 - u) * 0.9;
    }
    // 空の渦
    const P = this.portal;
    P.amt += ((P.on ? 1 : 0) - P.amt) * Math.min(1, dt * (P.on ? 3 : 1.5));
    const vis = P.amt > 0.01;
    this.portalMesh.visible = vis;
    if (vis) {
      this.portalMesh.position.set(P.x, P.y, P.z);
      this.portalMesh.scale.setScalar(P.r * (0.6 + 0.4 * P.amt));
      this.portalMesh.material.uniforms.uTime.value = T;
      this.portalMesh.material.uniforms.uAmt.value = P.amt;
    }
    this.pillar.visible = vis && P.pill > 0.01;
    if (this.pillar.visible) {
      this.pillar.position.set(P.x, 0, P.z); this.pillar.quaternion.identity();
      const w = 9 + 3 * Math.sin(T * 9);
      this.pillar.scale.set(w * P.pill, P.y, w * P.pill);
      const U = this.pillar.material.uniforms; U.uAlpha.value = P.amt * P.pill * 0.55; U.uTime.value = T; U.uLen.value = P.y;
    }
    void Engine;
  },
};
