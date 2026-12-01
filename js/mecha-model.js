// 召喚ロボの係: 機神ソラガネ の 体(高さ 約 170m)。このゲームだけの オリジナルの形。
//   - 白い 角ばった装甲(パネルの継ぎ目の模様)+ 紺の装甲 + 濃い鉄色の骨組み + 金の縁どり + 水色に光るライン
//   - 顔: 下向きの「∨」の形に光る 1 本のバイザー(目が 2 つの顔に しない)/ 額に 金の小さな刃 1 枚 / こめかみから 後ろへ流れる 2 本のアンテナ
//   - 大きな肩の装甲(上に ミサイルの箱)/ 胸のまん中に 六角形の光る炉(必殺の胸のビーム)/ 背中に 推進器 4 つと 上へ広がる 2 枚の翼
//   - 右手に 長いビームライフル、左手に ビームサーベルの柄(刃は 使う時だけ のびる)
// しくみ: boss-kit.js の Rig(骨つきの 1 つの体)。設計の 1 = 10m。材質 7 つ = 描く回数 7 + 影 3。頂点 約 2 万。
//   体の材質は 霧を 弱く(遠くから 全身を 映しても かすまない)
import * as THREE from '../vendor/three/build/three.module.min.js';
import { Rig, canvasTex } from './boss-kit.js';
import { Air } from './depth-air.js';

export const MS = 10;                 // 設計 1 = 10m
export const HIP_Y = 9.7;             // こしの高さ(設計)
export const THIGH = 4.4, SHIN = 4.45, ANKLE = 0.6;
export const ARM1 = 3.0, ARM2 = 3.0;
const { sin, cos, PI, min, max, abs } = Math;
const R = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------
// 形の道具: 面取りした 角柱(輪を 下から 上へ つなぐ)。角ばった 装甲の面になる(平らな影)
// rings = [{ y, a(横の半分), b(前後の半分), k(面取り 0..0.5), x, z(中心のずれ) }]
// ---------------------------------------------------------------
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _N = new THREE.Vector3(), _O = new THREE.Vector3();
function ringPts(r) {
  const a = r.a, b = r.b, k = (r.k == null ? 0.22 : r.k) * Math.min(a, b) * 2, x = r.x || 0, z = r.z || 0, y = r.y;
  // 上から見て まわる順(8 点)
  return [[x + a, y, z - b + k], [x + a, y, z + b - k], [x + a - k, y, z + b], [x - a + k, y, z + b], [x - a, y, z + b - k], [x - a, y, z - b + k], [x - a + k, y, z - b], [x + a - k, y, z - b]];
}
function poly(rings, uvs = 0.5, capTop = true, capBot = true) {
  const pos = [], uv = [];
  const cx = rings.reduce((s, r) => s + (r.x || 0), 0) / rings.length, cz = rings.reduce((s, r) => s + (r.z || 0), 0) / rings.length;
  const tri = (p, q, r, outX, outY, outZ) => {
    _A.set(p[0], p[1], p[2]); _B.set(q[0], q[1], q[2]); _C.set(r[0], r[1], r[2]);
    _N.subVectors(_B, _A).cross(_O.subVectors(_C, _A));
    if (_N.x * outX + _N.y * outY + _N.z * outZ < 0) { const t = q; q = r; r = t; _N.negate(); }
    const ax = abs(_N.x), ay = abs(_N.y), az = abs(_N.z);
    for (const v of [p, q, r]) {
      pos.push(v[0], v[1], v[2]);
      if (ax >= ay && ax >= az) uv.push(v[2] * uvs, v[1] * uvs);
      else if (az >= ay) uv.push(v[0] * uvs, v[1] * uvs);
      else uv.push(v[0] * uvs, v[2] * uvs);
    }
  };
  const P = rings.map(ringPts);
  for (let r = 0; r < P.length - 1; r++) {
    const lo = P[r], hi = P[r + 1];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const mx = (lo[i][0] + lo[j][0] + hi[i][0] + hi[j][0]) / 4 - (((rings[r].x || 0) + (rings[r + 1].x || 0)) / 2);
      const mz = (lo[i][2] + lo[j][2] + hi[i][2] + hi[j][2]) / 4 - (((rings[r].z || 0) + (rings[r + 1].z || 0)) / 2);
      tri(lo[i], lo[j], hi[j], mx, 0, mz); tri(lo[i], hi[j], hi[i], mx, 0, mz);
    }
  }
  const cap = (ring, up) => { const c = [ring.reduce((s, p) => s + p[0], 0) / 8, ring[0][1], ring.reduce((s, p) => s + p[2], 0) / 8]; for (let i = 0; i < 8; i++) tri(c, ring[i], ring[(i + 1) % 8], 0, up, 0); };
  if (capBot) cap(P[0], -1);
  if (capTop) cap(P[P.length - 1], 1);
  void cx; void cz;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
