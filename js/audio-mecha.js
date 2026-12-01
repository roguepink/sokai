// 音係(第6弾・召喚ロボの係): 巨大ロボの音。WebAudio で その場で作る(音のファイルは 使わない)。
// audio.js の 部品(A.nz = ノイズ / A.tn = 音程のある音 / A.sfx / A.verb)を 使う。最初にさわる前・消音・一時停止中は 鳴らさない。
// 音量は ひかえめ(爆発の音と 同じくらいまで)。
//   summon 召喚(光の うなり + かみなり)/ descend 降りてくる 推進器 / land 着地の 地ひびき / pose 機械の 動き + 目が光る音
//   step 足音 / rifle ビーム / saber サーベルの 起動・ふる風 / missile 発射 / stomp ふみつけ / punch パンチ
//   charge 必殺の ため / mega 胸の 大出力ビーム / liftoff 飛び去る / crush 建物が 崩れる
import { Audio } from './audio.js';
import { Events } from './events.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const GAP = { step: 0.18, crush: 0.14, missileHit: 0.07, servo: 0.2 };

function ok() { const c = Audio.ctx; return c && !Audio.muted && c.state === 'running' && Audio._state === 'play' && Audio.noise; }

// 機械の 駆動音(のこぎり波を こもらせて 高さを 動かす)
function servo(A, t, f0 = 180, f1 = 420, dur = 0.35, g = 0.08) {
  A.tn(t, { dur, gain: g, a: 0.04, wave: 'sawtooth', f0, f1, lp: 1300 });
  A.tn(t, { dur, gain: g * 0.6, a: 0.04, wave: 'square', f0: f0 * 0.5, f1: f1 * 0.5, lp: 700 });
  A.nz(t, { dur: dur * 0.8, gain: g * 0.5, type: 'bandpass', f0: 2400, f1: 1200, q: 3 });
}
// 地ひびき
function boom(A, t, k = 1) {
  A.tn(t, { dur: 1.4 * k, gain: 0.5 * Math.min(1, k), f0: 70, f1: 26 });
  A.nz(t, { dur: 1.6 * k, gain: 0.42 * Math.min(1, k), type: 'lowpass', f0: 900, f1: 70, verb: 0.5 });
  A.nz(t, { dur: 0.25, gain: 0.25 * Math.min(1, k), type: 'highpass', f0: 1800, f1: 700 });
}

