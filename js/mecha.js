// 召喚ロボの係(第6弾): 「召喚」コマンド → 高さ 約 170m の 巨大ロボ「機神 ソラガネ」が 空から降りてきて 30 秒 暴れる。
//
// 流れ(T = 召喚してからの秒):
//   0     画面が光る「⚡ 召喚 ⚡」・空に 雲の渦 → 場面カット(全身が見える 遠くの 低い所から)
//   0.7〜1.9  空から 降ってくる → 着地(地面が割れる・衝撃波・まわりのゾンビ ぜんぶ ふっとぶ・まわりの建物が 崩れる)
//   2.6〜4   決めのポーズ と 名前のカード
//   4〜25.5  自動で戦う(主人公は そのまま 操作できる)。大怪獣 > ボス > ゾンビの多い所 > 大きな建物 の順に ねらう
//            技: ビームライフル(地面をなめる 太い光線)/ ビームサーベル(なぎはらい。ビルも切れる)/ 肩のミサイルの雨 / ふみつぶし / パンチ(ボスに)
//            歩くだけで 足の下は つぶれる(ゾンビも 建物も)
//   第7弾: もっと 歩きまわって 町を こわす。けり(kick)/ 両手の たたきつけ(smash)/ 町の中を 突進(march)/
//            暴走(rage: 目が赤くなり 主人公を じっと見て → ぐるぐる回って ビームを まき散らす。味方か 敵か わからない)
//            ボスが 出たら すぐ そちらへ 向かい、ボスの まわりで 戦う(LEASH_BOSS まで はなれてよい)
//            画面に 被害の数(こわした建物・被害額)と ひとこと(mechaSay)
//   25.5〜29.5 必殺: 胸の 大出力ビーム(場面カット)。当たった ボスは 大怪獣でも 倒れる
//   29.5〜32  空へ 飛び去る
// ゲージ: 倒した数・コンボで たまる(ふつうに遊んで 2〜3 分に 1 回)。大怪獣の予告で 満タン。始めは 1 回分 たまっている
// 使い方: Mecha.init(scene)(World・Zombies の あと)/ Mecha.update(dt, Player)(毎ステップ。場面カット中も)/ Mecha.frame(real)(毎フレーム)
//   確認用: __game.Mecha.charge(1) / summon() / force = 'rifle'|'saber'|'missile'|'stomp'|'punch'(次の技)/ T(今の秒)
// イベント: mechaAct {act, x, z} / mechaSummon / mechaEnd / mechaCrush {x,z,r,n}(world.js の World.crush)
import * as THREE from '../vendor/three/build/three.module.min.js';
import { Engine } from './engine.js';
import { World } from './world.js';
import { Zombies } from './zombies.js';
import { FX } from './fx.js';
import { Events } from './events.js';
import { Input } from './input.js';
import { Score } from './score.js';
import { buildMecha, MS, HIP_Y, THIGH, SHIN, ANKLE } from './mecha-model.js';
import { MechaFX } from './mecha-fx.js';
import { Crush } from './mecha-crush.js';
import { MechaCam } from './mecha-cam.js';
import { MechaUI } from './mecha-ui.js';
import { MechaAudio } from './audio-mecha.js';

const { sin, cos, atan2, hypot, min, max, abs, PI, sqrt } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => t * t * (3 - 2 * t);
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const rnd = Math.random;
const angDiff = (a, b) => { let d = (b - a) % (PI * 2); if (d > PI) d -= PI * 2; else if (d < -PI) d += PI * 2; return d; };

export { NAME_JP as NAME, TITLE_JP as TITLE } from './mecha-name.js';
export const DUR = 30;
const T_LAND = 1.9, T_FIGHT = 4.4, T_FINALE = 25.5, T_DEPART = 29.5, T_END = 32;
// ゲージの たまり方: ふつうに遊ぶと 1 分で 700〜900 体 倒すので、倒した数だけなら 約 3 分。連続の節目・ボスで 2〜2.5 分に 1 回
const KILL_GAIN = 1 / 2400, BOSS_GAIN = 0.1, COMBO_GAIN = 0.015;
const KAIJU_K = 0.35;                  // 大怪獣への ダメージの割合(ふつうのボスに 比べて)
const LEASH = 150;                     // 主人公から はなれる いちばん遠く(m)
const LEASH_BOSS = 210;                // ボスを 追うときは ここまで
const STRIDE = 34;                     // 1 歩(m)

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _hits = [], _tmp = [];
const _cyan = new THREE.Color(0x60eeff), _red = new THREE.Color(0xff2414);
// ひとこと(こわした建物の数で)
const SAY = [[15, '町が… こわれていく…'], [45, 'ちょっと… やりすぎでは?'], [90, '被害、拡大中…!'], [150, 'これは 正義か、災厄か…']];

// 姿勢の 数字(なめらかに 追いかける)
const CH = ['hipsY', 'waistX', 'waistY', 'chestX', 'chestY', 'chestZ', 'headX', 'headY',
  'tLx', 'tLz', 'sLx', 'tRx', 'tRz', 'sRx', 'fLx', 'fRx',
  'aLx', 'aLy', 'aLz', 'eL', 'aRx', 'aRy', 'aRz', 'eR', 'hL', 'hR', 'wing', 'saber', 'flame', 'legFlame', 'glow'];
const BASE = { hipsY: 0, waistX: 0, waistY: 0, chestX: 0, chestY: 0, chestZ: 0, headX: 0, headY: 0,
  tLx: 0, tLz: -0.06, sLx: -0.12, tRx: 0, tRz: 0.06, sRx: -0.12, fLx: 0, fRx: 0,
  aLx: 0.12, aLy: 0, aLz: -0.18, eL: 0.35, aRx: 0.32, aRy: 0, aRz: 0.16, eR: 1.25, hL: 0, hR: 0, wing: 0, saber: 0, flame: 0, legFlame: 0, glow: 1 };

