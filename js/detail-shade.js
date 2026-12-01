// 作り込みの係(2026-12-02): 町の「地面・壁の足もと・屋根」を、形を増やさずに リアルにする。
//
// しくみ(描く回数・三角の数は 増えない。模様 2 枚と、1 画素あたり 計算 少し):
//  - 汚れのむら(大きい絵 1 枚 = 256 角・23m で 1 枚): 地面・床・屋根に「場所で決まる」汚れ・すり減り・しみ を重ねる。
//    同じ模様が 4〜12m ごとに くり返して見える(タイル感)を やわらげる。読むのは 1 画素 1 回(軽さのため 2 回 → 1 回にした)
//  - 角の暗がり(AO の地図 = 2048 角・1 色・マップ全体 1200m・4MB): 壁(World.boxes)のきわの地面を 暗くする。
//    起動を 重くしないよう、遊びはじめてから 1 コマ 4ms まで 少しずつ焼く(それまでは 暗がりなし)。地面・床の材質だけ(DTL_GROUND)
//    見下ろしで 建物が 地面に 「すわって」見える。建物の中でも 壁ぎわ・棚のまわりが 暗くなる
//  - 壁の足もと: 下の 1m ほどを 暗く・土の色に(はね返りの汚れ)、下 14m までに うすい雨だれのすじ(模様の読み 1 回)
//  - 雨: 地面の低い所・壁ぎわに 水たまり(暗く・つるつる・空が うつる)。World.wet で 出る
//  - 映りこみ: 車と ガラスのビル(M.car / office / apt / ribbon)の 暗い所(窓)に 空の色。ななめから見るほど強い(DTL_REFL)
//  - 画質 low: 汚れのむら・雨だれ・水たまり・映りこみ を はぶき、角の暗がりと 壁の足もとだけ
//
// 入れ方: World.generate の最後(描く前)に Detail.apply(World, quality)、World.update で Detail.update(wet)。材質の「おおもと」に しかけるので、
// 分身の材質(matVariant = Object.create)にも そのまま効く。cutout などの 前からある しかけは 先に呼んでから 足す
// (あとから しかける 召喚ロボの つぶれ(mecha-crush.js)も 同じ やり方で つながる)。
// 模様は 生の絵(DataTexture)。この模様は mem-diet の見回りが 届かないので、描く側へ送ったら 自分で 配列を捨てる(dropAfterUpload)。
import * as THREE from '../vendor/three/build/three.module.min.js';

const P = new THREE.Vector4(0, 0, 1, 0);     // AO の地図: 原点 x, z / 1÷大きさ / ぬれ具合(World.wet)
const K = new THREE.Vector4(0.45, 0.32, 0.3, 0.68);   // 汚れの色の強さ / 明るさのむら / 細かい すり減り / 角の暗がりの強さ
const U = { uDtlMacro: { value: null }, uDtlAO: { value: null }, uDtlP: { value: P }, uDtlK: { value: K } };

// ---------- 汚れのむらの絵(つなぎ目のない ゆらぎ) ----------
function hash(i, s) { let h = (i * 374761393 + s * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// 周期 per の なめらかな ゆらぎ(0..1)を out に w 倍で足す。S = 絵の大きさ
function octave(out, S, per, w, seed) {
  const g = new Float32Array(per * per);
  for (let i = 0; i < g.length; i++) g[i] = hash(i, seed);
  const k = per / S;
  for (let y = 0; y < S; y++) {
    const fy = y * k, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), r0 = (y0 % per) * per, r1 = ((y0 + 1) % per) * per;
    for (let x = 0; x < S; x++) {
      const fx = x * k, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), c0 = x0 % per, c1 = (x0 + 1) % per;
      const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx, b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
      out[y * S + x] += (a + (b - a) * sy) * w;
    }
  }
}
function fbm(S, pers, seed) {
  const o = new Float32Array(S * S); let tw = 0;
  pers.forEach(([per, w], i) => { octave(o, S, per, w, seed + i * 17); tw += w; });
  for (let i = 0; i < o.length; i++) o[i] /= tw;
  return o;
}
function macroTex() {
  const S = 256, N = S * S;
  // R: 大きな汚れ(0.5 が ふつう)/ G: 細かい すり減り・しみ / B: 水たまり(低い所)
  const R = fbm(S, [[4, 1], [8, 0.55], [16, 0.3], [32, 0.16], [64, 0.08]], 11);
  const G = fbm(S, [[32, 1], [64, 0.7], [128, 0.45]], 71);
  const Bq = fbm(S, [[4, 1], [8, 0.5], [16, 0.2]], 131);
  // 小さな しみ(ガム・油の点)を ぽつぽつ
  let s = 9;
  for (let k = 0; k < 900; k++) {
    s = (s * 16807) % 2147483647; const cx = s % S; s = (s * 16807) % 2147483647; const cy = s % S;
    s = (s * 16807) % 2147483647; const r = 1 + (s % 3), dk = 0.18 + (s % 7) * 0.03;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy) / (r + 0.5); if (d >= 1) continue;
      const i = ((cy + dy + S) % S) * S + (cx + dx + S) % S; G[i] -= dk * (1 - d * d);
    }
  }
  const px = new Uint8Array(N * 4);
  const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v) * 255;
  for (let i = 0; i < N; i++) {
    px[i * 4] = cl((R[i] - 0.5) * 1.9 + 0.5);
    px[i * 4 + 1] = cl((G[i] - 0.5) * 1.7 + 0.5);
    px[i * 4 + 2] = cl((Bq[i] - 0.5) * 2.0 + 0.5);
    px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}