// 下 (w0, d0) → 上 (w1, d1) の 角柱(y = 0 から h)
function prism(w0, d0, w1, d1, h, k = 0.22, uvs) { return poly([{ y: 0, a: w0 / 2, b: d0 / 2, k }, { y: h, a: w1 / 2, b: d1 / 2, k }], uvs); }
// まん中が y = 0 の 角柱
function cprism(w0, d0, w1, d1, h, k) { const g = prism(w0, d0, w1, d1, h, k); g.translate(0, -h / 2, 0); return g; }
function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }
function cyl(r0, r1, h, s = 8, open = false) { return new THREE.CylinderGeometry(r0, r1, h, s, 1, open); }
// 板の刃(根元 = 0 から +y へ。先は細く とがる)
function blade(w0, d0, h, tip = 0.15) { return poly([{ y: 0, a: w0 / 2, b: d0 / 2, k: 0.3 }, { y: h * 0.75, a: w0 * 0.42, b: d0 * 0.42, k: 0.3 }, { y: h, a: w0 * tip / 2, b: d0 * tip / 2, k: 0.3 }]); }

// ---------------------------------------------------------------
// 模様(パネルの 継ぎ目・小さな 印)
// ---------------------------------------------------------------
function panelTex(key, base, line, o = {}) {
  return canvasTex('mecha' + key, 512, 512, (c, S) => {
    c.fillStyle = base; c.fillRect(0, 0, S, S);
    // うすい むら
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${o.dark ? 255 : 0},${o.dark ? 255 : 0},${o.dark ? 255 : 0},${R(0.01, 0.04)})`; c.fillRect(R(0, S), R(0, S), R(20, 120), R(20, 120)); }
    // 板を 分ける(四角を 何回か 割る)
    const rects = [[0, 0, S, S]];
    for (let n = 0; n < 26; n++) {
      const i = (Math.random() * rects.length) | 0, r = rects[i];
      if (r[2] < 60 && r[3] < 60) continue;
      rects.splice(i, 1);
      if (r[2] > r[3]) { const s = r[2] * R(0.3, 0.7); rects.push([r[0], r[1], s, r[3]], [r[0] + s, r[1], r[2] - s, r[3]]); }
      else { const s = r[3] * R(0.3, 0.7); rects.push([r[0], r[1], r[2], s], [r[0], r[1] + s, r[2], r[3] - s]); }
    }
    for (const r of rects) {
      // 板ごとに 少し 明るさを かえる
      c.fillStyle = `rgba(${o.dark ? 255 : 255},255,255,${R(0, o.dark ? 0.05 : 0.08)})`; c.fillRect(r[0] + 2, r[1] + 2, r[2] - 4, r[3] - 4);
      c.strokeStyle = line; c.lineWidth = 2.2; c.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
      // 継ぎ目の 光の すじ(上の ふち)
      c.strokeStyle = o.dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(r[0] + 3, r[1] + 4); c.lineTo(r[0] + r[2] - 3, r[1] + 4); c.stroke();
      if (Math.random() < 0.35) { c.fillStyle = line; for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(r[0] + 7 + (k % 2) * (r[2] - 14), r[1] + 7 + (k > 1 ? r[3] - 14 : 0), 2, 0, 7); c.fill(); } }
    }
    // 小さな 印(注意の しま・番号)
    if (o.marks) {
      for (let i = 0; i < 5; i++) {
        const x = R(20, S - 80), y = R(20, S - 30);
        for (let k = 0; k < 6; k++) { c.fillStyle = k % 2 ? '#1a1a1a' : '#e8b818'; c.beginPath(); c.moveTo(x + k * 9, y); c.lineTo(x + k * 9 + 9, y); c.lineTo(x + k * 9 + 3, y + 10); c.lineTo(x + k * 9 - 6, y + 10); c.fill(); }
      }
      c.fillStyle = 'rgba(30,40,60,0.75)'; c.font = 'bold 22px sans-serif';
      c.fillText('SG-01', R(30, 380), R(40, 480)); c.fillText('07', R(30, 420), R(40, 480));
      c.font = 'bold 12px sans-serif'; c.fillText('SORAGANE', R(30, 400), R(40, 480)); c.fillText('NO STEP', R(30, 400), R(40, 480));
      c.fillStyle = 'rgba(200,30,40,0.85)'; c.fillRect(R(30, 420), R(30, 460), 34, 8);
    }
    // 骨組み: 細かい みぞ
    if (o.frame) {
      c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 3;
      for (let y = 0; y < S; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(S, y); c.stroke(); }
      c.fillStyle = 'rgba(255,255,255,0.06)'; for (let y = 2; y < S; y += 16) c.fillRect(0, y, S, 3);
    }
  });
}
// 炎(根元が明るく、先へ 消える)
function flameTex() {
  return canvasTex('mechaFlame', 32, 128, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(190,240,255,1)'); g.addColorStop(0.5, 'rgba(60,150,255,0.6)'); g.addColorStop(1, 'rgba(20,40,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 32, 128);
    void W; void H;
  });
}

// 霧を 弱く + 遠くでも ふちが 光る(kaiju と同じ 考え方。かすまずに 全身が 見える)
function weakFog(mt, k, key) {
  mt.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
      #else
        float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
      #endif
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor * ${k.toFixed(2)} );
    #endif`);
  };
  mt.customProgramCacheKey = () => 'mechaFog' + key + k.toFixed(2);
}