export const Mecha = {
  m: null, on: false, T: 0, gauge: 1, uses: 0,
  x: 0, z: 0, y: 0, face: 0, faceWant: 0, speed: 0,
  phase: 0, walkK: 0,
  P: {}, W: {}, rate: 8,
  att: null, force: null, target: null, decideT: 0, lastAtt: '', cyc: 0,
  land: { x: 0, z: 0 },
  _stamp: 0, _stepSide: 0, _crushT: 0, _player: null,
  red: 0, kills: 0, bld: 0, yen: 0, _c0: 0, _cLast: 0, _sayI: 0, _rageAt: 99, _rageN: 0, _bossT: 0, _walkCrushT: 0,

  init(scene) {
    const m = this.m = buildMecha();
    m.root.visible = false;
    scene.add(m.root);
    for (const k of CH) { this.P[k] = BASE[k]; this.W[k] = BASE[k]; }
    MechaFX.init(scene);
    Crush.install(World);
    MechaCam.init(this);
    MechaUI.init(this);
    MechaAudio.init(this);
    // ゲージ: 倒した数・コンボ・ボス・大怪獣
    Events.on('kill', (k) => {
      if (this.on || !Score.active || !k || k.cause === 'mecha') return;
      this.charge(k.boss ? BOSS_GAIN : KILL_GAIN);
    });
    Events.on('kill', (k) => { if (this.on && k && k.cause === 'mecha') this.kills++; });
    Events.on('bossSpawn', (b) => { if (this.on && this.att && !this.att.tgt.boss && this.att.kind !== 'rage') { this.att = null; this.decideT = 0; } });
    Events.on('milestone', (mm) => { if (!this.on && Score.active && mm && mm.kind === 'combo') this.charge(COMBO_GAIN); });
    Events.on('kaijuOmen', () => { if (!this.on) this.charge(1); });
    Events.on('bossSpawn', (b) => { if (!this.on && b && b.e && b.e.type === 'kaiju') this.charge(1); });
    Events.on('reset', () => this.reset());
    Events.on('finish', () => this._stop(true));
  },

  // 最初に描く前: 体の材質の 準備(シェーダー)も すませる(main の 光の準備の間だけ 見せる)
  prewarm(on) {
    const m = this.m; if (!m) return;
    if (on) { m.root.visible = true; m.root.position.set(0, -400, 0); MechaFX.mMesh.count = 1; for (const b of MechaFX.beams) b.me.visible = true; MechaFX.dome.me.visible = true; MechaFX.portalMesh.visible = true; }
    else { m.root.visible = this.on; MechaFX.reset(); }
  },

  reset() {
    this._stop(true);
    this.gauge = 1; this.uses = 0;
  },

  charge(v) { this.gauge = clamp(this.gauge + (+v || 0), 0, 1); },
  get ready() { return !this.on && this.gauge >= 1; },
  get left() { return this.on ? max(0, DUR - this.T) : 0; },

  // ---------- 召喚 ----------
  summon() {
    if (this.on) return false;
    const pl = this._player || (Engine.ctx && Engine.ctx.Player);
    if (!pl) return false;
    this.on = true; this.T = 0; this.gauge = 0; this.uses++;
    this.att = null; this.decideT = 0; this.lastAtt = ''; this.cyc = 0;
    this.red = 0; this.kills = 0; this.bld = 0; this.yen = 0; this._c0 = this._cLast = World.crushCount || 0; this._sayI = 0;
    this._rageAt = 9 + rnd() * 6; this._rageN = 0; this._bossT = 0;
    // 降りる場所: 見下ろし = 画面の上(北)/ 肩越し・一人称 = 見ている向きの 右前
    const px = pl.pos.x, pz = pl.pos.z;
    let lx, lz;
    if (Engine.viewMode === 'top') { lx = px + (rnd() - 0.5) * 30; lz = pz - 62; }
    else { const vd = Engine.viewDir, f = 70, s = 28; lx = px + vd.x * f - vd.z * s; lz = pz + vd.z * f + vd.x * s; }
    const hf = World.half - 40; lx = clamp(lx, -hf, hf); lz = clamp(lz, -hf, hf);
    this.land.x = lx; this.land.z = lz;
    this.x = lx; this.z = lz; this.y = 700;
    this.face = this.faceWant = atan2(px - lx, -(pz - lz));
    this.speed = 0; this.walkK = 0;
    for (const k of CH) { this.P[k] = BASE[k]; this.W[k] = BASE[k]; }
    this.m.root.visible = true;
    MechaFX.setPortal(true, lx, lz, 1);
    MechaCam.startIntro(lx, lz, this.face);
    Events.emit('mechaSummon', { x: lx, z: lz });
    this._act('summon');
    Engine.shake(0.6);
    return true;
  },

  _stop(silent) {
    if (!this.m) return;
    const was = this.on;
    this.on = false; this.T = 0; this.att = null; this.red = 0; this._redOn = false;
    if (this.m.glow) this.m.glow.emissive.copy(_cyan);
    this.m.root.visible = false;
    MechaFX.reset();
    MechaCam.stop();
    if (was && !silent) Events.emit('mechaEnd', {});
  },

  _act(act, x = this.x, z = this.z, o) { Events.emit('mechaAct', Object.assign({ act, x, z }, o)); },

  // ---------- 毎ステップ ----------
  // 確認用: 1 ステップに かかった時間(ms。ゆっくり 平均)。prof.crush = 町をこわす分 / prof.all = ロボ全部(倒されたゾンビの演出も ふくむ)
  prof: { all: 0, crush: 0 },
  update(dt, player) {
    const t0 = performance.now();
    this._update(dt, player);
    const pr = this.prof; pr.all = pr.all * 0.97 + (performance.now() - t0) * 0.03;
  },
  _update(dt, player) {
    this._player = player;
    const c0 = performance.now();
    Crush.update(dt);
    this.prof.crush = this.prof.crush * 0.97 + (performance.now() - c0) * 0.03;
    MechaFX.update(dt);
    if (Input.consumeSummon && Input.consumeSummon() && this.ready && Score.active) this.summon();
    if (!this.on) return;
    this.T += dt;
    this._count();
    MechaCam.tick(dt);
    const T = this.T;
    const W = this.W;
    for (const k of CH) W[k] = BASE[k];
    this.rate = 8;
    if (T < T_FIGHT) this._intro(dt, T);
    else if (T < T_FINALE) this._fight(dt, T, player);
    else if (T < T_DEPART) this._finale(dt, T - T_FINALE, player);
    else if (T < T_END) this._depart(dt, T - T_DEPART);
    else { this._stop(false); return; }
    this._pose(dt);
  },

  // 毎フレーム(画面の部品)
  frame(real) { MechaUI.update(real); },

  // ---------- 登場 ----------
  _intro(dt, T) {
    const W = this.W;
    MechaFX.portal.pill = 1 - seg(T, 0.5, 1.3);
    if (T < 0.7) { this.y = 700; W.flame = 0; }
    else if (T < T_LAND) {
      const u = seg(T, 0.7, T_LAND);
      this.y = 700 * (1 - u) * (1 - u);
      W.flame = 1.25; W.legFlame = 1.1;
      W.tLx = 0.35; W.sLx = -0.7; W.tRx = -0.15; W.sRx = -0.4; W.aLz = -0.55; W.aRz = 0.5; W.aRx = 0.2; W.eR = 0.9; W.wing = 1; W.headX = -0.2;
      if (!this._desc) { this._desc = true; this._act('descend'); }
      if (this.y < 160 && FX.smoke && rnd() < 0.6) FX.smoke(this.x + (rnd() - 0.5) * 60, 1, this.z + (rnd() - 0.5) * 60, 9, 1.4, 0x9a8f80, (rnd() - 0.5) * 40, 2, (rnd() - 0.5) * 40, 0.6);
    } else {
      this.y = 0;
      if (!this._landed) { this._landed = true; this._landHit(); }
      const u = T - T_LAND;
      MechaFX.setPortal(false);
      // しゃがむ → 立つ → 決めのポーズ
      const c = u < 0.4 ? ease(seg(u, 0, 0.12)) : 1 - ease(seg(u, 0.4, 0.85));
      W.tLx = 1.05 * c; W.sLx = -1.95 * c; W.tRx = 0.7 * c - 0.1; W.sRx = -1.5 * c - 0.1; W.waistX = -0.35 * c; W.tLz = -0.2; W.tRz = 0.2;
      W.aLz = -0.6 - 0.5 * c; W.aRz = 0.6 + 0.4 * c; W.aLx = 0.3; W.aRx = 0.3 * (1 - c); W.eR = 0.6;
      W.flame = 0.6 * (1 - seg(u, 0, 0.5)); W.wing = 1;
      if (u > 0.75) {
        // 決め: 左の サーベルを 前へ・右の ライフルを 下げて 構える・翼を 広げる・目が光る
        const p = ease(seg(u, 0.75, 1.2));
        W.aLx = 0.3 + 1.0 * p; W.aLz = -0.5 * (1 - p) - 0.25 * p; W.eL = 0.9 * p; W.aLy = 0.4 * p; W.saber = p;
        W.aRx = 0.1; W.aRz = 0.35; W.eR = 0.4; W.chestY = 0.25 * p; W.headY = -0.1 * p; W.headX = -0.1 * p;
        W.wing = 1 + 0.5 * p; W.glow = 1 + 1.8 * p * (u < 1.45 ? 1 : 0.4);
        if (!this._posed) { this._posed = true; this._act('pose'); }
      }
      this.rate = u < 0.2 ? 18 : 7;
    }
    if (T < 0.05) { this._desc = false; this._landed = false; this._posed = false; }
  },

  _landHit() {
    const x = this.x, z = this.z;
    Engine.shake(2); Engine.hitStop(0.08); if (Engine.bloomKick) Engine.bloomKick(0.6, 0.6);
    MechaFX.shock(x, z, 150, 1.0);
    if (FX.ring) { FX.ring(x, z, 4, 130, 0.9, 0xbfe8ff, 3, 3); FX.ring(x, z, 2, 80, 0.7, 0xffffff, 6, 2); FX.ring(x, z, 1, 60, 1.4, 0x9a8f80, 10, 1, 0, 0.5); }
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd(), d = 20 + rnd() * 30; FX.explosion(x + cos(a) * d, z + sin(a) * d, 10 + rnd() * 5); }
    for (let i = 0; i < 12; i++) { const a = rnd() * PI * 2, s = 30 + rnd() * 40; FX.smoke(x + cos(a) * 15, 2, z + sin(a) * 15, 12, 3, 0x9a8f80, cos(a) * s, 3 + rnd() * 4, sin(a) * s, 0.7); }
    if (FX.decal) FX.decal(x, z, 60, 'scorch', 60);
    if (FX.flash) FX.flash(x, 20, z, 0xbfe8ff, 2500, 160, 0.5);
    World.crush && World.crush(x, z, 52);
    this._hitArea(x, z, 85, 0.25, 70);
    this._act('land');
  },

  // ---------- 戦い ----------
  _fight(dt, T, pl) {
    const W = this.W;
    W.wing = 0.6;
    const px = pl.pos.x, pz = pl.pos.z;
    // ボスが 出たら すぐ そちらへ(0.5 秒ごとに 見る。近づいている途中の ふつうの技は やめる)
    if ((this._bossT -= dt) <= 0) {
      this._bossT = 0.5;
      const A0 = this.att;
      if (A0 && !A0.tgt.boss && A0.kind !== 'rage' && (A0.phase === 'go' || A0.kind === 'march') && this._findBoss(px, pz)) { this.att = null; this.decideT = 0; }
    }
    // 技が おわったら 次を 決める
    if (!this.att) {
      if ((this.decideT -= dt) <= 0) {
        // 暴走(1 回の 召喚で 1 回。ボスが いないとき)
        if (T > this._rageAt && this._rageN < 1 && !this._findBoss(px, pz) && T < T_FINALE - 6) this._startRage();
        else this._decide(pl);
      }
    }
    const A = this.att;
    let wx, wz, spd = 38;
    if (A) {
      this._track(A);
      if (A.phase === 'go') {
        // 近づく(リーチに入ったら 技を 始める。ボスなら 4 秒まで 追う)
        const dx = A.tx - this.x, dz = A.tz - this.z, d = hypot(dx, dz) || 1;
        A.goT += dt;
        const r = A.reach;
        if ((d >= r[0] && d <= r[1]) || A.goT > (r[1] > 900 ? 1.3 : A.tgt.boss ? 4 : 2.6)) { A.phase = 'do'; A.t = 0; this._act(A.kind + 'Start', A.tx, A.tz); }
        const want = d > r[1] ? (d - (r[0] + r[1]) / 2) : d < r[0] ? -(r[0] - d) : 0;
        wx = this.x + dx / d * want; wz = this.z + dz / d * want;
        this.faceWant = atan2(dx, -dz);
        spd = A.tgt.boss ? 48 : 40;
      }
      if (A.phase === 'do') {
        A.t += dt;
        wx = this.x; wz = this.z; spd = 0;
        const fin = this['_' + A.kind](A, dt, W);
        if (A.wx !== undefined) { wx = A.wx; wz = A.wz; spd = A.spd || 30; }
        if (fin) { this.att = null; this.decideT = 0.1 + rnd() * 0.2; }
      }
    }
    if (wx === undefined) { const p = this._home(pl); wx = p.x; wz = p.z; if (!A) this.faceWant = atan2(wx - this.x || 0.001, -(wz - this.z)); }
    // 主人公から はなれすぎない・近すぎない(ボスを 追うときは 遠くまで)
    const lim = A && A.tgt.boss ? LEASH_BOSS : LEASH;
    let ox = wx - px, oz = wz - pz, od = hypot(ox, oz) || 1;
    if (od > lim) { wx = px + ox / od * lim; wz = pz + oz / od * lim; }
    const minD = Engine.viewMode === 'top' ? 30 : 46;
    if (od < minD) { wx = px + ox / od * minD; wz = pz + oz / od * minD; }
    if (Engine.viewMode === 'top') {
      if (wz > pz - 48) wz = pz - 48;      // 見下ろし: いつも 主人公より 北(カメラの前を ふさがない)
      const sd = this.x >= px ? 1 : -1;      // まん中の 通り道(主人公の 真上)は あける
      if (abs(wx - px) < 42) wx = px + sd * 42;
    }
    this._walk(dt, wx, wz, spd);
    // 歩きながら: きょろきょろ・うでを 大きく ふる・体の前の 建物を なぎたおす
    if (this.walkK > 0.2 && (!A || A.phase === 'go' || A.kind === 'march')) {
      W.headY += 0.3 * sin(T * 0.9) * this.walkK;
      W.aRx += sin(this.phase) * 0.25 * this.walkK; W.aLz -= 0.12 * this.walkK; W.aRz += 0.12 * this.walkK;
      if ((this._walkCrushT -= dt) <= 0) {
        this._walkCrushT = 0.3;
        const fx = sin(this.face), fz = -cos(this.face);
        World.crush && World.crush(this.x + fx * 14, this.z + fz * 14, 15);
      }
    }
    // ふれた ゾンビは 消し飛ぶ(体の下)
    if ((this._crushT -= dt) <= 0) { this._crushT = 0.12; this._hitArea(this.x, this.z, 18, 0.002, 30); }
  },

  // 近くの ボス(大怪獣を 優先)
  _findBoss(px, pz) {
    let best = null, bs = -1;
    for (const e of Zombies.list) {
      if (!e.alive || !e.boss || e.part || e.state === 'dead') continue;
      const d = hypot(e.x - px, e.z - pz); if (d > 300) continue;
      const s = (e.type === 'kaiju' ? 1000 : 100) - d;
      if (s > bs) { bs = s; best = e; }
    }
    return best;
  },

  // 被害を 数える・ひとこと
  _count() {
    const c = World.crushCount || 0;
    if (c > this._cLast) {
      const n = c - this._cLast; this._cLast = c;
      this.bld += n;
      for (let i = 0; i < n; i++) this.yen += 3 + Math.floor(rnd() * 13);     // 1 棟 3〜15 億円(じょうだん)
      const sy = SAY[this._sayI];
      if (sy && this.bld >= sy[0] && !(this.att && this.att.kind === 'rage')) { this._sayI++; this._act('say', this.x, this.z, { text: sy[1] }); }
    }
  },

  // 次の ねらい と 技
  _decide(pl) {
    const px = pl.pos.x, pz = pl.pos.z;
    let tgt = null;
    // 1) 大怪獣・ボス
    const best = this._findBoss(px, pz);
    if (best) tgt = { e: best, x: best.x, z: best.z, y: best.type === 'kaiju' ? 45 : max(4, (best.size || best.def.size || 8) * 0.5), boss: true, kaiju: best.type === 'kaiju' };
    // 2) 半分くらいは 町(大きな建物)を こわしに行く
    if (!tgt && rnd() < 0.5) {
      const b = this._bigBox(px, pz, 130);
      if (b) tgt = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, y: 0, bld: true };
    }
    // 3) ゾンビの多い所(撃っている向きを 少し 優先)
    if (!tgt) {
      const L = Zombies.list, n = L.length;
      let bc = 0, bx = 0, bz = 0;
      const ax = pl.aimDir ? pl.aimDir.x : 0, az = pl.aimDir ? pl.aimDir.z : 0, firing = Input.fire;
      for (let i = 0; i < min(36, n); i++) {
        const e = L[(rnd() * n) | 0];
        if (!e || !e.alive || e.boss) continue;
        const dx = e.x - px, dz = e.z - pz, d = hypot(dx, dz);
        if (d > 150 || d < 8) continue;
        let c = Zombies.queryCircle(e.x, e.z, 24, _tmp).length;
        if (firing) c *= 1 + 0.6 * max(0, (dx * ax + dz * az) / d);
        c -= d / 50;
        if (c > bc) { bc = c; bx = e.x; bz = e.z; }
      }
      if (bc > 2) tgt = { x: bx, z: bz, y: 0 };
    }
    // 3) 大きな建物(こわしがいがある)
    if (!tgt) {
      const b = this._bigBox(px, pz, 110);
      if (b) tgt = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, y: 0, bld: true };
    }
    if (!tgt) { const vd = Engine.viewDir; tgt = { x: px + vd.x * 80, z: pz + vd.z * 80, y: 0 }; }
    // 技
    let kind;
    if (this.force) { kind = this.force; this.force = null; this._forced = true; }
    else if (tgt.kaiju) kind = ['punch', 'saber', 'kick', 'rifle', 'smash', 'missile', 'stomp', 'punch', 'rifle', 'saber'][this.cyc++ % 10];
    else if (tgt.boss) kind = this._pick(['stomp', 'saber', 'punch', 'kick', 'smash', 'rifle', 'missile']);
    else if (tgt.bld) kind = this._pick(['kick', 'smash', 'saber', 'march', 'rifle', 'kick', 'march']);
    else kind = this._pick(['rifle', 'saber', 'missile', 'stomp', 'smash', 'kick', 'march', 'rifle', 'missile']);
    const REACH = { rifle: [105, 9999], saber: [34, 52], missile: [0, 9999], stomp: [22, 30], punch: [38, 52], kick: [24, 36], smash: [30, 46], march: [0, 9999] };
    const att = { kind, tgt, tx: tgt.x, tz: tgt.z, ty: tgt.y || 0, reach: REACH[kind], phase: 'go', goT: 0, t: 0, done: {} };
    // 主人公から 遠すぎて 近づけない → 遠くから とどく技に
    if (att.reach[1] < 900 && hypot(tgt.x - px, tgt.z - pz) > LEASH + att.reach[1]) { att.kind = rnd() < 0.5 ? 'rifle' : 'missile'; att.reach = REACH[att.kind]; }
    // 主人公の すぐ近く(見下ろしでは 南がわも)の ゾンビには 近づく技を 使わない(カメラの前を ふさぐ・主人公を ふむ)→ 遠くから
    const close = Engine.viewMode === 'top' ? tgt.z > pz - 35 : hypot(tgt.x - px, tgt.z - pz) < 45;
    // 見下ろしで ボスが 主人公より 南 → 近づけないので 遠くから
    if (tgt.boss && Engine.viewMode === 'top' && tgt.z > pz - 30 && att.reach[1] < 900 && !this._forced) { att.kind = rnd() < 0.5 ? 'rifle' : 'missile'; att.reach = REACH[att.kind]; }
    if (!tgt.boss && close && att.reach[1] < 900 && !this._forced) {
      // 近くの ゾンビには 近づかず、かわりに 奥の 建物を こわしに行く(なければ 突進か 遠くから)
      const b = rnd() < 0.7 && this._bigBox(px, pz, 130);
      if (b) { const t2 = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, y: 0, bld: true }; att.tgt = t2; att.tx = t2.x; att.tz = t2.z; att.ty = 0; }
      else { att.kind = this._pick(['march', 'rifle', 'missile', 'march']); att.reach = REACH[att.kind]; }
    }
    this._forced = false;
    // ミサイルは 主人公の まわりの ゾンビにも 降らせる(見下ろしでも 雨が見える)
    if (att.kind === 'missile' && !tgt.boss) att.near = rnd() < 0.6;
    if ((att.kind === 'rifle' || att.kind === 'missile') && rnd() < 0.55) att.strafe = rnd() < 0.5 ? 1 : -1;      // 横へ 歩きながら 撃つ
    this.att = att; this.lastAtt = att.kind;
    // 確認用: すぐに 技を 始める(ちょうどよい 距離へ 移す)
    if (this.now) {
      this.now = false;
      const r = att.reach, want = r[1] > 900 ? max(r[0], 120) : (r[0] + r[1]) / 2;
      const dx = this.x - att.tx, dz = this.z - att.tz, d = hypot(dx, dz) || 1;
      this.x = att.tx + dx / d * want; this.z = att.tz + dz / d * want;
      this.face = this.faceWant = atan2(att.tx - this.x, -(att.tz - this.z));
      att.phase = 'do'; att.t = 0;
    }
  },
  _pick(list) {
    for (let i = 0; i < 6; i++) { const k = list[(rnd() * list.length) | 0]; if (k !== this.lastAtt) return k; }
    return list[0];
  },
  // 動く ねらい(ボス)を 追う
  _track(A) {
    const e = A.tgt.e;
    if (e && e.alive && e.state !== 'dead') { A.tx = e.x; A.tz = e.z; }
  },
  _bigBox(px, pz, r) {
    if (!World.grid || !World._cell) return null;
    const c0 = World._cell(px - r, pz - r), c1 = World._cell(px + r, pz + r);
    let best = null, bh = 9;
    const top = Engine.viewMode === 'top';
    for (let gz = c0.z; gz <= c1.z; gz += 2) for (let gx = c0.x; gx <= c1.x; gx += 2) {
      const cell = World.grid[gz * World.gw + gx];
      for (let k = 0; k < cell.length; k++) {
        const b = World.boxes[cell[k]];
        if (b.dead || b.h < 8 || (b.maxX - b.minX) * (b.maxZ - b.minZ) < 60) continue;
        if (top && (b.minZ + b.maxZ) / 2 > pz - 45) continue;          // 見下ろし: 主人公より 北の 建物だけ
        if (hypot((b.minX + b.maxX) / 2 - px, (b.minZ + b.maxZ) / 2 - pz) < 40) continue;
        const h = b.h + rnd() * 6;
        if (h > bh) { bh = h; best = b; }
      }
    }
    return best;
  },
  // ふだんの 立ち位置(見下ろし = 主人公の 北 / 肩越し = 見ている向きの 右前)
  _home(pl) {
    const px = pl.pos.x, pz = pl.pos.z, A = this.att, t = A ? A.tgt : this.target;
    if (Engine.viewMode === 'top') {
      // 画面の まん中(主人公の 前)を ふさがないよう、左か右の 奥に 立つ(ねらいの側。行ったり来たり しない)
      const want = t ? (t.x - px > 12 ? 1 : t.x - px < -12 ? -1 : this._side || 1) : this._side || 1;
      if (want !== this._side) { this._sideT = (this._sideT || 0) + 1 / 60; if (this._sideT > 1.5 || !this._side) { this._side = want; this._sideT = 0; } } else this._sideT = 0;
      const tall = innerWidth < innerHeight;
      return { x: px + this._side * (tall ? 58 : 62), z: pz - (tall ? 125 : 82) };
    }
    const vd = Engine.viewDir, f = 66, s = 30;
    return { x: px + vd.x * f - vd.z * s, z: pz + vd.z * f + vd.x * s };
  },

  // 歩く(足の 運びは 進んだ距離で 決める = すべらない)
  _walk(dt, wx, wz, spd) {
    const dx = wx - this.x, dz = wz - this.z, d = hypot(dx, dz);
    let v = 0;
    if (d > 3 && spd > 0) {
      v = min(spd, d * 1.2);
      const s = v * dt / d;
      this.x += dx * s; this.z += dz * s;
      if (!this.att) this.faceWant = atan2(dx, -dz);      // 技の前は ねらいを 向いたまま(うしろへ さがる)
    }
    this.speed += (v - this.speed) * min(1, dt * 4);
    // 向きを 変える
    const da = angDiff(this.face, this.faceWant);
    this.face += clamp(da, -2.2 * dt, 2.2 * dt);
    // 足の 運び
    const k = clamp(this.speed / 16, 0, 1);
    this.walkK += (k - this.walkK) * min(1, dt * 5);
    const ph0 = this.phase;
    this.phase += this.speed * dt / STRIDE * PI;
    const W = this.W, s = sin(this.phase), c = cos(this.phase), wk = this.walkK;
    if (wk > 0.02) {
      W.tLx += s * 0.5 * wk; W.tRx += -s * 0.5 * wk;
      W.sLx += -(0.08 + 0.8 * max(0, c)) * wk; W.sRx += -(0.08 + 0.8 * max(0, -c)) * wk;
      W.aLx += -s * 0.3 * wk; W.waistY += 0.1 * s * wk; W.chestY += -0.06 * s * wk; W.waistX += -0.1 * wk;
    }
    // 足が 地面に つく(1 歩ごと): つぶす・ゆれ・土ぼこり
    if (wk > 0.25 && Math.floor(ph0 / PI) !== Math.floor(this.phase / PI)) {
      const right = Math.floor(this.phase / PI) % 2 === 0;
      this.m.root.updateMatrixWorld(true);
      (right ? this.m.j.footR : this.m.j.footL).getWorldPosition(_v);
      this._footfall(_v.x, _v.z, 1);
    }
  },
  _footfall(x, z, k) {
    Engine.shake(0.55 * k);
    if (FX.ring) FX.ring(x, z, 3, 34, 0.6, 0x9a8f80, 3, 1, 0.6);
    for (let i = 0; i < 3; i++) { const a = rnd() * PI * 2; FX.smoke(x + cos(a) * 9, 1, z + sin(a) * 9, 6, 1.6, 0x9a8f80, cos(a) * 16, 1.5, sin(a) * 16, 0.6); }
    if (FX.debris) FX.debris(x, 2, z, 6, 12, 0x5a5048, 0.5, 1.6);
    if (FX.decal) FX.decal(x, z, 14, 'scorch', 40);
    World.crush && World.crush(x, z, 15 * k);
    this._hitArea(x, z, 20 * k, 0.03, 40);
    this._act('step', x, z);
  },

  // ---------- 技 ----------
  // ビームライフル: 右うでを ねらいへ → 地面を なめる 太い光線(横に はらう)
  _rifle(A, dt, W) {
    const t = A.t, D = 2.4;
    this._strafe(A);
    const tx = A.tx, tz = A.tz;
    const vx = tx - this.x, vz = tz - this.z, dist = hypot(vx, vz) || 1;
    // はらう向き(ねらいの 横)
    const sw = (seg(t, 0.6, 1.95) - 0.5) * 2;
    const nx = -vz / dist, nz = vx / dist, span = A.tgt.boss ? 6 : clamp(dist * 0.45, 30, 70);
    const gx = tx + nx * span * sw, gz = tz + nz * span * sw;
    // 右肩から ねらう(体を 少し 左へ ひねって 肩の線を ねらいへ)
    this.m.root.updateMatrixWorld(true);
    this.m.j.armR.getWorldPosition(_a);
    const hx = gx - _a.x, hz = gz - _a.z, hd = hypot(hx, hz) || 1, gy = A.tgt.boss ? A.ty : 0;
    this.faceWant = atan2(hx, -hz);
    const pitch = atan2(_a.y - gy, hd);
    const up = ease(seg(t, 0, 0.45)) * (1 - ease(seg(t, 2.05, D)));
    W.aRx = W.aRx + (PI / 2 - pitch - W.aRx) * up; W.eR = W.eR * (1 - up); W.aRz = 0.05 * up + W.aRz * (1 - up); W.aRy = 0;
    W.chestY = 0.12 * up; W.headY = -0.1 * up; W.headX = -0.25 * up; W.waistX = -0.08 * up;
    W.aLx = 0.5 * up; W.aLz = -0.35;
    W.tLx = 0.25 * up; W.sLx = -0.25 * up; W.tRx = -0.15 * up; W.tLz = -0.12; W.tRz = 0.12;
    this.rate = 12;
    if (t > 0.45 && !A.done.charge) { A.done.charge = true; this._act('rifleCharge'); }
    if (t > 0.6 && t < 2.0) {
      if (!A.done.fire) { A.done.fire = true; this._act('rifle', gx, gz); Engine.shake(0.9); }
      // 銃口から ねらいの点(横に はらう)へ
      this.m.j.muzzle.getWorldPosition(_v);
      const ex = gx, ey = gy, ez = gz;
      const fl = 0.85 + 0.15 * sin(t * 60);
      MechaFX.beam(0, _v.x, _v.y, _v.z, ex, ey, ez, 7 * fl, 0x66e8ff, 1);
      if (FX.glow) { FX.glow(_v.x, _v.y, _v.z, 22, 0xbff4ff, 3); FX.glow(ex, ey + 2, ez, 30, 0x9ff0ff, 3); }
      if (FX.spark) for (let i = 0; i < 4; i++) { const a = rnd() * PI * 2, s = 20 + rnd() * 40; FX.spark(ex, ey + 1, ez, cos(a) * s, 10 + rnd() * 30, sin(a) * s, 0.6, 1.2, 0xbff4ff, 5); }
      if ((A.boomT = (A.boomT || 0) - dt) <= 0) {
        A.boomT = 0.11;
        FX.explosion(ex + (rnd() - 0.5) * 8, ez + (rnd() - 0.5) * 8, 7 + rnd() * 4, rnd() < 0.5 ? 'plasma' : 'fire');
        if (FX.decal) FX.decal(ex, ez, 12, 'scorch', 50);
        if (gy < 1) World.crush && World.crush(ex, ez, 13);
        if (A.tgt.boss) this._hitBoss(A.tgt.e, 0.5 * 0.11 / 1.4, ex, ez);
      }
      this._hitArea(ex, ez, 16, 0, 25);
      if (FX.flash && rnd() < 0.3) FX.flash(ex, 8, ez, 0x9ff0ff, 900, 60, 0.15);
    }
    return t >= D;
  },

  // ビームサーベル: 刃を出す → 右へ ふりかぶる → 左へ なぎはらう(刃の 通った 地面と 建物が 切れる)
  _saber(A, dt, W) {
    const t = A.t, D = 2.1;
    const vx = A.tx - this.x, vz = A.tz - this.z;
    if (t < 0.7) this.faceWant = atan2(vx, -vz);
    const on = ease(seg(t, 0, 0.22)) * (1 - ease(seg(t, 1.75, 2.0)));
    W.saber = on;
    // ふりかぶる(-)→ なぎはらう(+)
    const wind = ease(seg(t, 0.15, 0.7)), cut = ease(seg(t, 0.78, 1.12)), back = ease(seg(t, 1.3, 2.0));
    const tw = (-1.05 * wind + 2.2 * cut) * (1 - back);
    W.chestY = tw * 0.62; W.waistY = tw * 0.45; W.headY = -tw * 0.3;
    W.aLx = 0.95 + 0.25 * wind * (1 - cut); W.eL = 0.25; W.aLz = -0.35 + 0.25 * cut; W.aLy = 0;
    W.waistX = -0.4 * (wind + cut > 0 ? 1 : 0) * (1 - back); W.chestX = -0.15 * (1 - back);
    W.tLx = 0.55 * (1 - back); W.sLx = -0.7 * (1 - back); W.tRx = -0.3 * (1 - back); W.sRx = -0.2; W.tLz = -0.15; W.tRz = 0.15;
    W.aRx = 0.1; W.aRz = 0.45; W.eR = 0.5;
    this.rate = t > 0.75 && t < 1.15 ? 22 : 10;
    if (t > 0.78 && !A.done.swing) { A.done.swing = true; this._act('saber'); Engine.shake(1.0); }
    if (t > 0.1 && !A.done.on) { A.done.on = true; this._act('saberOn'); }
    // 刃の 通り道
    if (t > 0.78 && t < 1.18) {
      this.m.root.updateMatrixWorld(true);
      this.m.j.handL.getWorldPosition(_a); this.m.j.saberTip.getWorldPosition(_b);
      for (let i = 0; i <= 6; i++) {
        const u = 0.25 + i * 0.125;
        const x = _a.x + (_b.x - _a.x) * u, y = _a.y + (_b.y - _a.y) * u, z = _a.z + (_b.z - _a.z) * u;
        if (y > 60) continue;
        this._hitArea(x, z, 14, 0, 30);
        if (((A.n = (A.n || 0) + 1) % 3) === 0) {
          World.crush && World.crush(x, z, 11);
          if (FX.spark) for (let k = 0; k < 3; k++) FX.spark(x, max(1, y * 0.3), z, (rnd() - 0.5) * 50, 10 + rnd() * 30, (rnd() - 0.5) * 50, 0.6, 1.0, 0xbff4ff, 5);
        }
        if (FX.glow && i % 2 === 0) FX.glow(x, max(1, y), z, 14, 0x9ff0ff, 2.4);
      }
      if (A.tgt.boss && !A.done.bhit) {
        const e = A.tgt.e;
        if (e && hypot(e.x - this.x, e.z - this.z) < 95) { A.done.bhit = true; this._hitBoss(e, 0.5, e.x, e.z); FX.explosion(e.x, e.z, 14, 'plasma'); }
      }
    }
    return t >= D;
  },

  // ミサイルの雨: 肩の箱から 24 発
  _missile(A, dt, W) {
    const t = A.t, D = 2.5;
    this._strafe(A);
    this.faceWant = atan2(A.tx - this.x, -(A.tz - this.z));
    const p = ease(seg(t, 0, 0.3)) * (1 - ease(seg(t, 1.9, D)));
    W.aLz = -0.25 - 0.4 * p; W.aRz = 0.3 + 0.35 * p; W.chestX = 0.12 * p; W.headX = 0.15 * p; W.aLx = 0.25; W.wing = 1.2 * p + 0.6;
    W.tLz = -0.14; W.tRz = 0.14;
    const N = 24;
    const shot = Math.floor(clamp((t - 0.3) / 1.1, 0, 1) * N);
    A.shot = A.shot || 0;
    if (shot > A.shot) {
      this.m.root.updateMatrixWorld(true);
      if (!A.done.go) { A.done.go = true; this._act('missile'); }
      const near = A.tgt.boss ? null : Zombies.queryCircle(A.near ? this._player.pos.x : A.tx, A.near ? this._player.pos.z : A.tz, A.near ? 55 : 70, _hits).slice(0, 40);
      while (A.shot < shot) {
        const i = A.shot++, right = i % 2 === 0;
        (right ? this.m.j.podR : this.m.j.podL).getWorldPosition(_v);
        let tx, ty = 0, tz;
        if (A.tgt.boss) { const e = A.tgt.e; tx = (e ? e.x : A.tx) + (rnd() - 0.5) * 24; tz = (e ? e.z : A.tz) + (rnd() - 0.5) * 24; ty = A.ty * (0.4 + rnd() * 0.8); }
        else if (near && near.length) { const e = near[(rnd() * near.length) | 0]; tx = e.x; tz = e.z; }
        else { const a = rnd() * PI * 2, d = rnd() * 60; tx = A.tx + cos(a) * d; tz = A.tz + sin(a) * d; }
        const fx = sin(this.face), fz = -cos(this.face), side = right ? 1 : -1;
        MechaFX.missile(_v.x, _v.y, _v.z, fx * 20 - fz * side * 30 + (rnd() - 0.5) * 20, 110 + rnd() * 40, fz * 20 + fx * side * 30 + (rnd() - 0.5) * 20, tx, ty, tz,
          (x, y, z) => this._missileHit(x, y, z, A), 0);
        if (FX.glow) FX.glow(_v.x, _v.y, _v.z, 16, 0xffc070, 3);
        if (FX.smoke) FX.smoke(_v.x, _v.y, _v.z, 6, 1.0, 0xd0ccc4, 0, 8, 0, 0.6);
      }
    }
    return t >= D;
  },
  _missileHit(x, y, z, A) {
    FX.explosion(x, z, 8 + rnd() * 3);
    if (y > 6 && FX.burst) FX.burst({ x, y, z, count: 26, color: 0xffb050, speed: 18, up: 6, life: 0.5, size: 1.2, grav: 4 });
    if (y < 8) World.crush && World.crush(x, z, 9);
    this._hitArea(x, z, 15, 0, 30);
    if (A.tgt.boss && A.tgt.e) { const e = A.tgt.e; if (hypot(e.x - x, e.z - z) < 40) this._hitBoss(e, 0.45 / 24, x, z); }
    this._act('missileHit', x, z);
  },

  // ふみつぶし: 右足を 高く上げて → ドーン
  _stomp(A, dt, W) {
    const t = A.t, D = 1.9;
    if (t < 0.6) this.faceWant = atan2(A.tx - this.x, -(A.tz - this.z));
    const lift = ease(seg(t, 0, 0.55)), slam = ease(seg(t, 0.72, 0.88)), back = ease(seg(t, 1.2, D));
    const up = lift * (1 - slam);
    W.tRx = 1.45 * up + 0.5 * slam * (1 - back); W.sRx = -1.8 * up - 0.35 * slam * (1 - back); W.fRx = 0.3 * up;
    W.tLx = -0.12 * up; W.sLx = -0.2 - 0.5 * slam * (1 - back); W.tLz = -0.1; W.tRz = 0.1;
    W.aLz = -0.3 - 0.5 * up; W.aRz = 0.4 + 0.3 * up; W.waistX = 0.15 * up - 0.3 * slam * (1 - back); W.chestX = 0.1 * up; W.headX = -0.35 * slam * (1 - back);
    W.legFlame = 0.6 * up;
    this.rate = t > 0.7 && t < 0.9 ? 24 : 10;
    if (t > 0.05 && !A.done.lift) { A.done.lift = true; this._act('stompLift'); }
    if (t > 0.88 && !A.done.hit) {
      A.done.hit = true;
      this.m.root.updateMatrixWorld(true);
      this.m.j.footR.getWorldPosition(_v);
      const x = _v.x, z = _v.z;
      Engine.shake(2); Engine.hitStop(0.07);
      MechaFX.shock(x, z, 90, 0.7, 0xffe0b0);
      if (FX.ring) { FX.ring(x, z, 3, 90, 0.7, 0xffe0b0, 4, 3); FX.ring(x, z, 2, 55, 1.2, 0x9a8f80, 12, 1, 0, 0.5); }
      FX.explosion(x, z, 18);
      for (let i = 0; i < 4; i++) { const a = rnd() * PI * 2; FX.explosion(x + cos(a) * 26, z + sin(a) * 26, 9); }
      for (let i = 0; i < 9; i++) { const a = rnd() * PI * 2, s = 25 + rnd() * 30; FX.smoke(x, 2, z, 10, 2.4, 0x9a8f80, cos(a) * s, 2 + rnd() * 3, sin(a) * s, 0.7); }
      if (FX.decal) FX.decal(x, z, 40, 'scorch', 60);
      World.crush && World.crush(x, z, 36);
      this._hitArea(x, z, 50, 0.45, 70);
      this._act('stomp', x, z);
    }
    return t >= D;
  },

  // パンチ(ボスへ): 左の こぶしを 引いて → 前へ ふみこんで まっすぐ
  _punch(A, dt, W) {
    const t = A.t, D = 1.9;
    const e = A.tgt.e;
    if (t < 0.7) this.faceWant = atan2(A.tx - this.x, -(A.tz - this.z));
    this.m.root.updateMatrixWorld(true);
    this.m.j.armL.getWorldPosition(_a);
    const hd = hypot(A.tx - _a.x, A.tz - _a.z) || 1, pitch = atan2(_a.y - (A.ty || 40), hd);
    const wind = ease(seg(t, 0, 0.55)), hit = ease(seg(t, 0.6, 0.78)), back = ease(seg(t, 1.15, D));
    W.saber = 0;
    W.chestY = (0.7 * wind - 1.2 * hit) * (1 - back); W.waistY = (0.3 * wind - 0.5 * hit) * (1 - back);
    W.aLx = (-0.4 * wind) * (1 - hit) + (PI / 2 - pitch) * hit * (1 - back) + BASE.aLx * back; W.eL = 2.1 * wind * (1 - hit) + 0.05 * hit;
    W.aLz = -0.25 + 0.15 * hit;
    W.tLx = 0.75 * hit * (1 - back); W.sLx = -0.6 * hit * (1 - back); W.tRx = -0.45 * hit * (1 - back); W.waistX = -0.3 * hit * (1 - back);
    W.flame = 1.0 * hit * (1 - back); W.wing = 1.2;
    this.rate = t > 0.58 && t < 0.8 ? 26 : 10;
    // ふみこむ
    if (t > 0.6 && t < 0.8) { const f = 70 * dt; this.x += sin(this.face) * f; this.z += -cos(this.face) * f; }
    if (t > 0.05 && !A.done.wind) { A.done.wind = true; this._act('punchWind'); }
    if (t > 0.78 && !A.done.hit) {
      A.done.hit = true;
      this.m.root.updateMatrixWorld(true);
      this.m.j.handL.getWorldPosition(_v);
      Engine.shake(1.8); Engine.hitStop(0.1); if (Engine.bloomKick) Engine.bloomKick(0.5, 0.4);
      if (FX.burst) { FX.burst({ x: _v.x, y: _v.y, z: _v.z, count: 50, color: 0xffd080, speed: 40, up: 10, life: 0.6, size: 2.2, grav: 2 }); FX.burst({ x: _v.x, y: _v.y, z: _v.z, count: 30, color: 0xbff4ff, speed: 25, up: 5, life: 0.45, size: 3, grav: 0 }); }
      if (FX.glow) FX.glow(_v.x, _v.y, _v.z, 60, 0xffffff, 3);
      if (FX.flash) FX.flash(_v.x, _v.y, _v.z, 0xffe0b0, 2000, 120, 0.3);
      if (e && e.alive && hypot(e.x - _v.x, e.z - _v.z) < 75) { this._hitBoss(e, 0.5, _v.x, _v.z); FX.explosion(e.x, e.z, 16); }
      else { this._hitArea(_v.x, _v.z, 30, 0.4, 60); World.crush && World.crush(_v.x, _v.z, 20); }
      this._act('punch', _v.x, _v.z);
    }
    return t >= D;
  },

  // 横へ 歩きながら 撃つ(ねらいの 横方向へ)
  _strafe(A) {
    if (!A.strafe) return;
    const vx = A.tx - this.x, vz = A.tz - this.z, d = hypot(vx, vz) || 1;
    A.wx = this.x - vz / d * 40 * A.strafe; A.wz = this.z + vx / d * 40 * A.strafe; A.spd = 18;
  },

  // ---------- 第7弾の 技 ----------
  // けり: 右足を うしろへ 引いて → 前へ 大きく けり上げる。前の 建物が 吹っとぶ
  _kick(A, dt, W) {
    const t = A.t, D = 1.7;
    if (t < 0.45) this.faceWant = atan2(A.tx - this.x, -(A.tz - this.z));
    const wind = ease(seg(t, 0, 0.45)), kick = ease(seg(t, 0.5, 0.68)), back = ease(seg(t, 1.0, D));
    const k1 = wind * (1 - kick), k2 = kick * (1 - back);
    W.tRx = -0.55 * k1 + 1.35 * k2; W.sRx = -1.25 * k1 - 0.1 * k2 - 0.12 * (1 - k1 - k2); W.fRx = 0.4 * k2;
    W.tLx = 0.15 * k1 - 0.2 * k2; W.sLx = -0.35 * k1 - 0.25 * k2;
    W.waistX = 0.1 * k1 + 0.25 * k2; W.chestX = 0.08 * k2; W.chestY = -0.25 * k1 + 0.3 * k2;
    W.aLz = -0.4 - 0.5 * k2; W.aRz = 0.4 + 0.5 * k2; W.aLx = 0.5 * k1 - 0.3 * k2; W.aRx = -0.3 * k1 + 0.6 * k2;
    W.legFlame = 0.8 * k2;
    this.rate = t > 0.48 && t < 0.72 ? 24 : 10;
    if (t > 0.05 && !A.done.w) { A.done.w = true; this._act('stompLift'); }
    if (t > 0.5 && t < 0.7) { const f = 40 * dt; this.x += sin(this.face) * f; this.z += -cos(this.face) * f; }
    if (t > 0.64 && !A.done.hit) {
      A.done.hit = true;
      this.m.root.updateMatrixWorld(true);
      this.m.j.footR.getWorldPosition(_v);
      const fx = sin(this.face), fz = -cos(this.face);
      Engine.shake(1.6); Engine.hitStop(0.06);
      for (let i = 0; i < 5; i++) {
        const d = 8 + i * 13, x = this.x + fx * d, z = this.z + fz * d;
        World.crush && World.crush(x, z, 15 + i * 2);
        if (FX.debris) FX.debris(x, 6, z, 10, 26 + i * 4, 0x6a5e52, 1.4, 2.2);
        if (i % 2 === 0) FX.explosion(x + (rnd() - 0.5) * 10, z + (rnd() - 0.5) * 10, 9 + rnd() * 4);
        this._hitArea(x, z, 20, 0, 90);
      }
      for (let i = 0; i < 8; i++) FX.smoke(this.x + fx * 30, 4, this.z + fz * 30, 10, 2.2, 0x9a8f80, fx * 40 + (rnd() - 0.5) * 30, 4 + rnd() * 6, fz * 40 + (rnd() - 0.5) * 30, 0.7);
      if (A.tgt.boss && A.tgt.e && hypot(A.tgt.e.x - this.x, A.tgt.e.z - this.z) < 80) { this._hitBoss(A.tgt.e, 0.45, this.x, this.z); FX.explosion(A.tgt.e.x, A.tgt.e.z, 16); }
      this._act('kick', this.x + fx * 30, this.z + fz * 30);
    }
    return t >= D;
  },

  // 両手の たたきつけ: 両うでを 頭の上へ → 前の 地面へ ドーン
  _smash(A, dt, W) {
    const t = A.t, D = 2.1;
    if (t < 0.7) this.faceWant = atan2(A.tx - this.x, -(A.tz - this.z));
    const up = ease(seg(t, 0, 0.65)), slam = ease(seg(t, 0.72, 0.86)), back = ease(seg(t, 1.35, D));
    const u = up * (1 - slam), s2 = slam * (1 - back);
    W.aLx = 2.7 * u + 1.05 * s2 + BASE.aLx * (1 - u - s2); W.aRx = 2.7 * u + 1.05 * s2 + BASE.aRx * (1 - u - s2);
    W.eL = 0.3 * u + 0.2 * s2 + BASE.eL * (1 - u - s2); W.eR = 0.3 * u + 0.2 * s2 + BASE.eR * (1 - u - s2);
    W.aLz = -0.25; W.aRz = 0.25; W.aLy = 0.3 * (u + s2); W.aRy = -0.3 * (u + s2);
    W.chestX = 0.18 * u - 0.3 * s2; W.waistX = -0.55 * s2; W.headX = 0.25 * u - 0.3 * s2;
    W.tLx = 0.55 * s2; W.sLx = -0.9 * s2; W.tRx = 0.45 * s2; W.sRx = -0.8 * s2; W.tLz = -0.16; W.tRz = 0.16;
    W.wing = 0.6 + 0.9 * u; W.glow = 1 + 1.5 * u;
    this.rate = t > 0.7 && t < 0.9 ? 24 : 9;
    if (t > 0.05 && !A.done.w) { A.done.w = true; this._act('punchWind'); }
    if (t > 0.86 && !A.done.hit) {
      A.done.hit = true;
      this.m.root.updateMatrixWorld(true);
      this.m.j.handL.getWorldPosition(_a); this.m.j.handR.getWorldPosition(_b);
      const fx = sin(this.face), fz = -cos(this.face);
      const x = (_a.x + _b.x) / 2 + fx * 6, z = (_a.z + _b.z) / 2 + fz * 6;
      Engine.shake(2); Engine.hitStop(0.09); if (Engine.bloomKick) Engine.bloomKick(0.4, 0.4);
      MechaFX.shock(x, z, 120, 0.8, 0xffe0b0);
      if (FX.ring) { FX.ring(x, z, 3, 110, 0.8, 0xffe0b0, 4, 3); FX.ring(x, z, 2, 70, 1.3, 0x9a8f80, 12, 1, 0, 0.5); }
      FX.explosion(x, z, 22);
      for (let i = 0; i < 6; i++) { const a = rnd() * PI * 2, d = 20 + rnd() * 20; FX.explosion(x + cos(a) * d, z + sin(a) * d, 10); }
      if (FX.debris) FX.debris(x, 4, z, 24, 40, 0x6a5e52, 1.6, 2.4);
      for (let i = 0; i < 10; i++) { const a = rnd() * PI * 2, sp = 25 + rnd() * 35; FX.smoke(x, 2, z, 12, 2.6, 0x9a8f80, cos(a) * sp, 3, sin(a) * sp, 0.7); }
      if (FX.decal) FX.decal(x, z, 50, 'scorch', 70);
      World.crush && World.crush(x, z, 42);
      this._hitArea(x, z, 58, 0.5, 80);
      this._act('smash', x, z);
    }
    return t >= D;
  },

  // 突進: 町の中を まっすぐ 走りぬける(サーベルを 左右に ふりながら)。通った所は ぜんぶ つぶれる
  _march(A, dt, W) {
    const t = A.t, D = 3.4;
    if (!A.dir) {
      let dx = A.tx - this.x, dz = A.tz - this.z;
      const pl = this._player;
      if (Engine.viewMode === 'top' && pl) { dx = (this.x >= pl.pos.x ? -1 : 1) * 1; dz = -0.35; }     // 見下ろし: 画面の 横へ
      const d = hypot(dx, dz) || 1; A.dir = [dx / d, dz / d];
      this._act('march');
    }
    const [dx, dz] = A.dir;
    const run = seg(t, 0.2, 0.5) * (1 - seg(t, 3.0, D));
    A.wx = this.x + dx * 60; A.wz = this.z + dz * 60; A.spd = 56 * run + 1;
    this.faceWant = atan2(dx, -dz);
    // 上体を 前へ・サーベルを 左右に
    const sw = sin(t * 5.5);
    W.saber = ease(seg(t, 0, 0.3)) * (1 - ease(seg(t, 3.0, D)));
    W.waistX = -0.3 * run; W.chestX = -0.1 * run; W.chestY = sw * 0.5 * run; W.headY = -sw * 0.2;
    W.aLx = 0.9 + 0.3 * sw; W.aLz = -0.4 + 0.3 * sw; W.eL = 0.3; W.wing = 1.3; W.flame = 0.8 * run; W.legFlame = 0.4 * run;
    this.rate = 12;
    if ((A.cT = (A.cT || 0) - dt) <= 0 && run > 0.3) {
      A.cT = 0.16;
      const ox = this.x + dx * 18, oz = this.z + dz * 18;
      World.crush && World.crush(ox, oz, 22);
      this._hitArea(ox, oz, 28, 0.03, 70);
      this.m.root.updateMatrixWorld(true);
      this.m.j.saberTip.getWorldPosition(_b);
      if (_b.y < 70) { World.crush && World.crush(_b.x, _b.z, 13); this._hitArea(_b.x, _b.z, 16, 0, 40); if (FX.glow) FX.glow(_b.x, max(2, _b.y), _b.z, 16, 0x9ff0ff, 2.2); }
      if (FX.debris && rnd() < 0.6) FX.debris(ox, 4, oz, 6, 22, 0x6a5e52, 1.2, 1.8);
      if (rnd() < 0.35) FX.explosion(ox + (rnd() - 0.5) * 20, oz + (rnd() - 0.5) * 20, 8 + rnd() * 5);
    }
    if (t > 0.8 && !A.done.sw && sw > 0.95) { A.done.sw = true; this._act('saber'); }
    if (t > 2.0 && A.done.sw && !A.done.sw2 && sw < -0.95) { A.done.sw2 = true; this._act('saber'); }
    return t >= D;
  },

  // 暴走: 目(体の すじ)が 赤くなる → 主人公を じっと見る → ほえる → ぐるぐる回って ビームを まき散らす → 元に もどる
  _startRage() {
    this._rageN++;
    this.att = { kind: 'rage', tgt: { x: this.x, z: this.z, y: 0 }, tx: this.x, tz: this.z, ty: 0, reach: [0, 9999], phase: 'do', goT: 0, t: 0, done: {} };
    this.lastAtt = 'rage';
    this._act('rageStart');
  },
  _rage(A, dt, W) {
    const t = A.t, D = 5.0, pl = this._player;
    const px = pl ? pl.pos.x : this.x, pz = pl ? pl.pos.z : this.z;
    this.red = t < 4.3 ? min(1, t / 0.6) : max(0, 1 - (t - 4.3) / 0.6);
    if (t < 1.1) {
      // じっと見る(首を かしげて 見下ろす)
      this.faceWant = atan2(px - this.x, -(pz - this.z));
      const k = ease(seg(t, 0, 0.5));
      W.headX = -0.45 * k; W.headY = 0.12 * k; W.chestX = -0.1 * k; W.aLz = -0.25; W.aRz = 0.25; W.eR = 0.9;
      W.glow = 1 + 2 * k;
      if (t > 0.15 && !A.done.look) { A.done.look = true; this._act('say', this.x, this.z, { text: '…こっちを 見ている…?', red: true }); this._act('rageLook'); }
    } else if (t < 1.6) {
      // ほえる(うでを 広げて 胸を そらす)
      const k = ease(seg(t, 1.1, 1.3));
      W.aLz = -1.2 * k; W.aRz = 1.2 * k; W.aLx = -0.3 * k; W.aRx = -0.3 * k; W.eL = 0.2; W.eR = 0.2;
      W.chestX = 0.35 * k; W.headX = 0.35 * k; W.wing = 1.8; W.glow = 3.2; W.flame = 1.2;
      this.rate = 14;
      if (!A.done.roar) {
        A.done.roar = true; Engine.shake(1.6); if (Engine.bloomKick) Engine.bloomKick(0.5, 0.6);
        MechaFX.shock(this.x, this.z, 110, 0.7, 0xff6040);
        if (FX.ring) FX.ring(this.x, this.z, 4, 120, 0.8, 0xff5030, 4, 3);
        this._act('rage'); this._act('say', this.x, this.z, { text: '⚠ 機神 暴走!? ⚠', red: true, big: true });
      }
    } else if (t < 4.3) {
      // ぐるぐる回って まき散らす(サーベルと ビーム)
      const sp = 2.6 * ease(seg(t, 1.6, 2.0)) * (1 - ease(seg(t, 3.9, 4.3)));
      this.face += sp * dt; this.faceWant = this.face;
      W.saber = 1; W.aLx = 1.2; W.aLz = -0.5; W.eL = 0.2; W.aRx = 1.35; W.aRz = 0.2; W.eR = 0.1;
      W.chestY = 0.25; W.waistX = -0.15; W.tLz = -0.2; W.tRz = 0.2; W.tLx = 0.25; W.sLx = -0.4; W.wing = 1.5; W.glow = 2.6; W.flame = 0.7;
      this.rate = 14;
      this.m.root.updateMatrixWorld(true);
      // サーベルの 先
      this.m.j.saberTip.getWorldPosition(_b);
      if (_b.y < 70) { this._hitArea(_b.x, _b.z, 16, 0.002, 40); if (((A.n = (A.n || 0) + 1) % 3) === 0) World.crush && World.crush(_b.x, _b.z, 13); }
      // ビーム: 銃口から 前の 地面へ(主人公の 近くは 外す)
      const fx = sin(this.face), fz = -cos(this.face);
      const d = 70 + 50 * (0.5 + 0.5 * sin(t * 7));
      let ex = this.x + fx * d, ez = this.z + fz * d;
      const hd = hypot(ex - px, ez - pz);
      if (hd < 38) { ex = px + (ex - px) / (hd || 1) * 38; ez = pz + (ez - pz) / (hd || 1) * 38; }
      this.m.j.muzzle.getWorldPosition(_v);
      MechaFX.beam(0, _v.x, _v.y, _v.z, ex, 0, ez, 6 * (0.85 + 0.15 * sin(t * 60)), 0xff4a30, 1);
      if (FX.glow) FX.glow(ex, 3, ez, 26, 0xff7050, 3);
      if ((A.bT = (A.bT || 0) - dt) <= 0) {
        A.bT = 0.12;
        FX.explosion(ex + (rnd() - 0.5) * 10, ez + (rnd() - 0.5) * 10, 8 + rnd() * 5, 'fire');
        World.crush && World.crush(ex, ez, 14);
        if (FX.decal) FX.decal(ex, ez, 14, 'scorch', 50);
        this._hitArea(ex, ez, 18, 0.002, 40);
        Engine.shake(0.5);
      }
      if (!A.done.spin) { A.done.spin = true; this._act('rageSpin'); }
    } else {
      // もどる(首を かしげる)
      const k = ease(seg(t, 4.3, 4.8));
      W.headY = -0.25 * k; W.headX = -0.1 * k; W.aLz = -0.5 * k - 0.18; W.aRz = 0.5 * k + 0.16; W.eL = 0.9; W.eR = 0.9;
      if (!A.done.end) { A.done.end = true; this._act('say', this.x, this.z, { text: '…み、味方…だよね…?' }); this._act('rageEnd'); }
    }
    return t >= D;
  },

  // ---------- 必殺: 胸の 大出力ビーム ----------
  _finale(dt, t, pl) {
    const W = this.W, px = pl.pos.x, pz = pl.pos.z;
    if (t < dt * 1.5) {
      // ねらい: 大怪獣・ボス → いちばん ゾンビの多い方 → 前
      this.att = null;
      this._decide(pl);
      const A = this.att; this.att = null;
      this.fin = { tx: A.tx, tz: A.tz, ty: A.tgt.boss ? A.ty : 0, e: A.tgt.boss ? A.tgt.e : null, boss: !!A.tgt.boss };
      // ボスが いないときは 主人公と 反対の方へ(町を 奥まで なぎはらう。見下ろしでも 光線が 画面の奥へ のびて 見える)
      if (!this.fin.boss) {
        let ax = this.x - px, az = this.z - pz; const al = hypot(ax, az) || 1; ax /= al; az /= al;
        if (Engine.viewMode === 'top') { ax = ax * 0.5; az = -1; const l2 = hypot(ax, az); ax /= l2; az /= l2; }
        this.fin.tx = this.x + ax * 260; this.fin.tz = this.z + az * 260;
      }
      // 撃つ前に 少し はなれる(全身と 光線が 見えるように)
      const dx = this.x - this.fin.tx, dz = this.z - this.fin.tz, d = hypot(dx, dz) || 1;
      this.fin.sx = this.fin.tx + dx / d * max(d, 130); this.fin.sz = this.fin.tz + dz / d * max(d, 130);
      MechaCam.startFinale(this); this.red = 0;
      this._act('charge');
    }
    const F = this.fin;
    if (F.e && F.e.alive && F.e.state !== 'dead') { F.tx = F.e.x; F.tz = F.e.z; }
    // 少し さがりながら ためる
    let wx = this.x, wz = this.z;
    if (t < 1.0) { const ox = F.sx - px, oz = F.sz - pz, od = hypot(ox, oz) || 1; wx = od > LEASH ? px + ox / od * LEASH : F.sx; wz = od > LEASH ? pz + oz / od * LEASH : F.sz; }
    this._walk(dt, wx, wz, t < 1.0 ? 20 : 0);
    this.faceWant = atan2(F.tx - this.x, -(F.tz - this.z));
    const ch = ease(seg(t, 0, 0.9)), fire = t > 1.2 && t < 3.6, end = ease(seg(t, 3.5, 4.0));
    const k = ch * (1 - end);
    W.aLx = -0.55 * k + BASE.aLx * (1 - k); W.aRx = -0.55 * k + BASE.aRx * (1 - k); W.aLz = -0.95 * k - 0.18; W.aRz = 0.95 * k + 0.16; W.eL = 0.7; W.eR = 0.9 * (1 - k) + 0.6 * k;
    W.chestX = 0.28 * k - (fire ? 0.06 * sin(t * 40) : 0); W.waistX = 0.12 * k; W.headX = -0.15 * k;
    W.tLz = -0.25 * k - 0.06; W.tRz = 0.25 * k + 0.06; W.tLx = 0.35 * k; W.sLx = -0.6 * k; W.tRx = -0.25 * k; W.sRx = -0.4 * k;
    W.wing = 0.6 + 1.2 * k; W.flame = fire ? 0.9 : 0.3 * k; W.glow = 1 + 3 * ch * (1 - end);
    this.rate = 8;
    this.m.root.updateMatrixWorld(true);
    this.m.j.core.getWorldPosition(_v);
    // ためる: 光が 胸に 集まる
    if (t < 1.25) {
      if (FX.glow) FX.glow(_v.x, _v.y, _v.z, 8 + 26 * ch, 0xbff4ff, 3);
      if (FX.spark && rnd() < 0.8) for (let i = 0; i < 3; i++) { const a = rnd() * PI * 2, b = rnd() * PI, r = 60; FX.spark(_v.x + cos(a) * sin(b) * r, _v.y + cos(b) * r, _v.z + sin(a) * sin(b) * r, -cos(a) * sin(b) * r * 2.4, -cos(b) * r * 2.4, -sin(a) * sin(b) * r * 2.4, 0.4, 1.4, 0x9ff0ff, 5, 0xffffff, 3, 0.1, 0, 0, 0); }
      Engine.shake(0.3 * ch);
    }
    if (fire) {
      const u = (t - 1.2) / 2.4;
      if (!this._megaOn) { this._megaOn = true; this._act('mega'); if (Engine.bloomKick) Engine.bloomKick(0.35, 0.8); }
      // 光線の先: ボス(体の まん中)か、地面を 手前から 奥へ(少し 横に ふる)
      let ex, ey, ez;
      const fx = sin(this.face), fz = -cos(this.face), nx = -fz, nz = fx;
      if (F.boss && F.e && F.e.alive) { ex = F.tx; ey = F.ty; ez = F.tz; }
      else {
        const dist = hypot(F.tx - _v.x, F.tz - _v.z);
        const reach = 60 + (max(dist, 120) + 200 - 60) * ease(u), side = sin(u * PI * 1.5) * 60;
        ex = this.x + fx * reach + nx * side; ey = 0; ez = this.z + fz * reach + nz * side;
      }
      const fl = 0.9 + 0.1 * sin(t * 70);
      MechaFX.beam(1, _v.x, _v.y, _v.z, ex, ey, ez, 10 * fl, 0x7ef0ff, 1);
      MechaFX.beam(2, _v.x, _v.y, _v.z, ex, ey, ez, 20 * fl, 0x3a9cff, 0.22);
      if (FX.glow) { FX.glow(_v.x, _v.y, _v.z, 30, 0xffffff, 2.2); FX.glow(ex, ey + 4, ez, 45, 0xbff4ff, 2.2); }
      Engine.shake(1.1);
      if ((this._megaT = (this._megaT || 0) - dt) <= 0) {
        this._megaT = 0.09;
        for (let i = 0; i < 1; i++) FX.explosion(ex + (rnd() - 0.5) * 50, ez + (rnd() - 0.5) * 50, 14 + rnd() * 8, rnd() < 0.4 ? 'plasma' : 'fire');
        if (FX.ring && rnd() < 0.4) FX.ring(ex, ez, 6, 90, 0.5, 0xbff4ff, 4, 2);
        if (FX.decal) FX.decal(ex, ez, 40, 'scorch', 80);
        if (ey < 2) World.crush && World.crush(ex, ez, 38);
        // 光線の 通り道の 下も(主人公の 近くは 外す)
        for (let s = 0.35; s < 0.95; s += 0.2) {
          const x = _v.x + (ex - _v.x) * s, y = _v.y + (ey - _v.y) * s, z = _v.z + (ez - _v.z) * s;
          if (y < 45 && hypot(x - px, z - pz) > 25) World.crush && World.crush(x, z, 22);
        }
      }
      this._hitArea(ex, ez, 48, 0, 60);
      if (F.e && F.e.alive) this._hitBoss(F.e, 0.05, ex, ez, true);
      // 主人公の 近く以外の まわりの ボスにも
      for (const e of Zombies.list) if (e.alive && e.boss && !e.part && e !== F.e && hypot(e.x - ex, e.z - ez) < 70) this._hitBoss(e, 0.05, ex, ez, true);
    } else this._megaOn = false;
  },

  // ---------- 帰る(空へ) ----------
  _depart(dt, t) {
    const W = this.W;
    if (t < dt * 1.5) { this._act('depart'); MechaCam.startDepart(this); MechaFX.setPortal(true, this.x, this.z, 0); }
    const c = ease(seg(t, 0, 0.4)) * (1 - ease(seg(t, 0.45, 0.7)));
    W.tLx = 1.0 * c; W.sLx = -1.8 * c; W.tRx = 0.8 * c; W.sRx = -1.6 * c; W.waistX = -0.3 * c; W.aLz = -0.6; W.aRz = 0.6; W.wing = 1.6;
    W.flame = t > 0.35 ? 1.4 : 0.4; W.legFlame = t > 0.35 ? 1.3 : 0;
    if (t > 0.45) {
      const u = t - 0.45;
      this.y = 0.5 * 260 * u * u + 30 * u;
      W.tLx = 0.2; W.sLx = -0.5; W.tRx = -0.1; W.sRx = -0.3; W.headX = 0.3; W.aLx = 0.4; W.aRx = 0.4;
      if (!this._jumped) {
        this._jumped = true;
        Engine.shake(1.4);
        MechaFX.shock(this.x, this.z, 80, 0.8);
        if (FX.ring) FX.ring(this.x, this.z, 3, 80, 0.8, 0xbfe8ff, 4, 3);
        for (let i = 0; i < 8; i++) { const a = rnd() * PI * 2, s = 25 + rnd() * 30; FX.smoke(this.x, 2, this.z, 10, 2.2, 0x9a8f80, cos(a) * s, 3, sin(a) * s, 0.7); }
        this._act('liftoff');
      }
    } else this._jumped = false;
  },

  // ---------- ダメージ ----------
  // 円の中: ゾンビは 消し飛ぶ / ボスは 体力の bk の割合(大怪獣は KAIJU_K 倍)。同じ ボスには 1 回だけ
  _hitArea(x, z, r, bk, force) {
    const L = Zombies.queryCircle(x, z, r, _hits);
    if (!L.length) return 0;
    const st = ++this._stamp;
    let n = 0;
    _tmp.length = 0; for (let i = 0; i < L.length; i++) _tmp.push(L[i]);
    for (let i = 0; i < _tmp.length; i++) {
      const e = _tmp[i];
      if (!e.alive) continue;
      const dx = e.x - x, dz = e.z - z, d = hypot(dx, dz) || 1;
      if (e.boss) {
        if (!bk) continue;
        const o = e.owner || e;
        if (o._mhit === st) continue; o._mhit = st;
        this._hitBoss(o, bk, x, z);
        continue;
      }
      if (Zombies.damage(e, 1e7, { dirX: dx / d, dirZ: dz / d, force: force * (0.6 + 0.4 * rnd()), cause: 'mecha' })) n++;
    }
    _tmp.length = 0;
    return n;
  },
  _hitBoss(e, k, x, z, raw) {
    const o = e.owner || e;
    if (!o.alive || o.state === 'dead') return;
    const kk = raw ? k : k * (o.type === 'kaiju' ? KAIJU_K : 1);
    const dx = o.x - x, dz = o.z - z, d = hypot(dx, dz) || 1;
    Zombies.damage(o, max(kk * o.maxHp, 50), { dirX: dx / d, dirZ: dz / d, force: 20, cause: 'mecha', crit: true });
  },

  // ---------- 姿勢を 骨へ ----------
  _pose(dt) {
    const P = this.P, W = this.W, j = this.m.j, r = min(1, dt * this.rate);
    for (const k of CH) P[k] += (W[k] - P[k]) * r;
    // 足を 地面に つける(のびている 方の 脚の 長さで こしの高さを 決める)
    const ext = (tx, sx, tz) => (THIGH * cos(tx) + SHIN * cos(tx + sx)) * cos(tz);
    const eL = ext(P.tLx, P.sLx, P.tLz), eR = ext(P.tRx, P.sRx, P.tRz);
    const drop = max(eL, eR) - (THIGH + SHIN);
    j.hips.position.y = HIP_Y + drop + P.hipsY - 0.06 * abs(sin(this.phase)) * this.walkK;
    j.hips.rotation.set(0, P.waistY * 0.3, 0);
    j.waist.rotation.set(P.waistX, P.waistY, 0);
    j.chest.rotation.set(P.chestX, P.chestY, P.chestZ);
    j.head.rotation.set(P.headX, P.headY, 0);
    j.thighL.rotation.set(P.tLx, 0, P.tLz); j.shinL.rotation.x = P.sLx; j.footL.rotation.set(-(P.tLx + P.sLx) + P.fLx, 0, -P.tLz);
    j.thighR.rotation.set(P.tRx, 0, P.tRz); j.shinR.rotation.x = P.sRx; j.footR.rotation.set(-(P.tRx + P.sRx) + P.fRx, 0, -P.tRz);
    j.armL.rotation.set(P.aLx, P.aLy, P.aLz); j.foreL.rotation.x = P.eL; j.handL.rotation.x = P.hL;
    j.armR.rotation.set(P.aRx, P.aRy, P.aRz); j.foreR.rotation.x = P.eR; j.handR.rotation.x = P.hR;
    // 肩の装甲は うでの 動きに 少しだけ ついていく
    j.padL.rotation.set(clamp(P.aLx * 0.3, -0.3, 0.5), 0, clamp(P.aLz * 0.35, -0.4, 0.1));
    j.padR.rotation.set(clamp(P.aRx * 0.3, -0.3, 0.5), 0, clamp(P.aRz * 0.35, -0.1, 0.4));
    j.wingL.rotation.set(0.3 + 0.15 * P.wing, 0, 0.32 + 0.3 * P.wing);
    j.wingR.rotation.set(0.3 + 0.15 * P.wing, 0, -0.32 - 0.3 * P.wing);
    const sb = clamp(P.saber, 0, 1.2);
    j.saber.scale.set(max(0.001, sb), max(0.001, sb), max(0.001, sb));
    const fl = P.flame > 0.02 ? P.flame * (0.85 + 0.25 * rnd()) : 0.001;
    j.packFlame.scale.set(max(0.001, min(1.3, fl)), max(0.001, fl), max(0.001, min(1.3, fl)));
    const lf = P.legFlame > 0.02 ? P.legFlame * (0.85 + 0.25 * rnd()) : 0.001;
    j.legFlameL.scale.set(max(0.001, lf), max(0.001, lf), max(0.001, lf)); j.legFlameR.scale.copy(j.legFlameL.scale);
    this.m.glow.emissiveIntensity = 2.6 * P.glow * (0.92 + 0.08 * sin(this.T * 7));
    if (this.red > 0.001 || this._redOn) { this._redOn = this.red > 0.001; this.m.glow.emissive.copy(_cyan).lerp(_red, this.red); }
    const root = this.m.root;
    root.position.set(this.x, this.y, this.z);
    root.rotation.y = -this.face;
  },
};