// ---------- 角の暗がりの地図(壁の箱から 焼く) ----------
// 1 行ずつ / 1 列ずつ の 箱ぼかし(合計を 走らせる。半径に よらず 同じ速さ)。r0..r1 = 行(列)の はんい(何コマかに 分けるため)
function blurH(src, dst, S, r, r0, r1) {
  const n = 2 * r + 1;
  for (let y = r0; y < r1; y++) {
    const o = y * S; let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[o + Math.min(S - 1, Math.max(0, x))];
    for (let x = 0; x < S; x++) {
      dst[o + x] = (sum / n) | 0;
      sum += src[o + Math.min(S - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
}
function blurV(src, dst, S, r, c0, c1) {
  const n = 2 * r + 1;
  for (let x = c0; x < c1; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += src[Math.min(S - 1, Math.max(0, y)) * S + x];
    for (let y = 0; y < S; y++) {
      dst[y * S + x] = (sum / n) | 0;
      sum += src[Math.min(S - 1, y + r + 1) * S + x] - src[Math.max(0, y - r) * S + x];
    }
  }
}
// 描く側へ送ったら 元の配列を捨てる(mem-diet の見回りは この模様に 届かないので 自分で)
function dropAfterUpload(t) { t.onUpdate = () => { if (t.image) t.image.data = null; t.onUpdate = null; }; return t; }
function white1() {
  const t = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
  t.needsUpdate = true; return t;
}
// 角の暗がりの地図を 焼く仕事。起動を 重くしないよう、遊びはじめてから 1 コマに 数 ms ずつ 進める(yield で 区切る)
function* aoJob(W, S, size) {
  const half = size / 2, k = S / size, occ = new Uint8Array(S * S);
  const G = 0.3;      // 箱を 少し太らせる(うすい壁でも 暗がりが出るように)
  const boxes = W.boxes.slice();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.maxX - b.minX > 300 || b.maxZ - b.minZ > 300) continue;      // マップのまわりの壁
    const w = b.h >= 2 ? 255 : b.h >= 0.9 ? 190 : 110;
    const x0 = (b.minX - G + half) * k, x1 = (b.maxX + G + half) * k, z0 = (b.minZ - G + half) * k, z1 = (b.maxZ + G + half) * k;
    const ix0 = Math.max(0, Math.floor(x0)), ix1 = Math.min(S - 1, Math.floor(x1)), iz0 = Math.max(0, Math.floor(z0)), iz1 = Math.min(S - 1, Math.floor(z1));
    for (let z = iz0; z <= iz1; z++) {
      const cz = Math.min(z + 1, z1) - Math.max(z, z0);
      const o = z * S;
      for (let x = ix0; x <= ix1; x++) {
        const c = cz * (Math.min(x + 1, x1) - Math.max(x, x0));
        const v = occ[o + x] + w * c; occ[o + x] = v > 255 ? 255 : v;
      }
    }
    if ((i & 1023) === 1023) yield;
  }
  // 作業用の配列は 3 つ(4MB ずつ。焼きおわったら 捨てる)。広い暗がりを先に作り、occ は 近い暗がりの 入れ物に 使い回す
  const a = new Uint8Array(S * S), c = new Uint8Array(S * S);
  const STEP = 128;     // 1 回に 128 行(列)= 約 26 万点
  const pass = function* (fn, src, dst, r) { for (let i = 0; i < S; i += STEP) { fn(src, dst, S, r, i, Math.min(S, i + STEP)); yield; } };
  // 広い暗がり(建物に はさまれた 通り が 少し暗い。半径 約 4m)
  yield* pass(blurH, occ, a, 7); yield* pass(blurV, a, c, 7);
  // 近い暗がり(半径 約 1.8m を 2 回 = なめらか)→ occ に
  yield* pass(blurH, occ, a, 3); yield* pass(blurV, a, occ, 3); yield* pass(blurH, occ, a, 3); yield* pass(blurV, a, occ, 3);
  for (let i = 0; i < occ.length; i++) {
    const o = Math.min(255, occ[i] * 1.8 + c[i] * 0.3);
    a[i] = 255 - o;          // 1 = ひらけている
    if ((i & 1048575) === 1048575) yield;
  }
  let dark = 0; for (let i = 0; i < a.length; i += 7) if (a[i] < 200) dark++;
  Detail.aoDark = dark * 7 / a.length;      // 暗い所の割合(確認用)
  const t = new THREE.DataTexture(a, S, S, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.NoColorSpace; t.unpackAlignment = 1;
  t.needsUpdate = true;
  dropAfterUpload(t);
  return t;
}

// ---------- シェーダーに足す数行 ----------
const V_PARS = 'varying vec3 vDtlW;\nvarying float vDtlN;\n';
const V_MAIN = `
{
  vec4 dtlP = vec4( transformed, 1.0 );
  vec3 dtlN = objectNormal;
  #ifdef USE_INSTANCING
    dtlP = instanceMatrix * dtlP; dtlN = mat3( instanceMatrix ) * dtlN;
  #endif
  dtlP = modelMatrix * dtlP;
  vDtlW = dtlP.xyz;
  vDtlN = normalize( mat3( modelMatrix ) * dtlN ).y;
}`;
const F_PARS = `varying vec3 vDtlW;
varying float vDtlN;
uniform sampler2D uDtlAO;
uniform vec4 uDtlP;
uniform vec4 uDtlK;
#ifndef DTL_LOW
uniform sampler2D uDtlMacro;
#endif
`;
const F_COLOR = `
float dtlWet = 0.0;
float dtlRefl = 0.0;
{
  vec3 dW = vDtlW;
  if ( vDtlN > 0.6 ) {
    // 上を向いた面(地面・床・屋根)
    vec2 p = dW.xz;
    #ifndef DTL_LOW
    // 汚れの絵は 1 回だけ読む(23m で 1 枚。少し回して 道の向きと そろわないように)。軽量化のため 2 回 → 1 回
    vec4 ma = texture2D( uDtlMacro, vec2( p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8 ) * 0.043 );
    float g = ma.r;
    float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
    float dk = smoothstep( 0.42, 0.9, 1.0 - g );                 // しみ・土の汚れ(暗い方だけ はっきり)
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.32, 0.28, 0.22 ) * ( 0.5 + lum ), dk * uDtlK.x );
    diffuseColor.rgb *= ( 1.0 - dk * uDtlK.y ) * ( 1.0 + smoothstep( 0.62, 0.95, g ) * 0.07 ) * ( 1.0 + ( ma.g - 0.5 ) * uDtlK.z );
    #endif
    #ifdef DTL_GROUND
    if ( dW.y < 1.5 ) {      // 地面・床の材質だけ(ベンチの座面・車の屋根・屋上には かけない)。台の上の広場(〜1m)も入る
      float ao = texture2D( uDtlAO, ( p - uDtlP.xy ) * uDtlP.z ).r;
      diffuseColor.rgb *= mix( 1.0 - uDtlK.w, 1.0, ao * ao * ( 3.0 - 2.0 * ao ) );
      #ifndef DTL_LOW
      // 雨: 低い所に 水たまり(壁ぎわにも たまりやすい)
      if ( uDtlP.w > 0.01 ) dtlWet = uDtlP.w * smoothstep( 0.6, 0.7, ma.b + ( 1.0 - ao ) * 0.25 );
      diffuseColor.rgb *= 1.0 - 0.4 * dtlWet;
      #endif
    }
    #endif
  } else if ( abs( vDtlN ) < 0.35 ) {
    // 横を向いた面(壁): 足もとの暗がりと はね返りの汚れ、うすい雨だれ
    float h = max( dW.y, 0.0 );
    float base = exp( - h * 1.8 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.25, 0.22, 0.18 ) * ( 0.5 + dot( diffuseColor.rgb, vec3( 0.33 ) ) ), base * 0.32 );
    diffuseColor.rgb *= 1.0 - base * 0.22 - exp( - h * 0.45 ) * 0.08;
    #ifndef DTL_LOW
    if ( h < 14.0 ) {      // 雨だれのすじ(目に入る 下の方だけ)
      vec4 ms = texture2D( uDtlMacro, vec2( ( dW.x + dW.z ) * 0.071, h * 0.011 + 0.5 ) );
      diffuseColor.rgb *= 1.0 + ( ( ms.g - 0.5 ) * 0.2 + ( ms.r - 0.5 ) * 0.16 ) * smoothstep( 14.0, 9.0, h );
    }
    // 暗い所(窓ガラス・車の窓)に 空が うつる(下の 0.8m は タイヤ・すき間なので のぞく)。車と ガラスのビルの材質だけ(DTL_REFL)
    #ifdef DTL_REFL
    dtlRefl = smoothstep( 0.13, 0.035, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ) * smoothstep( 0.75, 0.95, h );
    #endif
    #endif
  }
}`;
const F_ROUGH = `
roughnessFactor = mix( roughnessFactor, 0.08, dtlWet );`;
// 映りこみ: 空(霧の色 = その時の空の明るさ)を、ななめから見るほど 強く。夜は 霧の色が暗いので 自然に 弱くなる
const F_EMIS = `
#if defined( USE_FOG ) && !defined( DTL_LOW )
if ( dtlRefl + dtlWet > 0.001 ) {      // 映る所だけ 計算する
  float fr = 1.0 - saturate( dot( normalize( vViewPosition ), normal ) );
  fr = fr * fr * fr;
  totalEmissiveRadiance += fogColor * ( dtlRefl * ( 0.03 + 0.4 * fr ) + dtlWet * ( 0.06 + 0.5 * fr ) );
}
#endif`;

function patch(sh, low, refl, ground) {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = V_PARS + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + V_MAIN);
  sh.fragmentShader = (low ? '#define DTL_LOW\n' : '') + (refl ? '#define DTL_REFL\n' : '') + (ground ? '#define DTL_GROUND\n' : '') + sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + F_PARS)
    .replace('#include <color_fragment>', '#include <color_fragment>' + F_COLOR)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + F_ROUGH)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + F_EMIS);
}

