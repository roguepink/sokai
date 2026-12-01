// 召喚ロボの係: 建物ごと 町を こわす(World.crush の 中身)。
//
// 建物は 区画ごとに 1 つの形に まとめてあるので、1 軒ずつ 消せない。そこで:
//   (1) 「つぶれた所の地図」(マップ全体を 512×512 の 小さな絵。1 マス 約 2.3m)を 持つ。
//       町の 材質ぜんぶの 頂点の計算に 数行を足して、地図の上で つぶれた所の 頂点を 地面の高さ近くまで 下げる
//       (少し外へ 広げ・でこぼこに = がれきの山)。影の計算(customDepthMaterial)も 同じに する。
//       → 建物・木・柵・看板が その場で 崩れ落ちて 低い がれきになる。描く回数は 増えない。
//       つぶれ方は 0.9 秒かけて 進む(地図を 1 秒 20 回まで 書きなおす)
//   (2) ぶつかりの箱を 消す(World._removeBox。通れるようになる・道さがし地図も 直る)。中に入れる建物も 消える
//   (3) がれきの山(まとめ描き 1 回)・土ぼこり・火・煙の柱(数に上限。使い回し)
//   (4) 次のゲーム(イベント reset)で ぜんぶ 元どおり
// 使い方: World.crush(x, z, r, {fx}) → こわれた 建物の数。Crush.install(World) を マップを作ったあと・最初に描く前に 1 回
import * as THREE from '../vendor/three/build/three.module.min.js';
import { Engine } from './engine.js';
import { FX } from './fx.js';
import { Events } from './events.js';

const TEX = 512;
const MAX_PILE = 150, MAX_STACK = 14, MAX_FIRE = 26;
const rnd = Math.random;