// ---------------------------------------------------------------
// 体を作る。返すのは m = { root, tilt, j(骨), mats, glow, flame, … }
// ---------------------------------------------------------------
export function buildMecha() {
  const m = { root: new THREE.Group(), tilt: new THREE.Group(), mats: [], glows: [], meshes: [], j: {} };
  m.root.name = 'mecha';
  m.root.add(m.tilt);
  const std = (o, key, fog = 0.3) => { const mt = new THREE.MeshStandardMaterial(o); weakFog(mt, fog, key); m.mats.push(mt); return mt; };
  const white = std({ map: panelTex('W', '#f0f2f5', 'rgba(36,46,60,0.7)', { marks: true }), color: 0xffffff, roughness: 0.5, metalness: 0.08 }, 'w');
  const navy = std({ map: panelTex('N', '#24387a', 'rgba(5,10,25,0.85)', { dark: true }), color: 0xffffff, roughness: 0.4, metalness: 0.25 }, 'n');
  const frame = std({ map: panelTex('F', '#3a3f48', 'rgba(0,0,0,0.6)', { dark: true, frame: true }), color: 0xffffff, roughness: 0.38, metalness: 0.7 }, 'f');
  const gold = std({ color: 0xd8a640, roughness: 0.28, metalness: 0.95, emissive: 0x3a2400, emissiveIntensity: 1 }, 'g');
  const red = std({ color: 0xc81c2c, roughness: 0.4, metalness: 0.2, emissive: 0x200204 }, 'r');
  const glow = std({ color: 0x0a2830, emissive: 0x60eeff, emissiveIntensity: 2.0, roughness: 0.3 }, 'c', 0.15);
  const flame = new THREE.MeshBasicMaterial({ map: flameTex(), color: 0xaee8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  m.mats.push(flame);
  // サーベルの 刃の しん(昼の空でも 見える 明るい色。光のにじみで 輝く)
  const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.6, 2.6, 2.8), fog: false });
  m.mats.push(bladeMat);
  for (const mt of [white, navy, frame, red]) Air.rim(mt);
  white.userData.shadow = navy.userData.shadow = frame.userData.shadow = true;
  m.glow = glow; m.flame = flame; m.gold = gold;
  m.white = white; m.navy = navy; m.frameMat = frame;
  const j = m.j;

  const G = new Rig(m);
  const add = (b, g, mt, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => G.add(b, g, mt, x, y, z, rx, ry, rz, sx, sy, sz);
  // 左右 ふたつ(s = +1 右 / -1 左。右 = +x)
  const pair = (fn) => { fn(1); fn(-1); };

  // ========== こし ==========
  const hips = j.hips = G.bone(null, 0, HIP_Y, 0);
  add(hips, cprism(2.0, 1.6, 1.8, 1.4, 1.0), frame, 0, 0, 0);
  add(hips, poly([{ y: -1.2, a: 0.2, b: 0.32, k: 0.3 }, { y: -0.3, a: 0.55, b: 0.46 }, { y: 0.35, a: 0.62, b: 0.5 }]), navy, 0, 0, -0.66);      // まえだれ
  add(hips, box(0.3, 0.2, 0.12), red, 0, -0.35, -1.14);
  add(hips, box(0.12, 0.5, 0.06), glow, 0, -0.02, -1.16);
  pair((s) => {
    // 前の すそ(外へ少し 開く)
    add(hips, prism(1.05, 0.24, 0.92, 0.2, 1.75, 0.2), white, s * 0.85, -1.5, -0.86, -0.18, 0, s * 0.08);
    add(hips, box(0.78, 0.07, 0.06), gold, s * 0.85, -1.38, -1.02, -0.18, 0, s * 0.08);
    add(hips, prism(0.5, 0.1, 0.4, 0.08, 0.6, 0.2), navy, s * 0.85, -1.45, -1.0, -0.18, 0, s * 0.08);
    // 横の すそ(大きい)
    add(hips, prism(0.26, 1.45, 0.22, 1.3, 2.0, 0.2), white, s * 1.38, -1.6, 0.02, 0, 0, s * 0.2);
    add(hips, box(0.05, 1.3, 0.06), glow, s * 1.55, -0.9, -0.45, 0, 0, s * 0.2);
    // うしろの すそ
    add(hips, prism(0.95, 0.22, 0.85, 0.2, 1.45, 0.2), navy, s * 0.58, -1.25, 0.85, 0.22, 0, 0);
  });

  // ========== 脚 ==========
  pair((s) => {
    const side = s > 0 ? 'R' : 'L';
    const thigh = j['thigh' + side] = G.bone(hips, s * 0.9, -0.25, 0);
    add(thigh, cyl(0.45, 0.45, 0.95, 10), frame, 0, 0, 0, 0, 0, PI / 2);                 // 股の 玉
    add(thigh, cyl(0.55, 0.5, THIGH, 10), frame, 0, -THIGH / 2, 0);
    add(thigh, poly([{ y: -THIGH + 0.55, a: 0.78, b: 0.82 }, { y: -2.2, a: 0.98, b: 0.96 }, { y: -0.5, a: 0.94, b: 0.92 }, { y: -0.12, a: 0.7, b: 0.7 }]), white, 0, 0, -0.06);
    add(thigh, prism(0.24, 1.35, 0.22, 1.05, 2.9, 0.25), navy, s * 0.98, -3.5, 0, 0, 0, s * -0.05);    // 外の板
    add(thigh, prism(0.9, 0.2, 0.75, 0.18, 1.5, 0.25), navy, 0, -3.7, -0.92, 0.05);
    add(thigh, box(0.05, 2.0, 0.06), glow, s * 1.12, -2.5, -0.3);
    add(thigh, box(0.7, 0.1, 0.07), gold, 0, -0.85, -0.98);
    // すね
    const shin = j['shin' + side] = G.bone(thigh, 0, -THIGH, 0);
    add(shin, cyl(0.52, 0.52, 1.15, 10), frame, 0, 0, 0, 0, 0, PI / 2);                    // ひざの 軸
    add(shin, poly([{ y: -SHIN + 0.3, a: 0.8, b: 0.9 }, { y: -SHIN + 0.95, a: 0.92, b: 1.04 }, { y: -1.6, a: 1.04, b: 1.14 }, { y: -0.4, a: 0.88, b: 0.98 }, { y: 0.05, a: 0.62, b: 0.68 }]), white, 0, 0, 0.06);
    add(shin, poly([{ y: -SHIN + 0.7, a: 0.98, b: 1.08, k: 0.3 }, { y: -SHIN, a: 0.86, b: 0.96, k: 0.3 }]), navy, 0, 0, 0.06);   // 足首の すそ
    add(shin, box(0.5, 0.14, 0.1), red, s * 0.45, -SHIN + 0.55, -1.0, 0, s * 0.5, 0);
    add(shin, prism(0.95, 0.3, 0.66, 0.24, 3.0, 0.3), navy, 0, -3.75, -1.08, -0.04);      // すねの前の板
    add(shin, box(0.08, 2.2, 0.06), glow, 0, -2.2, -1.25, -0.04);
    add(shin, prism(0.2, 1.2, 0.16, 1.0, 2.4, 0.3), navy, s * 1.02, -3.3, 0.1);
    // ひざ当て(前へ とがる)
    add(shin, poly([{ y: -0.85, a: 0.5, b: 0.24, k: 0.3 }, { y: 0.0, a: 0.72, b: 0.38 }, { y: 0.8, a: 0.42, b: 0.2 }]), white, 0, 0.12, -0.86, -0.25);
    add(shin, box(0.5, 0.1, 0.07), gold, 0, 0.1, -1.22, -0.25);
    // ふくらはぎ(推進器の 箱)
    add(shin, prism(1.2, 0.9, 1.4, 1.05, 2.5, 0.25), white, 0, -3.6, 0.78);
    add(shin, cyl(0.26, 0.38, 0.55, 8, true), frame, s * 0.3, -3.85, 0.95, 0.4, 0, 0);
    add(shin, cyl(0.26, 0.38, 0.55, 8, true), frame, -s * 0.3, -3.85, 0.95, 0.4, 0, 0);
    add(shin, box(0.06, 1.6, 0.05), glow, s * 0.72, -2.4, 0.6);
    const lf = j['legFlame' + side] = G.bone(shin, 0, -4.1, 1.05);
    for (const sx of [0.3, -0.3]) add(lf, cyl(0.28, 0.02, 2.4, 8, true), flame, sx, -1.1, 0.45, 0.4, 0, 0);
    // 足
    const foot = j['foot' + side] = G.bone(shin, 0, -SHIN, 0);
    add(foot, cyl(0.38, 0.38, 0.85, 8), frame, 0, -0.05, 0, 0, 0, PI / 2);
    add(foot, poly([{ y: -ANKLE, a: 0.84, b: 1.55, k: 0.25 }, { y: -ANKLE + 0.32, a: 0.82, b: 1.45 }, { y: -0.05, a: 0.58, b: 0.9 }]), white, 0, 0, -0.5);
    add(foot, poly([{ y: -ANKLE, a: 0.74, b: 0.48, k: 0.35 }, { y: -ANKLE + 0.45, a: 0.68, b: 0.4 }, { y: -ANKLE + 0.6, a: 0.5, b: 0.22 }]), navy, 0, 0, -1.9);   // つま先
    add(foot, box(0.5, 0.06, 0.08), glow, 0, -0.2, -2.25);
    add(foot, box(0.3, 0.2, 0.3), red, 0, -0.42, 1.0);
    add(foot, prism(0.55, 0.55, 0.22, 0.32, 0.55, 0.3), frame, 0, -ANKLE, 0.95, 0.6);         // かかとの けづめ
    add(foot, prism(0.18, 1.1, 0.14, 0.8, 0.85, 0.3), navy, s * 0.66, -0.66, -0.05);      // くるぶしの 板
  });

  // ========== はら・むね ==========
  const waist = j.waist = G.bone(hips, 0, 0.5, 0);
  add(waist, cyl(0.88, 1.0, 1.3, 10), frame, 0, 0.5, 0.05);
  for (let i = 0; i < 3; i++) add(waist, cprism(1.5 - i * 0.04, 0.5, 1.55 - i * 0.04, 0.5, 0.3, 0.25), navy, 0, 0.18 + i * 0.36, -0.66, 0.08);
  const chest = j.chest = G.bone(waist, 0, 1.0, 0);
  add(chest, poly([{ y: 0, a: 1.35, b: 1.0 }, { y: 1.2, a: 2.3, b: 1.32 }, { y: 2.3, a: 2.45, b: 1.28 }, { y: 2.85, a: 1.85, b: 1.02 }]), white, 0, 0, 0.05);
  pair((s) => {
    // むねの 前の 板(紺)
    add(chest, poly([{ y: 0, a: 0.82, b: 0.16, k: 0.15 }, { y: 1.05, a: 1.02, b: 0.24 }, { y: 1.4, a: 0.72, b: 0.14 }]), navy, s * 1.12, 1.0, -1.28, -0.12, s * 0.14, 0);
    // 空気の取り入れ口(金の すのこ)
    add(chest, box(0.62, 0.5, 0.3), frame, s * 1.95, 2.0, -1.08);
    for (let k = 0; k < 3; k++) add(chest, box(0.6, 0.06, 0.06), gold, s * 1.95, 1.83 + k * 0.16, -1.25);
    // 赤い 印
    add(chest, prism(0.6, 0.12, 0.42, 0.1, 0.45, 0.2), red, s * 1.05, 0.3, -1.08, -0.1, s * 0.3, 0);
    // 光る ライン(炉から 外へ)
    add(chest, box(1.25, 0.05, 0.05), glow, s * 1.1, 1.32, -1.42, 0, s * 0.12, s * -0.38);
    add(chest, box(0.9, 0.05, 0.05), glow, s * 0.95, 2.26, -1.32, 0, s * 0.12, s * 0.2);
    // えり
    add(chest, prism(1.0, 0.55, 0.75, 0.42, 0.8, 0.25), white, s * 0.85, 2.55, 0.2, 0.15, 0, s * -0.35);
    // わきの 紺の板
    add(chest, prism(0.25, 1.9, 0.2, 1.6, 1.6, 0.25), navy, s * 2.32, 0.7, 0.05, 0, 0, s * 0.1);
  });
  // 胸の 炉(六角)
  const core = j.core = G.bone(chest, 0, 1.72, -1.45);
  add(core, cyl(0.66, 0.7, 0.2, 6), frame, 0, 0, 0.05, PI / 2, 0, 0);
  add(core, cyl(0.48, 0.48, 0.18, 6), glow, 0, 0, -0.06, PI / 2, 0, 0);
  add(chest, box(1.0, 0.1, 0.1), gold, 0, 2.5, -1.18);
  // くび
  const neck = j.neck = G.bone(chest, 0, 2.85, -0.05);
  add(neck, cyl(0.38, 0.45, 0.6, 8), frame, 0, 0.15, 0);

  // ========== あたま ==========
  const head = j.head = G.bone(neck, 0, 0.38, 0);
  add(head, poly([{ y: 0, a: 0.46, b: 0.52 }, { y: 0.5, a: 0.55, b: 0.6 }, { y: 0.98, a: 0.45, b: 0.54 }, { y: 1.18, a: 0.26, b: 0.38 }]), white, 0, 0, 0.04);
  add(head, poly([{ y: 0, a: 0.3, b: 0.1, k: 0.25 }, { y: 0.45, a: 0.35, b: 0.12 }, { y: 0.66, a: 0.4, b: 0.1 }]), navy, 0, 0.04, -0.52, 0.12);   // 顔の 板
  add(head, box(0.16, 0.08, 0.1), red, 0, 0.07, -0.62);                                       // あご
  // ∨ の バイザー
  add(head, box(0.42, 0.06, 0.08), glow, 0.19, 0.64, -0.62, 0, 0.18, -0.2);
  add(head, box(0.42, 0.06, 0.08), glow, -0.19, 0.64, -0.62, 0, -0.18, 0.2);
  add(head, box(0.86, 0.05, 0.05), frame, 0, 0.74, -0.62);
  // 額の 金の刃(1 枚。前へ 少し 倒す)
  add(head, blade(0.07, 0.36, 0.62, 0.1), gold, 0, 0.82, -0.44, -0.55);
  pair((s) => {
    // こめかみから うしろへ 流れる アンテナ
    add(head, blade(0.07, 0.24, 1.55, 0.05), white, s * 0.42, 0.8, -0.18, 1.0, 0, s * -0.42);
    add(head, blade(0.05, 0.12, 0.5, 0.05), gold, s * 1.0, 1.65, 0.62, 1.0, 0, s * -0.42);
    // ほお当て
    add(head, prism(0.12, 0.55, 0.1, 0.38, 0.6, 0.25), white, s * 0.5, 0.02, -0.25, 0.15, 0, s * 0.1);
    // 横の センサー
    add(head, cyl(0.22, 0.22, 0.14, 8), frame, s * 0.56, 0.52, 0.05, 0, 0, PI / 2);
    add(head, cyl(0.1, 0.1, 0.06, 8), glow, s * 0.64, 0.52, 0.05, 0, 0, PI / 2);
  });
  add(head, blade(0.06, 0.45, 0.45, 0.2), navy, 0, 1.05, 0.25, 0.9);                       // うしろの ひれ

  // ========== うで ==========
  pair((s) => {
    const side = s > 0 ? 'R' : 'L';
    // 肩の 装甲(うでの 動きに 半分ついていく 別の骨)
    const pad = j['pad' + side] = G.bone(chest, s * 2.65, 2.4, 0);
    add(pad, poly([{ y: -1.1, a: 1.15, b: 1.3, k: 0.25 }, { y: 0.4, a: 1.3, b: 1.45 }, { y: 1.05, a: 0.95, b: 1.15 }]), white, s * 0.5, 0, 0, 0, 0, s * -0.12);
    add(pad, prism(0.2, 1.9, 0.16, 1.5, 1.4, 0.25), navy, s * 1.72, -1.0, 0, 0, 0, s * 0.02);
    add(pad, box(0.12, 0.12, 2.3), red, s * 1.62, -1.02, 0);
    add(pad, box(0.05, 1.1, 0.06), glow, s * 1.86, -0.3, -0.45);
    add(pad, box(0.08, 0.1, 2.4), gold, s * 1.55, 0.42, 0);
    // ミサイルの 箱(上)
    add(pad, cprism(1.3, 1.6, 1.15, 1.45, 0.55, 0.2), navy, s * 0.42, 1.28, 0.05);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) add(pad, cyl(0.13, 0.13, 0.08, 6), red, s * 0.42 + (a - 0.5) * 0.5, 1.58, -0.46 + b * 0.46);
    j['pod' + side] = G.bone(pad, s * 0.42, 1.7, 0);
    // 上うで
    const arm = j['arm' + side] = G.bone(chest, s * 2.95, 2.25, 0);
    add(arm, cyl(0.6, 0.6, 0.95, 10), frame, 0, 0, 0, 0, 0, PI / 2);
    add(arm, cyl(0.46, 0.46, ARM1, 8), frame, 0, -ARM1 / 2, 0);
    add(arm, poly([{ y: -2.6, a: 0.64, b: 0.66 }, { y: -0.6, a: 0.7, b: 0.7 }]), white, 0, 0, 0);
    add(arm, box(0.05, 1.4, 0.05), glow, s * 0.72, -1.6, -0.25);
    // 前うで
    const fore = j['fore' + side] = G.bone(arm, 0, -ARM1, 0);
    add(fore, cyl(0.52, 0.52, 1.05, 10), frame, 0, 0, 0, 0, 0, PI / 2);
    add(fore, poly([{ y: -2.75, a: 0.7, b: 0.74 }, { y: -2.0, a: 0.88, b: 0.9 }, { y: -0.25, a: 0.66, b: 0.68 }]), white, 0, 0, 0);
    add(fore, poly([{ y: 0, a: 0.1, b: 0.62, k: 0.3 }, { y: 1.7, a: 0.1, b: 0.72 }, { y: 2.5, a: 0.06, b: 0.25 }]), navy, s * 0.88, -2.75, 0.05, 0, 0, s * 0.06);   // 外の ひれ
    add(fore, box(0.04, 1.7, 0.05), glow, s * 0.99, -1.7, -0.3);
    add(fore, cyl(0.58, 0.58, 0.2, 8), gold, 0, -2.78, 0);
    // 手(にぎりこぶし)
    const hand = j['hand' + side] = G.bone(fore, 0, -ARM2, 0);
    add(hand, box(0.66, 0.66, 0.72), frame, 0, -0.32, 0);
    add(hand, box(0.7, 0.42, 0.68), navy, 0, -0.74, -0.04);
    add(hand, box(0.72, 0.22, 0.34), white, 0, -0.76, -0.34);
    add(hand, box(0.2, 0.46, 0.25), navy, -s * 0.4, -0.45, -0.22);
  });

  // ========== 右手: ビームライフル(手の -y が 銃口の向き。手の -z が 上) ==========
  const rifle = j.rifle = G.bone(j.handR, 0, -0.55, 0);
  add(rifle, box(0.5, 2.2, 0.8), navy, 0, -0.45, -0.12);                 // 本体
  add(rifle, box(0.52, 1.9, 0.56), white, 0, -2.25, -0.12);              // 銃身の おおい
  add(rifle, box(0.08, 1.5, 0.08), red, 0.27, -2.2, -0.2);
  add(rifle, cyl(0.19, 0.19, 3.0, 8), frame, 0, -4.4, -0.14);            // 銃身
  add(rifle, cyl(0.28, 0.3, 0.45, 8), frame, 0, -6.0, -0.14);            // 銃口
  add(rifle, cyl(0.22, 0.22, 0.1, 8), glow, 0, -6.25, -0.14);
  add(rifle, box(0.42, 0.85, 0.5), navy, 0, -1.0, 0.6);                  // 弾の箱(下)
  add(rifle, cyl(0.16, 0.16, 1.2, 8), frame, 0, -1.0, -0.72);            // ねらう 筒(上)
  add(rifle, cyl(0.11, 0.11, 0.04, 8), glow, 0, -1.62, -0.72);
  add(rifle, box(0.05, 1.5, 0.05), glow, 0.28, -2.2, -0.05);
  add(rifle, box(0.42, 1.1, 0.36), frame, 0, 0.8, 0.05);                 // うしろ
  j.muzzle = G.bone(rifle, 0, -6.4, -0.14);

  // ========== 左手: ビームサーベル ==========
  add(j.handL, cyl(0.16, 0.16, 1.5, 8), frame, 0, -0.6, 0);
  add(j.handL, cyl(0.22, 0.22, 0.18, 8), gold, 0, -1.3, 0);
  const sab = j.saber = G.bone(j.handL, 0, -1.4, 0);
  add(sab, cyl(0.3, 0.2, 8.0, 8), bladeMat, 0, -4.0, 0);
  add(sab, cyl(0.46, 0.26, 8.4, 10, true), flame, 0, -4.2, 0);
  add(sab, cyl(0.85, 0.45, 8.4, 10, true), flame, 0, -4.2, 0, 0, 0, 0, 1, 1, 0.8);
  j.saberTip = G.bone(sab, 0, -8.3, 0);

  // ========== せなか: 推進器 と 翼 ==========
  const pack = j.pack = G.bone(chest, 0, 1.55, 1.15);
  add(pack, cprism(2.5, 1.2, 2.2, 1.05, 2.6, 0.25), white, 0, 0, 0.1);
  add(pack, cprism(1.2, 0.3, 1.05, 0.3, 2.3, 0.25), navy, 0, 0, 0.78);
  add(pack, box(0.08, 1.8, 0.05), glow, 0, 0, 0.95);
  pair((s) => {
    add(pack, cyl(0.45, 0.66, 1.05, 10, true), frame, s * 0.66, -1.6, 0.6, 0.45, 0, 0);       // 大きい 推進器(下)
    add(pack, cyl(0.38, 0.38, 0.06, 10), glow, s * 0.66, -1.25, 0.4, 0.45, 0, 0);
    add(pack, cyl(0.3, 0.45, 0.85, 8, true), frame, s * 1.0, 1.1, 0.9, PI / 2 + 0.35, 0, 0);   // 上の 推進器(うしろ向き)
    const wing = j['wing' + (s > 0 ? 'R' : 'L')] = G.bone(pack, s * 0.95, 1.05, 0.55);
    add(wing, poly([{ y: 0, a: 0.17, b: 0.55, k: 0.3 }, { y: 3.8, a: 0.14, b: 0.68 }, { y: 5.6, a: 0.06, b: 0.22 }]), navy, 0, 0, 0);
    add(wing, poly([{ y: 0.2, a: 0.2, b: 0.17, k: 0.3 }, { y: 4.0, a: 0.16, b: 0.13 }, { y: 5.65, a: 0.05, b: 0.04 }]), white, 0, 0, -0.6);
    add(wing, box(0.05, 4.4, 0.05), glow, 0, 2.5, 0.6);
    add(wing, box(0.08, 0.08, 1.0), gold, 0, 0.5, 0);
  });
  const pf = j.packFlame = G.bone(pack, 0, 0, 0);
  pair((s) => {
    add(pf, cyl(0.58, 0.03, 4.4, 10, true), flame, s * 0.66, -1.6 - 2.1 * cos(0.45), 0.6 + 2.1 * sin(0.45), 0.45, 0, 0);
    add(pf, cyl(0.38, 0.03, 2.7, 8, true), flame, s * 1.0, 1.1 - 1.35 * sin(0.35) * 0.3, 0.9 + 1.45, PI / 2 + 0.35, 0, 0);
  });

  G.finish();
  m.tilt.scale.setScalar(MS);
  // 頂点の数(確認用)
  let verts = 0; for (const me of m.meshes) verts += me.geometry.attributes.position.count;
  m.verts = verts;
  return m;
}