export const Detail = {
  U, P, K,
  ms: 0,          // 起動で かかった時間(確認用)
  mats: 0,        // しかけた材質の数(確認用)
  enabled: true,

  // 材質 m に しかける(最初に描く前に)。前からある しかけ(cutout など)は 先に呼ぶ
  hook(m, low, refl = false, ground = false) {
    if (!m || m.userData.dtl || !m.isMeshStandardMaterial) return;
    m.userData.dtl = true;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); patch(sh, low, refl, ground); };
    m.customProgramCacheKey = function () { return (low ? 'dtlL' : 'dtl') + (refl ? 'R' : '') + (ground ? 'G|' : '|') + prevKey.call(this); };
    this.mats++;
  },

  // World.generate の最後に。W.group の中の 動かない町の材質ぜんぶに しかける
  apply(W, quality) {
    if (!this.enabled) return;
    const t0 = performance.now(), low = quality === 'low', M = W.M;
    const size = 1200, S = 2048;
    P.set(-size / 2, -size / 2, 1 / size, 0);
    U.uDtlAO.value = white1();          // 焼きあがるまでは 暗がりなし
    this._job = aoJob(W, S, size);
    if (!low) U.uDtlMacro.value = dropAfterUpload(macroTex());
    const skip = new Set([M.foliage, M.glass, M.water, M.sea, M.arcade, M.sign, M.flame, M.pool, M.glow].filter(Boolean));
    const ok = (m) => m && m.isMeshStandardMaterial && !skip.has(m) && !m.flatShading && (!m.transparent || m === M.decal) && m.blending === THREE.NormalBlending;
    // 分身(Object.create)は おおもとに しかける
    const root = (m) => { while (m && !Object.prototype.hasOwnProperty.call(m, 'uuid')) m = Object.getPrototypeOf(m); return m; };
    // 映りこみは 車と ガラスのビル(窓の絵が 暗い所 = ガラス)だけ。地区の壁(M.facade)は つや消しの黒い壁が多いので つけない
    for (const k of ['car', 'office', 'apt', 'ribbon']) if (ok(M[k])) this.hook(M[k], low, true);
    // 角の暗がり・水たまりは 地面と床の材質だけ
    for (const k of ['asphalt', 'sidewalk', 'pave', 'ground', 'paint', 'decal', 'tile', 'lino', 'woodFloor', 'floorC']) if (ok(M[k])) this.hook(M[k], low, false, true);
    W.group.traverse((o) => {
      if (!o.isMesh) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m0 of ms) { const m = root(m0); if (ok(m)) this.hook(m, low); }
    });
    for (const k in M) if (ok(M[k])) this.hook(M[k], low);
    this.ms = Math.round(performance.now() - t0);
  },

  // 毎コマ(安い): ぬれ具合 / 暗がりの地図を 少しずつ焼く(1 回 4ms まで)
  update(wet) {
    P.w = wet || 0;
    const j = this._job;
    if (j) {
      const t0 = performance.now();
      let r;
      do { r = j.next(); } while (!r.done && performance.now() - t0 < 4);
      this.jobMs += performance.now() - t0;
      if (r.done) { this._job = null; if (r.value) { U.uDtlAO.value = r.value; this.aoReady = true; } }
    }
  },
  jobMs: 0, aoReady: false,
};
