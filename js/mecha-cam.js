// 召喚ロボの係: カメラ。
//  (1) 場面カット: 登場(3.9 秒)・必殺の胸のビーム(3 秒)・帰る(2 秒)。遠くの 低い所から 全身(高さ 170m)を 画面に入れる。
//      建物に じゃまされない 場所を さがす(kaiju-cam.js と 同じ 考え方)。その間 主人公は 止まる(Engine.cineLock)・HUD は 引っこむ(body.cine)
//  (2) 戦いの間(見下ろし): 大怪獣戦と 同じ「見上げる カメラ」(Engine.giant)。主人公を 画面の下に 置いて、北に立つ ロボの 脚を 見上げる
//  (3) 戦いの間(肩越し・一人称): ロボの方を 向いているとき カメラだけ 上を向いて 画角を広げる(胸と顔が 見える)
// Engine.camHook に つなぐ(大怪獣のカメラの あとに 呼ぶ)。大怪獣が いるときの 見下ろしは 大怪獣のカメラに まかせる
import * as THREE from '../vendor/three/build/three.module.min.js';
import { Engine } from './engine.js';
import { World } from './world.js';
import { Events } from './events.js';
import { KaijuCam } from './kaiju-cam.js';

const { sin, cos, tan, atan2, hypot, min, max, abs, PI } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));
const angDiff = (a, b) => { let d = (b - a) % (PI * 2); if (d > PI) d -= PI * 2; else if (d < -PI) d += PI * 2; return d; };