const SND = {
  summon(A, t) {
    A.nz(t, { dur: 1.3, gain: 0.22, a: 0.6, type: 'bandpass', f0: 300, f1: 3200, q: 1.5, verb: 0.6 });
    for (const [i, s] of [[0, 0], [1, 7], [2, 12], [3, 19]]) A.tn(t + 0.12 * i, { dur: 1.1, gain: 0.07, a: 0.05, wave: 'triangle', f0: 392 * Math.pow(2, s / 12), verb: 0.6 });
    A.nz(t + 0.55, { dur: 1.2, gain: 0.4, a: 0.005, type: 'lowpass', f0: 3000, f1: 120, verb: 0.7 });       // かみなり
    A.tn(t + 0.55, { dur: 1.2, gain: 0.3, f0: 90, f1: 35 });
    if (A.duckMusic) A.duckMusic(0.6, 1.5);
  },
  descend(A, t) {
    A.nz(t, { dur: 1.3, gain: 0.3, a: 0.3, type: 'bandpass', f0: 500, f1: 180, q: 0.8, verb: 0.3 });
    A.nz(t, { dur: 1.3, gain: 0.16, a: 0.3, type: 'highpass', f0: 3000, f1: 1500 });
    A.tn(t, { dur: 1.3, gain: 0.16, a: 0.4, wave: 'sawtooth', f0: 60, f1: 45, lp: 300 });
  },
  land(A, t) { boom(A, t, 1.5); A.nz(t + 0.05, { dur: 2.2, gain: 0.25, type: 'lowpass', f0: 400, f1: 60, verb: 0.6 }); if (A.duckMusic) A.duckMusic(0.6, 1.5); },
  pose(A, t) {
    servo(A, t, 160, 380, 0.4, 0.09);
    A.tn(t + 0.35, { dur: 0.6, gain: 0.08, f0: 1100, f1: 2600, verb: 0.5 });      // 目が光る キュイーン
    for (const s of [-12, -5, 0, 7]) A.tn(t + 0.4, { dur: 1.6, gain: 0.05, a: 0.15, wave: 'sawtooth', f0: 220 * Math.pow(2, s / 12), lp: 1500, verb: 0.5 });
  },
  step(A, t, o) {
    const f = rnd(48, 60);
    A.tn(t, { dur: 0.6, gain: 0.3, f0: f, f1: f * 0.5 });
    A.nz(t, { dur: 0.5, gain: 0.22, type: 'lowpass', f0: 500, f1: 80, verb: 0.3 });
    servo(A, t + 0.02, 120, 200, 0.25, 0.035);
    void o;
  },
  servo(A, t) { servo(A, t, rnd(150, 200), rnd(330, 440), 0.35, 0.07); },
  rifleCharge(A, t) { A.tn(t, { dur: 0.25, gain: 0.08, a: 0.15, f0: 300, f1: 1800 }); A.nz(t, { dur: 0.25, gain: 0.06, a: 0.15, type: 'highpass', f0: 2500, f1: 6000 }); },
  rifle(A, t) {
    A.tn(t, { dur: 1.4, gain: 0.16, a: 0.01, wave: 'sawtooth', f0: 170, f1: 120, lp: 1800, verb: 0.3 });
    A.tn(t, { dur: 1.4, gain: 0.1, a: 0.01, wave: 'square', f0: 85, f1: 60, lp: 600 });
    A.nz(t, { dur: 1.4, gain: 0.2, a: 0.01, type: 'bandpass', f0: 2200, f1: 900, q: 1.2 });
    A.nz(t, { dur: 0.3, gain: 0.3, type: 'lowpass', f0: 2500, f1: 200 });
  },
  saberOn(A, t) { A.tn(t, { dur: 0.5, gain: 0.1, a: 0.08, wave: 'sawtooth', f0: 70, f1: 110, lp: 900 }); A.tn(t, { dur: 0.5, gain: 0.07, a: 0.08, f0: 220, f1: 330 }); A.nz(t, { dur: 0.2, gain: 0.1, type: 'bandpass', f0: 3000, q: 2 }); },
  saber(A, t) {
    A.nz(t, { dur: 0.5, gain: 0.32, a: 0.12, type: 'bandpass', f0: 350, f1: 1600, q: 1.2, verb: 0.3 });
    A.tn(t, { dur: 0.55, gain: 0.12, a: 0.1, wave: 'sawtooth', f0: 90, f1: 150, lp: 1200 });
    A.tn(t + 0.25, { dur: 0.4, gain: 0.1, a: 0.02, wave: 'sawtooth', f0: 150, f1: 70, lp: 900 });
  },
  missile(A, t) { for (let i = 0; i < 8; i++) { A.nz(t + i * 0.14, { dur: 0.35, gain: 0.13, a: 0.01, type: 'bandpass', f0: 900, f1: 2600, q: 1 }); A.tn(t + i * 0.14, { dur: 0.3, gain: 0.03, f0: 1400, f1: 700 }); } servo(A, t, 200, 300, 0.3, 0.05); },
  missileHit() { if (Audio.explosion) Audio.explosion(7); },
  stompLift(A, t) { servo(A, t, 140, 320, 0.5, 0.08); A.nz(t, { dur: 0.5, gain: 0.08, a: 0.2, type: 'bandpass', f0: 600, f1: 300 }); },
  stomp(A, t) { boom(A, t, 1.2); },
  punchWind(A, t) { servo(A, t, 160, 360, 0.5, 0.08); A.nz(t + 0.4, { dur: 0.35, gain: 0.18, a: 0.1, type: 'bandpass', f0: 400, f1: 1200 }); },
  punch(A, t) { boom(A, t, 1.0); A.tn(t, { dur: 0.4, gain: 0.12, wave: 'square', f0: 320, f1: 180, lp: 2000, verb: 0.4 }); A.tn(t, { dur: 0.6, gain: 0.08, wave: 'triangle', f0: 640, f1: 600, verb: 0.5 }); },
  charge(A, t) {
    A.tn(t, { dur: 1.25, gain: 0.12, a: 1.0, f0: 90, f1: 1300 });
    A.tn(t, { dur: 1.25, gain: 0.06, a: 1.0, wave: 'sawtooth', f0: 45, f1: 650, lp: 2000 });
    A.nz(t, { dur: 1.2, gain: 0.12, a: 0.9, type: 'bandpass', f0: 400, f1: 4000, q: 2 });
    if (A.duckMusic) A.duckMusic(0.6, 1.5);
  },
  mega(A, t) {
    for (const d of [-9, 9]) A.tn(t, { dur: 2.4, gain: 0.12, a: 0.02, wave: 'sawtooth', f0: 55, f1: 50, lp: 900, detune: d, verb: 0.4 });
    A.tn(t, { dur: 2.4, gain: 0.1, a: 0.02, wave: 'square', f0: 110, f1: 92, lp: 1400 });
    A.nz(t, { dur: 2.4, gain: 0.3, a: 0.02, type: 'bandpass', f0: 1500, f1: 600, q: 0.9, verb: 0.4 });
    boom(A, t, 1.3);
  },
  depart(A, t) { servo(A, t, 140, 260, 0.4, 0.07); },
  liftoff(A, t) {
    A.nz(t, { dur: 2.0, gain: 0.34, a: 0.05, type: 'bandpass', f0: 200, f1: 1400, q: 0.7, verb: 0.4 });
    A.nz(t, { dur: 2.0, gain: 0.12, a: 0.3, type: 'highpass', f0: 2000, f1: 5000 });
    boom(A, t, 0.9);
  },
  // 第7弾
  kick(A, t) { A.nz(t - 0.05, { dur: 0.35, gain: 0.2, a: 0.1, type: 'bandpass', f0: 300, f1: 1400, q: 1 }); boom(A, t, 1.1); },
  smash(A, t) { boom(A, t, 1.5); A.nz(t + 0.08, { dur: 1.8, gain: 0.2, type: 'lowpass', f0: 600, f1: 60, verb: 0.6 }); },
  march(A, t) {
    servo(A, t, 120, 380, 0.6, 0.09);
    A.tn(t + 0.1, { dur: 0.9, gain: 0.09, a: 0.05, wave: 'sawtooth', f0: 110, f1: 165, lp: 1400, verb: 0.4 });
    A.nz(t + 0.1, { dur: 1.2, gain: 0.18, a: 0.2, type: 'bandpass', f0: 250, f1: 900, q: 0.8 });
  },
  rageLook(A, t) {
    // 目が 赤く光る: 低い うなり + きしむ音
    A.tn(t, { dur: 1.0, gain: 0.08, a: 0.3, wave: 'sawtooth', f0: 55, f1: 48, lp: 500 });
    A.tn(t + 0.2, { dur: 0.7, gain: 0.06, f0: 1900, f1: 900, verb: 0.5 });
    servo(A, t + 0.1, 90, 140, 0.6, 0.05);
  },
  rage(A, t) {
    // ほえる: 金属の 咆哮(のこぎり波を 重ねて 下げる)
    for (const d of [-14, 0, 13]) A.tn(t, { dur: 1.3, gain: 0.1, a: 0.03, wave: 'sawtooth', f0: 210, f1: 70, lp: 2200, detune: d, verb: 0.6 });
    A.tn(t, { dur: 1.3, gain: 0.08, a: 0.03, wave: 'square', f0: 105, f1: 40, lp: 900 });
    A.nz(t, { dur: 1.4, gain: 0.26, a: 0.02, type: 'bandpass', f0: 900, f1: 300, q: 0.9, verb: 0.6 });
    boom(A, t, 0.8);
    if (A.duckMusic) A.duckMusic(0.6, 1.5);
  },
  rageSpin(A, t) {
    for (let i = 0; i < 5; i++) A.nz(t + i * 0.5, { dur: 0.45, gain: 0.16, a: 0.1, type: 'bandpass', f0: 400, f1: 1500, q: 1.1 });
    A.tn(t, { dur: 2.6, gain: 0.08, a: 0.05, wave: 'sawtooth', f0: 140, f1: 110, lp: 1500 });
  },
  rageEnd(A, t) { servo(A, t, 220, 160, 0.5, 0.06); A.tn(t + 0.2, { dur: 0.5, gain: 0.05, f0: 900, f1: 1300, verb: 0.4 }); },
  crush(A, t, o) {
    const k = Math.min(1, 0.4 + ((o && o.n) || 1) * 0.15);
    A.nz(t, { dur: 1.2, gain: 0.26 * k, a: 0.02, type: 'lowpass', f0: 420, f1: 60, verb: 0.4 });
    for (let i = 0; i < 4; i++) A.nz(t + rnd(0, 0.5), { dur: 0.12, gain: 0.07 * k, type: 'highpass', f0: rnd(1500, 3500) });
  },
};

export const MechaAudio = {
  _last: {},
  init() {
    Events.on('mechaAct', (a) => {
      if (!a) return;
      const k = a.act;
      if (k === 'rifleStart' || k === 'saberStart' || k === 'missileStart' || k === 'punchStart' || k === 'smashStart' || k === 'kickStart') this.play('servo');
      else if (SND[k]) this.play(k, a);
    });
    Events.on('mechaCrush', (c) => this.play('crush', c));
  },
  play(name, o) {
    if (!ok()) return;
    const A = Audio, t = A.ctx.currentTime;
    const g = GAP[name] || 0.05;
    if (t - (this._last[name] || -9) < g) return;
    this._last[name] = t;
    try { SND[name](A, t, o); } catch (e) { /* 音で止めない */ }
  },
};