// 頂点の計算: 地図で つぶれた所(ck)の 高さを 下げる
const V_PARS = 'uniform sampler2D uCrushTex;\nuniform vec4 uCrushMap;\n#ifndef CRUSH_NOVARY\nvarying float vCrush;\n#endif\n';
const PROJ = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
#ifndef CRUSH_NOVARY
vCrush = 0.0;
#endif
if ( uCrushMap.w > 0.5 ) {
	vec4 cw = modelMatrix * mvPosition;
	vec2 cuv = ( cw.xz - uCrushMap.xy ) * uCrushMap.z;
	float ck = ( cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0 ) ? texture2D( uCrushTex, cuv ).r : 0.0;
	if ( ck > 0.004 && cw.y > 0.08 ) {
		float h = cw.y;
		float n = fract( sin( dot( floor( cw.xz * 0.45 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
		cw.y = mix( h, 0.08 + h * 0.05 + n * min( 1.8, h * 0.3 ), ck );
		cw.xz += ck * min( h, 30.0 ) * 0.06 * vec2( sin( h * 1.7 + cw.z * 0.31 ), cos( h * 1.3 + cw.x * 0.29 ) );
#ifndef CRUSH_NOVARY
		vCrush = ck;
#endif
	}
	mvPosition = viewMatrix * cw;
} else {
	mvPosition = modelViewMatrix * mvPosition;
}
gl_Position = projectionMatrix * mvPosition;`;
// 色: つぶれた所は すすけて 暗く・土色に
const F_FOG = `gl_FragColor.rgb = mix( gl_FragColor.rgb, gl_FragColor.rgb * vec3( 0.42, 0.38, 0.34 ), vCrush );
#include <fog_fragment>`;

function patchShader(sh, U, depth) {
  sh.uniforms.uCrushTex = U.uCrushTex; sh.uniforms.uCrushMap = U.uCrushMap;
  if (sh.vertexShader.indexOf('#include <project_vertex>') < 0) return;
  sh.vertexShader = (depth ? '#define CRUSH_NOVARY\n' : '') + V_PARS + sh.vertexShader.replace('#include <project_vertex>', PROJ);
  if (!depth && sh.fragmentShader.indexOf('#include <fog_fragment>') >= 0) sh.fragmentShader = 'varying float vCrush;\n' + sh.fragmentShader.replace('#include <fog_fragment>', F_FOG);
  else if (!depth) sh.vertexShader = '#define CRUSH_NOVARY\n' + sh.vertexShader;
}

// がれきの山の 形(1×1 の 地面に 高さ 1。こわれた かべの かたまり)
function pileGeo() {
  const parts = [];
  const add = (g, x, y, z, rx, ry, rz) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); parts.push(g.index ? g.toNonIndexed() : g); };
  add(new THREE.ConeGeometry(0.62, 0.9, 7, 1), 0, 0.45, 0, 0, 0.3, 0);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, d = 0.18 + (i % 3) * 0.13;
    add(new THREE.BoxGeometry(0.22 + rnd() * 0.25, 0.08 + rnd() * 0.16, 0.12 + rnd() * 0.25), Math.cos(a) * d, 0.18 + rnd() * 0.45, Math.sin(a) * d, rnd() * 1.2, rnd() * 3, rnd() * 1.2);
  }
  add(new THREE.DodecahedronGeometry(0.3, 0), 0.25, 0.3, -0.2, 0.4, 0, 0.3);
  add(new THREE.DodecahedronGeometry(0.24, 0), -0.28, 0.22, 0.18, 0.1, 0.5, 0.2);
  // 鉄骨(細い棒)
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.03, 0.75, 0.03), (rnd() - 0.5) * 0.4, 0.62, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 1.2, 0, (rnd() - 0.5) * 1.2);
  let n = 0; for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  parts.forEach((p, i) => {
    p.computeVertexNormals();
    pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3);
    const steel = i >= parts.length - 3, v = steel ? 0.32 : 0.55 + rnd() * 0.35, warm = steel ? 1.25 : 1;
    for (let k = 0; k < p.attributes.position.count; k++) { col[(o + k) * 3] = v * warm; col[(o + k) * 3 + 1] = v * (steel ? 0.8 : 0.96); col[(o + k) * 3 + 2] = v * (steel ? 0.65 : 0.9); }
    o += p.attributes.position.count;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _boxes = [], _blds = new Set();

export const Crush = {
  W: null, installed: false,
  data: null, tex: null, U: null,
  anims: [], dirty: false, upT: 0,
  removed: [],              // 消した箱(次のゲームで もどす)
  blds: [],                 // 消した 中に入れる建物
  piles: null, pileN: 0, pileI: 0,
  stacks: [], fires: 0, count: 0,
  _stamp: 0,

  install(W) {
    if (this.installed || !W || !W.group) return;
    this.installed = true;
    this.W = W;
    const size = W.half * 2;
    this.data = new Uint8Array(TEX * TEX);
    const t = this.tex = new THREE.DataTexture(this.data, TEX, TEX, THREE.RedFormat, THREE.UnsignedByteType);
    // あとから 書きかえる(軽量化の mem-diet に 捨てさせない: userData.keep)
    t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.userData.keep = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    this.U = { uCrushTex: { value: t }, uCrushMap: { value: new THREE.Vector4(-W.half, -W.half, 1 / size, 0) } };
    this.texel = size / TEX;
    // 町の材質に しかける(最初に描く前)
    const U = this.U, done = new Set();
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (sh) => patchShader(sh, U, true);
    depth.customProgramCacheKey = () => 'crushDepth1';
    this.depth = depth;
    const patch = (mt) => {
      if (!mt || done.has(mt)) return;
      done.add(mt);
      if (mt.isShaderMaterial || mt.isRawShaderMaterial || mt.isPointsMaterial || mt.isLineBasicMaterial || mt.isSpriteMaterial || mt.userData.noCrush) return;
      const ob = mt.onBeforeCompile, key0 = mt.customProgramCacheKey();
      mt.onBeforeCompile = function (sh, r) { ob.call(this, sh, r); patchShader(sh, U, false); };
      mt.customProgramCacheKey = () => key0 + '|crush1';
      mt.needsUpdate = true;
    };
    let nMesh = 0;
    W.group.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.userData.noCrush) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some((mt) => mt && (mt.isShaderMaterial || mt.isRawShaderMaterial))) return;
      for (const mt of mats) patch(mt);
      nMesh++;
      // 影も つぶす(すかしの模様が ない 材質だけ。木の葉などは そのまま)
      const mt = mats[0];
      if (o.castShadow && !Array.isArray(o.material) && mt && !mt.alphaTest && !mt.alphaMap && !mt.alphaHash && !o.customDepthMaterial) o.customDepthMaterial = depth;
    });
    this.nMesh = nMesh; this.nMat = done.size;
    // 建物 → その建物の 箱(中に入れる建物を まとめて 消すため)
    this._bBoxes = new Map();
    for (const b of W.boxes) if (b.building) { let l = this._bBoxes.get(b.building); if (!l) this._bBoxes.set(b.building, l = []); l.push(b); }
    // がれきの山
    const pm = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x9a9088, roughness: 0.95, metalness: 0.05, flatShading: true });
    const im = this.piles = new THREE.InstancedMesh(pileGeo(), pm, MAX_PILE);
    im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.name = 'mechaRubble';
    Engine.scene.add(im);
    Events.on('reset', () => this.reset());
  },

  // ---------- こわす ----------
  crush(x, z, r, o = {}) {
    const W = this.W; if (!W || !W.grid) return 0;
    const st = ++this._stamp;
    _boxes.length = 0; _blds.clear();
    const c0 = W._cell(x - r - 2, z - r - 2), c1 = W._cell(x + r + 2, z + r + 2), hf = W.half - 4;
    for (let gz = c0.z; gz <= c1.z; gz++) for (let gx = c0.x; gx <= c1.x; gx++) {
      const cell = W.grid[gz * W.gw + gx];
      for (let k = 0; k < cell.length; k++) {
        const b = W.boxes[cell[k]];
        if (b.dead || b._cst === st) continue;
        b._cst = st;
        if (b.minX < -hf || b.maxX > hf || b.minZ < -hf || b.maxZ > hf) continue;      // マップの まわりの壁
        const nx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x, nz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
        if ((x - nx) ** 2 + (z - nz) ** 2 > r * r) continue;
        if (b.building) _blds.add(b.building);
        b._cin = st; _boxes.push(b);
      }
    }
    // 中に入れる建物は まるごと
    for (const B of _blds) {
      const l = this._bBoxes.get(B);
      if (l) for (const b of l) if (!b.dead && b._cin !== st) { b._cin = st; _boxes.push(b); }
      if (B._crushed) continue;
      B._crushed = { minX: B.minX, minZ: B.minZ, maxX: B.maxX, maxZ: B.maxZ };
      this.blds.push(B);
      this._mark(B.minX - 1.5, B.minZ - 1.5, B.maxX + 1.5, B.maxZ + 1.5);
      B.minX = B.maxX = B.minZ = B.maxZ = 1e7;
    }
    let n = 0, fxn = 0;
    for (const b of _boxes) {
      const w = b.maxX - b.minX, d = b.maxZ - b.minZ, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, h = b.h || 3;
      const big = h >= 4.5 && w * d >= 20;
      this.removed.push({ b, minX: b.minX, minZ: b.minZ, maxX: b.maxX, maxZ: b.maxZ });
      // 見た目: 箱の 足もとを つぶす(大きい建物は 少し はみ出して = ひさし・看板も)
      const pad = big ? 1.8 : 0.8;
      this._mark(b.minX - pad, b.minZ - pad, b.maxX + pad, b.maxZ + pad);
      W._removeBox(b);
      if (!big) continue;
      n++;
      if (o.fx !== false && fxn < 7) { fxn++; this._collapseFx(cx, cz, w, d, h); }
    }
    // 円の中の 小物・木・地面の物も
    this._markCircle(x, z, r);
    if (W.damage) W.damage(x, z, r, 1e6, { cause: 'explosion' });
    this.count += n;
    if (n) Events.emit('mechaCrush', { x, z, r, n });
    return n;
  },

  // 1 軒 崩れる: がれきの山・土ぼこり・かけら・火・煙の柱
  _collapseFx(cx, cz, w, d, h) {
    const im = this.piles, i = this.pileI;
    this.pileI = (i + 1) % MAX_PILE; this.pileN = Math.min(MAX_PILE, this.pileN + 1);
    const ph = Math.min(7, 1.2 + h * 0.16);
    _p.set(cx, 0, cz); _q.setFromEuler(_e.set(0, rnd() * 6.28, 0)); _s.set(Math.min(w, 40) * 0.95, ph, Math.min(d, 40) * 0.95);
    im.setMatrixAt(i, _m4.compose(_p, _q, _s)); im.count = this.pileN; im.instanceMatrix.needsUpdate = true;
    if (!FX.smoke) return;
    const sz = Math.min(14, 4 + Math.sqrt(w * d) * 0.25);
    for (let k = 0; k < 4; k++) FX.smoke(cx + (rnd() - 0.5) * w, 1 + rnd() * h * 0.5, cz + (rnd() - 0.5) * d, sz, 3 + rnd() * 2, 0x8a7f72, (rnd() - 0.5) * 6, 2 + rnd() * 4, (rnd() - 0.5) * 6, 0.75);
    for (let k = 0; k < 2; k++) FX.smoke(cx + (rnd() - 0.5) * w * 1.4, 0.6, cz + (rnd() - 0.5) * d * 1.4, sz * 0.7, 2.2, 0xa09582, (rnd() - 0.5) * 18, 0.6, (rnd() - 0.5) * 18, 0.6);
    if (FX.debris) FX.debris(cx, h * 0.5, cz, 10, 10 + h * 0.4, 0x6a625a, 0.6, 2.5);
    if (rnd() < 0.45 && this.fires < MAX_FIRE && this.W.addFire) { this.fires++; this.W.addFire(cx + (rnd() - 0.5) * w * 0.5, ph * 0.6, cz + (rnd() - 0.5) * d * 0.5, 2.2 + rnd() * 1.5, 40 + rnd() * 30); }
    if (rnd() < 0.6) {
      const s = { x: cx, z: cz, t: 0, life: 35 + rnd() * 25, size: 5 + Math.min(6, Math.sqrt(w * d) * 0.12), tick: rnd() * 0.3 };
      if (this.stacks.length >= MAX_STACK) this.stacks.shift();
      this.stacks.push(s);
    }
  },

  // 地図に 四角 / 丸 を 書く(0.9 秒かけて 0 → 1)
  _mark(x0, z0, x1, z1) {
    const W = this.W, k = 1 / this.texel;
    const a0 = Math.max(0, Math.floor((x0 + W.half) * k)), a1 = Math.min(TEX - 1, Math.ceil((x1 + W.half) * k));
    const b0 = Math.max(0, Math.floor((z0 + W.half) * k)), b1 = Math.min(TEX - 1, Math.ceil((z1 + W.half) * k));
    this.anims.push({ a0, a1, b0, b1, t: 0, dur: 0.85, circle: false });
  },
  _markCircle(x, z, r) {
    const W = this.W, k = 1 / this.texel;
    const cx = (x + W.half) * k, cz = (z + W.half) * k, rr = r * k;
    this.anims.push({ a0: Math.max(0, Math.floor(cx - rr)), a1: Math.min(TEX - 1, Math.ceil(cx + rr)), b0: Math.max(0, Math.floor(cz - rr)), b1: Math.min(TEX - 1, Math.ceil(cz + rr)), cx, cz, rr, t: 0, dur: 0.6, circle: true });
  },

  // 毎ステップ
  update(dt) {
    if (!this.installed) return;
    // 地図の 書きなおし(1 秒 20 回まで)
    this.upT -= dt;
    if (this.anims.length && this.upT <= 0) {
      this.upT = 0.05;
      const D = this.data;
      for (let i = this.anims.length - 1; i >= 0; i--) {
        const A = this.anims[i];
        A.t += 0.05;
        const u = Math.min(1, A.t / A.dur), v = Math.round(255 * u * u * (3 - 2 * u));
        for (let b = A.b0; b <= A.b1; b++) for (let a = A.a0; a <= A.a1; a++) {
          let w = v;
          if (A.circle) { const d = Math.hypot(a - A.cx, b - A.cz) / A.rr; if (d >= 1) continue; w = Math.round(v * Math.min(1, (1 - d) * 4)); }
          const id = b * TEX + a; if (D[id] < w) D[id] = w;
        }
        if (u >= 1) this.anims.splice(i, 1);
      }
      this.tex.needsUpdate = true;
      this.U.uCrushMap.value.w = 1;
    }
    // 煙の柱
    for (let i = this.stacks.length - 1; i >= 0; i--) {
      const s = this.stacks[i];
      s.t += dt;
      if (s.t > s.life) { this.stacks.splice(i, 1); continue; }
      if ((s.tick -= dt) > 0 || !FX.smoke) continue;
      s.tick = 0.34 + rnd() * 0.14;
      const f = Math.min(1, (s.life - s.t) / 8, s.t * 2 + 0.3);
      FX.smoke(s.x + (rnd() - 0.5) * 4, 3 + rnd() * 2, s.z + (rnd() - 0.5) * 4, s.size * (0.8 + rnd() * 0.5), 5.5 + rnd() * 2, rnd() < 0.5 ? 0x2c2926 : 0x45403a, 1.5 + rnd(), 7 + rnd() * 4, 0.6, 0.55 * f);
    }
  },

  // ---------- 次のゲーム: 元どおり ----------
  reset() {
    const W = this.W; if (!W) return;
    const nv = W.nav, hf = W.half;
    for (let i = this.removed.length - 1; i >= 0; i--) {
      const r = this.removed[i], b = r.b;
      b.minX = r.minX; b.minZ = r.minZ; b.maxX = r.maxX; b.maxZ = r.maxZ; b.dead = false;
      if (nv) {
        const w = nv.w;
        const x0 = Math.max(0, Math.floor((b.minX - 0.35 + hf) / nv.size)), x1 = Math.min(w - 1, Math.floor((b.maxX + 0.35 + hf) / nv.size));
        const z0 = Math.max(0, Math.floor((b.minZ - 0.35 + hf) / nv.size)), z1 = Math.min(w - 1, Math.floor((b.maxZ + 0.35 + hf) / nv.size));
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) nv.blocked[z * w + x] = 1;
      }
    }
    for (const B of this.blds) { const c = B._crushed; if (c) { B.minX = c.minX; B.minZ = c.minZ; B.maxX = c.maxX; B.maxZ = c.maxZ; B._crushed = null; } }
    this.removed.length = 0; this.blds.length = 0;
    this.data.fill(0); this.tex.needsUpdate = true; this.U.uCrushMap.value.w = 0; this.anims.length = 0;
    this.pileN = 0; this.pileI = 0; this.piles.count = 0;
    this.stacks.length = 0; this.fires = 0; this.count = 0;
  },
};