const _pts = []; for (let i = 0; i < 16; i++) _pts.push(new THREE.Vector3());
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _p0 = new THREE.Vector3(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _m = new THREE.Matrix4();

// (x0,y0,z0) → (x1,y1,z1) の間に 建物が あるか(kaiju-cam.js と 同じ しらべ方)
function blocked(x0, y0, z0, x1, y1, z1, pad = 0) {
  const W = World;
  if (!W.grid || !W.boxes || !W._cell) return false;
  const L = hypot(x1 - x0, y1 - y0, z1 - z0), n = Math.ceil(L / 4);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
    if (y > 70) continue;
    const c = W._cell(x, z), cell = W.grid[c.z * W.gw + c.x];
    if (!cell) continue;
    for (let k = 0; k < cell.length; k++) {
      const b = W.boxes[cell[k]];
      if (b.dead) continue;
      const thin = b.maxX - b.minX <= 1.5 && b.maxZ - b.minZ <= 1.5;
      if (thin) continue;
      if (pad && b.h < 4) continue;
      if (y < b.h + pad * 0.5 && x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return true;
    }
  }
  return false;
}

export const MechaCam = {
  M: null, cut: null, debug: null,
  _k: 0, _elev: 0.5, _elevT: 0, _ok: 0, _boost: false,

  init(M) {
    this.M = M;
    const prev = Engine.camHook;
    Engine.camHook = (dt) => { if (prev) prev(dt); this.frame(dt); };
    Events.on('reset', () => this.stop());
  },

  // 場面カットの時間(ゲームの時間。Mecha.update から 毎ステップ)
  tick(dt) { if (this.cut) this.cut.t += dt; },
  _restoreFar() { const cam = Engine.camera; if (cam && this._far0 && cam.far !== this._far0) { cam.far = this._far0; cam.updateProjectionMatrix(); } },
  stop() {
    if (this.cut) { this._end(); this._restoreFar(); }
    this.cut = null;
    const G = Engine.giant;
    if (this._k > 0 && !KaijuCam.e) { G.k = 0; G.upPitch = 0; G.upFov = 0; }
    this._k = 0;
    if (this._boost) { this._boost = false; if (!KaijuCam.e && Engine.setFarBoost) Engine.setFarBoost(1); }
  },

  // ---------- 場面カット ----------
  // 登場: 着地点(lx, lz)に 立った 全身が 入るように(降りてくる間は 上から 画面に 入ってくる)
  startIntro(lx, lz, face) {
    const n = this._robotPts(lx, lz, face, 0);
    const P = Engine.ctx && Engine.ctx.Player;
    const base = P ? atan2(P.pos.x - lx, -(P.pos.z - lz)) : 0;
    const tall = innerWidth < innerHeight;
    const shot = this._pick(n, base, tall ? [0.25, -0.25, 0.5, -0.5, 0, 0.8, -0.8] : [0.55, -0.55, 0.35, -0.35, 0.8, -0.8, 0.15, -0.15], { top: 0.62, bottom: -0.86 });
    this._start('intro', 3.9, shot, { inT: 0.35, outT: 0.7, dolly: 0.06 });
  },
  // 必殺: ロボと 光線の先が 両方 入るように 横から
  startFinale(M) {
    if (KaijuCam.cutting) return;
    const F = M.fin;
    let n = this._robotPts(M.x, M.z, M.face, 0);
    _pts[n++].set(F.tx, F.ty || 0, F.tz);
    const dir = atan2(F.tx - M.x, -(F.tz - M.z));
    const shot = this._pick(n, dir, [PI / 2, -PI / 2, PI / 2 + 0.35, -PI / 2 - 0.35, PI / 2 - 0.35, -PI / 2 + 0.35, PI * 0.85, -PI * 0.85], { top: 0.75, bottom: -0.8 });
    this._start('finale', 3.0, shot, { inT: 0.4, outT: 0.7, dolly: 0.08 });
  },
  // 帰る: 足もとの近くから 見上げて、飛んでいく体を 追う
  startDepart(M) {
    if (KaijuCam.cutting) return;
    const P = Engine.ctx && Engine.ctx.Player;
    const base = P ? atan2(P.pos.x - M.x, -(P.pos.z - M.z)) : 0;
    const n = this._robotPts(M.x, M.z, M.face, 0);
    const shot = this._pick(n, base, [0.4, -0.4, 0.7, -0.7, 0, 1.0, -1.0], { top: 0.3, bottom: -0.9 });
    if (shot) shot.track = true;
    this._start('depart', 2.2, shot, { inT: 0.4, outT: 0.6, dolly: 0 });
  },

  _start(kind, sec, shot, o) {
    if (!shot) return false;
    if (!this.cut) this._far0 = Engine.camera.far;
    this.cut = Object.assign(shot, { kind, t: 0, sec, inT: o.inT, outT: o.outT, dolly: o.dolly });
    Engine.cineLock = true;
    document.body.classList.add('cine');
    if (Engine.setFarBoost) Engine.setFarBoost(2.4);
    return true;
  },
  _end() {
    if (!KaijuCam.cutting) { Engine.cineLock = false; document.body.classList.remove('cine'); }
  },

  // 立った ロボの 目印の点(足・ひざ・こし・むね・肩・あたま・アンテナ)
  _robotPts(x, z, face, y0) {
    const fx = sin(face), fz = -cos(face), rx = -fz, rz = fx;
    let n = 0;
    const p = (s, f, y) => _pts[n++].set(x + rx * s + fx * f, y0 + y, z + rz * s + fz * f);
    p(0, 0, 172); p(0, -4, 150); p(0, 0, 120); p(0, 0, 95);
    p(14, -10, 0); p(-14, -10, 0); p(-34, 0, 140); p(34, 0, 140); p(0, 0, 50); p(30, 30, 100); p(-30, 30, 100);
    return n;
  },

  // カメラの 置き場所を えらぶ(目印が ぜんぶ 画面に入り、建物に かくれない所。低い所から)
  _pick(n, base, offs, o) {
    const tall = innerWidth < innerHeight, aspect = innerWidth / innerHeight;
    const fov = tall ? 66 : 50, tv = tan(fov * PI / 360), th = tv * aspect;
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += _pts[i].x; cz += _pts[i].z; } cx /= n; cz /= n;
    const mx = 0.86, y0 = o.bottom, y1 = o.top;
    let best = null;
    for (const cy of [6, 16, 30, 50, 75]) {
      for (const off of offs) {
        const a = base + off;
        let D = 240;
        _t.set(cx, 80, cz);
        let fit = 1;
        for (let it = 0; it < 9; it++) {
          _c.set(cx + sin(a) * D, cy, cz - cos(a) * D);
          _f.copy(_t).sub(_c).normalize(); _r.crossVectors(_f, _up).normalize(); _u.crossVectors(_r, _f);
          let ax0 = 9, ax1 = -9, ay0 = 9, ay1 = -9, zc = 0;
          for (let i = 0; i < n; i++) {
            _v.copy(_pts[i]).sub(_c);
            const z = max(1, _v.dot(_f)), nx = _v.dot(_r) / (z * th), ny = _v.dot(_u) / (z * tv);
            if (nx < ax0) ax0 = nx; if (nx > ax1) ax1 = nx; if (ny < ay0) ay0 = ny; if (ny > ay1) ay1 = ny; zc += z;
          }
          zc /= n;
          fit = max((ax1 - ax0) / (2 * mx), (ay1 - ay0) / (y1 - y0));
          const ox = (ax0 + ax1) / 2, oy = (ay0 + ay1) / 2 - (y0 + y1) / 2;
          _t.addScaledVector(_r, ox * th * zc).addScaledVector(_u, oy * tv * zc);
          D = clamp(D * (0.25 + 0.75 * fit), 120, 330);
        }
        _c.set(cx + sin(a) * D, cy, cz - cos(a) * D);
        const half = (World.half || 600) - 8;
        if (abs(_c.x) > half || abs(_c.z) > half) continue;
        if (blocked(_c.x, cy, _c.z, _c.x, cy + 0.1, _c.z)) continue;
        if (cy < 12 && World.blockedAt && World.blockedAt(_c.x, _c.z, 5)) continue;
        let seen = 0, key = 0;
        for (let i = 0; i < n; i++) { const q = _pts[i]; if (!blocked(_c.x, _c.y, _c.z, q.x, max(q.y, 4), q.z)) { seen++; if (i < 4 || i === 4 || i === 5) key++; } }
        const score = key * 30 + seen * 6 - cy * 0.4 - (fit > 1.08 ? 40 : 0) - abs(off) * 2;
        if (!best || score > best.score) best = { score, x: _c.x, y: _c.y, z: _c.z, lx: _t.x, ly: _t.y, lz: _t.z, fov, key, seen, n, D };
        if (key >= 6 && seen >= n - 1 && fit <= 1.08) return best;
      }
      if (best && best.key >= 6 && best.seen >= n - 2) return best;
    }
    return best;
  },

  // ---------- 毎フレーム(Engine.camHook) ----------
  frame(dt) {
    const E = Engine, cam = E.camera, G = E.giant, M = this.M;
    const P = E.ctx && E.ctx.Player;
    const tall = innerWidth < innerHeight;
    // ---- 戦いの間 ----
    const fighting = M && M.on && M.T > 3.6 && M.y < 60 && P;
    if (fighting && !this._boost) this._boost = true;
    if (this._boost) {
      if (E.setFarBoost && !(this.cut)) E.setFarBoost(max(E.farBoost || 1, E.viewMode === 'top' ? 1 : 1.4));
      if (!M.on) { this._boost = false; if (!KaijuCam.e && E.setFarBoost) E.setFarBoost(1); }
    }
    let k = 0, up = 0, upFov = 0;
    if (fighting && !KaijuCam.e) {
      if (E.viewMode === 'top') {
        // 南がわの 建物で 主人公が かくれないか(0.25 秒ごと)
        if ((this._elevT -= dt) <= 0) {
          this._elevT = 0.25;
          const d = tall ? 31 : 34, px = P.pos.x, pz = P.pos.z;
          let el = 0;
          for (const a of [0.42, 0.55, 0.7, 0.85]) if (!blocked(px, 2.2, pz + 1.5, px, 2.2 + sin(a) * d, pz + cos(a) * d, 2)) { el = a; break; }
          this._ok = el > 0 ? min(4, this._ok + 1) : 0;
          if (el > 0) this._elev = el;
        }
        if (!World.inside && this._ok >= 2) k = 1;
        G.dist = tall ? 31 : 34; G.fov = 76; G.fovTall = 84;
        G.elev = damp(G.elev, this._elev, this._elev > G.elev ? 4 : 1.5, dt);
        G.frac = tall ? 0.2 : 0.14;
      }
    }
    if (fighting && E.viewMode !== 'top') {
      // ロボの方を 向いているとき だけ 見上げる
      const head = M.m.j.head;
      head.getWorldPosition(_v);
      const cx = cam.position.x, cz = cam.position.z, bd = hypot(M.x - cx, M.z - cz);
      const dh = max(8, hypot(_v.x - cx, _v.z - cz));
      const diff = abs(angDiff(E.lookYaw, atan2(M.x - cx, -(M.z - cz))));
      const w = smooth(1 - clamp((diff - 0.6) / 0.6, 0, 1)) * smooth(clamp((bd - 20) / 30, 0, 1));
      const fps = E.viewMode === 'fps';
      const add = tall ? 4 : fps ? 10 : 13;
      const base = (fps ? 74 : 66) * (tall ? 1.25 : 1), half = (base + add) * PI / 360;
      const elev = atan2(_v.y + 14 - cam.position.y, dh);
      const want = min(elev + 0.04 - half, half - (fps ? 0.2 : 0.3), 0.7);
      up = w * max(0, want - E.lookPitch);
      upFov = w * add;
    }
    this._k = damp(this._k, k, 2.2, dt); if (this._k < 0.002 && !k) this._k = 0;
    if (!KaijuCam.e && (this._k > 0 || k)) G.k = this._k;
    if (up > 0 || this._up > 0) {
      this._up = damp(this._up || 0, up, 2.5, dt); this._upF = damp(this._upF || 0, upFov, 2.5, dt);
      if (this._up < 0.001 && !up) this._up = 0;
      G.upPitch = max(G.upPitch, this._up); G.upFov = max(G.upFov, this._upF);
    }

    // ---- 場面カット ----
    const c = this.cut;
    if (c) {
      // (時間は ゲームの時間で進める: tick。スロー演出の間も 場面が 切れないように)
      if (c.t >= c.sec || !M.on) { this.cut = null; this._end(); this._restoreFar(); if (E.setFarBoost) E.setFarBoost(KaijuCam.e ? 1.3 : M.on ? 1.4 : 1); }
      else {
        const w = smooth(clamp(min(c.t / c.inT, (c.sec - c.t) / c.outT), 0, 1));
        if (E.cineLock && c.t > c.sec - c.outT * 0.6) this._end();
        let lx = c.lx, ly = c.ly, lz = c.lz;
        if (c.track && M.y > 0) { ly = c.ly + M.y * 0.9; }
        const dl = c.dolly * smooth(clamp(c.t / c.sec, 0, 1));
        _p0.copy(cam.position); _q0.copy(cam.quaternion);
        _c.set(c.x + (lx - c.x) * dl, c.y, c.z + (lz - c.z) * dl);
        // 着地・必殺の ゆれ(場面カットでも)
        const sh = E._shake || 0;
        if (sh > 0) { const s = sh * sh * 1.6; _c.x += (Math.random() - 0.5) * s; _c.y += (Math.random() - 0.5) * s; _c.z += (Math.random() - 0.5) * s; }
        _m.lookAt(_c, _t.set(lx, ly, lz), _up); _q1.setFromRotationMatrix(_m);
        cam.position.lerpVectors(_p0, _c, w);
        cam.quaternion.slerpQuaternions(_q0, _q1, w);
        cam.fov = cam.fov + (c.fov - cam.fov) * w; cam.near = 0.5; cam.far = max(cam.far, 900); cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        if (w > 0.5) E.cineCam = true;
        // まわりのゾンビは すくむ(主人公は 動けないので)
        const Z = E.ctx && E.ctx.Zombies;
        if (Z && (this._stunT = (this._stunT || 0) - dt) <= 0) {
          this._stunT = 0.2;
          for (const z of Z.list) if (!z.boss && z.alive && z.stun < 0.45) z.stun = 0.45;
        }
      }
    }
    const dbg = this.debug;
    if (dbg) {
      cam.position.set(dbg.x, dbg.y, dbg.z); cam.lookAt(dbg.lx, dbg.ly, dbg.lz);
      if (dbg.fov) { cam.fov = dbg.fov; } cam.far = max(cam.far, 900); cam.updateProjectionMatrix();
      cam.updateMatrixWorld(); E.cineCam = true;
    }
  },
};
