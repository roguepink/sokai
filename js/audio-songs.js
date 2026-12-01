// 音係(第7弾・音楽のリニューアル): 曲の楽譜。全部オリジナル(既存の曲のメロディは 使わない)。
// 1 曲 = 8 小節前後のループ(イントロなし。おわりが 頭に 自然に つながる)。audio-kit.js の renderSong で 音にする。
//   B = いつも鳴る部分(ドラム・ベース・和音・メロディ)/ H = もり上がり(コンボ・フィーバー・ボスの怒り)で 足す部分
// 地区 → 曲: zoneSong()。ボス・大怪獣・ロボの曲と、勝ったときの短いジングルも ここ。
import { chord } from './audio-kit.js';

// 和音の根音を 決まった音域に おさめる(base + r。r が lim 以上なら 1 オクターブ下)
const reg = (base, r, lim) => base + r - (r >= lim ? 12 : 0);
// 16分のアルペジオ(和音の音を 上下に)
function arp16(K, L, i, notes, o) {
  const pat = o.pat || [0, 1, 2, 3, 2, 1, 2, 3];
  for (let s = 0; s < 16; s += (o.every || 1)) {
    const n = notes[pat[(s / (o.every || 1)) % pat.length] % notes.length];
    K.pluck(L, K.T(i, s), n, K.st, o.v || 0.5, o.opts || { wave: 'square', bright: 3200, dark: 700, dec: 0.08, len: 0.14, echo: true });
  }
}

// ================= 町の中心(中央広場・オフィス街・下町): まっすぐなロック =================
const ROCK = {
  id: 'rock', name: '町のロック', bpm: 150, bars: 8, seed: 11,
  prog: [[0, 'm'], [8, 'M'], [10, 'M'], [7, 'M'], [0, 'm'], [8, 'M'], [5, 'm'], [7, 'M']],
  mel: ['0 - 2 4 | 7 - 6 4', '5 - 4 2 | 4 - - .', '6 - 5 6 | 8 - 6 5', '4 - - 3# | 4 - . .',
    '7 - 6 7 | 9 - 7 6', '5 - 4 5 | 7 - 4 2', '3 - 4 5 | 6 - 5 4', '4 3# 4 1 | 4 - - .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i], fill = i === 3 || i === 7;
    const bass = reg(40, r, 5), gtr = reg(52, r, 5), ar = reg(64, r, 5);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if ((s === 0 || s === 7 || s === 8 || s === 10) && !(fill && s > 11)) K.kick(B, t, s === 0 ? 1 : 0.85);
      if (s === 4 || s === 12) K.snare(B, t, 0.85);
      if (fill && s >= 13) K.snare(B, t, 0.45 + (s - 13) * 0.18);
      if (s % 2 === 0) K.hat(B, t, s % 4 === 0 ? 0.75 : 0.5, s === 14);
      if (s % 2 === 0) K.bass(B, t, bass + (s === 6 || s === 14 ? 12 : 0), K.st * 1.8, 0.9, { cut: 520 });
      if (s === 0 || s === 10) K.power(B, t, gtr, K.st * (s === 0 ? 3 : 2), 0.8);
      else if (s % 2 === 0 && s !== 2 && s !== 12) K.power(B, t, gtr, K.st, 0.6, { mute: true });
      // もり上がり
      if (s % 2 === 1) K.hat(H, t, 0.35);
      if (fill && s >= 12) K.tom(H, t, 230 - (s - 12) * 35, 0.8);
    }
    if (i === 0 || i === 4) K.crash(H, K.T(i, 0), 1);
    if (i % 2 === 1) K.crash(B, K.T(i, 0), 0.4, 1.0);
    K.mel(B, i, this.mel[i], { root: 64, scale: 'minor', inst: 'lead', v: 1.05, opts: { wave: 'sawtooth', detune: 7, cut: 2900, vib: 1, glide: true } });
    arp16(K, H, i, chord(ar, q).concat([ar + 12]).map((n) => n + 12), { v: 0.45 });
  },
};

// ================= ネオン繁華街: シンセ・エレクトロ =================
const NEON = {
  id: 'neon', name: 'ネオン・シンセ', bpm: 138, bars: 8, seed: 23,
  prog: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M'], [0, 'm'], [8, 'M'], [10, 'M'], [7, 'M']],
  mel: ['4 . 4 2 | 4 7 - 6', '5 - 4 2 | 0 - 2 .', '2 . 2 4 | 6 - 4 2', '1 - 3 4 | 6 - - .',
    '4 . 4 2 | 4 7 - 9', '7 - 5 4 | 5 - 7 .', '6 - 4 3 | 4 - 6 .', '6# - 4 1 | 4 - - .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(45, r, 3), pad = reg(57, r, 3);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s % 4 === 0) K.kick(B, t, 1, { f1: 40 });
      if (s === 4 || s === 12) K.clap(B, t, 0.9);
      if (s % 4 === 2) K.hat(B, t, 0.7, true);
      if (s % 2 === 0) K.bass(B, t, bass + (s % 4 === 2 ? 12 : 0), K.st * 1.6, 0.85, { cut: 750, q: 7 });
      if (s % 2 === 1 || s % 4 === 0) K.hat(H, t, 0.4);
    }
    // ポンプする和音(拍ごとに 息をする)
    for (let b = 0; b < 4; b++) K.pad(B, K.T(i, b * 4) + 0.04, chord(pad, q).map((n) => n + 12), K.beat * 0.8, 0.9, { a: 0.12, cut: 1800 });
    if (i === 0 || i === 4) K.crash(H, K.T(i, 0), 0.9);
    if (i === 7) K.riser(H, K.T(i, 8), K.beat * 2, 1);
    K.mel(B, i, this.mel[i], { root: 69, scale: 'minor', inst: 'lead', v: 1, opts: { wave: 'sawtooth', detune: 13, cut: 3400, vib: 0.6 } });
    arp16(K, H, i, chord(pad + 12, q).concat([pad + 24]), { v: 0.5, pat: [0, 2, 1, 3, 0, 2, 1, 3] });
  },
};

// ================= 中華街・寺町: 東洋の 太鼓と琴 =================
const EAST = {
  id: 'east', name: '東洋の太鼓', bpm: 144, bars: 8, seed: 31, verb: 0.45,
  prog: [[0, 'm'], [10, 'M'], [8, 'M'], [10, 'M'], [0, 'm'], [10, 'M'], [8, 'M'], [7, 'M']],
  mel: ['3 - 5 - | 4 3 2 3', '1 - 0 - | 1 2 3 .', '4 - 3 2 | 3 - 1 .', '2 - - - | . . 0 1',
    '3 - 5 6 | 7 - 6 5', '4 - 5 4 | 3 - 2 .', '1 - 2 3 | 4 - 3 4', '5 - 4 3 | 5 - - .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(38, r, 5), kr = reg(62, r, 5);
    const ost = [0, 7, 12, 7, 0, 7, 12, 14];
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 8) K.taiko(B, t, 1);
      if (s === 6 || s === 11) K.taiko(B, t, 0.65);
      if (s === 4 || s === 12) K.tom(B, t, 210, 0.75, 0.2);
      if (s % 4 === 2) K.kane(B, t, 0.8);
      if (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || s === 14) K.bass(B, t, bass + (s === 6 || s === 14 ? 12 : 0), K.st * 2, 0.85, { cut: 420, wave: 'triangle' });
      if (s % 2 === 0) K.koto(B, t, kr + ost[s / 2], K.st * 2, 0.7);
      // もり上がり
      if (s % 2 === 1) K.kane(H, t, 0.45);
      if ((i === 3 || i === 7) && s >= 12) K.taiko(H, t, 0.5 + (s - 12) * 0.15, 95);
      K.koto(H, t, kr + 12 + (s % 4 < 2 ? 7 : 12), K.st, 0.35);
    }
    K.pad(B, K.T(i, 0), [bass + 12, bass + 19], K.bar * 0.98, 0.7, { cut: 700 });
    if (i === 0) { K.boom(H, K.T(0, 0), 0.8); K.crash(H, K.T(0, 0), 0.6, 2.2); }
    K.mel(B, i, this.mel[i], { root: 62, scale: 'penta', inst: 'flute', v: 1.1 });
    void q;
  },
};

// ================= ウエスタン通り: 駆け足のギャロップと 口笛 =================
const WESTERN = {
  id: 'western', name: '荒野の口笛', bpm: 152, bars: 8, seed: 41, hype: 1.2,  echoT: 0.75,
  prog: [[0, 'm'], [10, 'M'], [8, 'M'], [7, 'M'], [0, 'm'], [10, 'M'], [8, 'M'], [7, 'M']],
  mel: ['4 - - 7 | 4 - 2 0', '3 - - 1 | 6b - - .', '2 - - 5 | 2 - 0 -', '1 - - 6 | 4 - 1 .',
    '7 - - 9 | 7 - 4 2', '8 - 6b - | 3 - 1 .', '9 - 7 5 | 7 - 9 .', '8 - - - | 6 - 4 -'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(45, r, 3), ch = chord(reg(57, r, 3), q);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s), g = s % 4;
      if (g === 0 || g === 2 || g === 3) K.wood(B, t, g === 0 ? 700 : g === 2 ? 950 : 820, g === 0 ? 0.9 : 0.6);   // パカラッ
      if (s === 0 || s === 8) K.kick(B, t, 0.8);
      if (s === 4 || s === 12) K.snare(B, t, 0.45, { f: 3200, dec: 0.1 });
      if (s === 0) K.bass(B, t, bass, K.st * 3, 0.95, { cut: 420 });
      if (s === 8) K.bass(B, t, bass + 7, K.st * 3, 0.85, { cut: 420 });
      if (s === 14) K.bass(B, t, bass + (i % 2 ? -1 : 2), K.st * 1.5, 0.6, { cut: 420 });
      if (s === 4 || s === 12) ch.forEach((n, k) => K.pluck(B, t + k * 0.008, n, 0.06, 0.45, { bright: 2400, dark: 600, dec: 0.06, len: 0.1 }));
      // もり上がり: トレモロのギター
      K.twang(H, t, ch[1 + (s % 2)], K.st, 0.32, { len: 0.18, echo: false });
    }
    if (i === 0 || i === 4) { K.crash(H, K.T(i, 0), 0.6); K.choir(H, K.T(i, 0), ch.map((n) => n + 12), K.bar * 1.9, 0.8); }
    if (i === 3 || i === 7) K.whip(H, K.T(i, 12), 1);
    K.twang(B, K.T(i, 0), ch[0] - 12, K.st * 4, 0.6);
    K.mel(B, i, this.mel[i], { root: 69, scale: 'harm', inst: 'whistle', v: 1.1 });
  },
};

// ================= 森・農場・公園・湖・住宅街: 民族調の 打楽器とマリンバ =================
const WILD = {
  id: 'wild', name: '森のリズム', bpm: 128, bars: 8, seed: 53, swing: 0.12,
  prog: [[0, 'm'], [10, 'M'], [0, 'm'], [5, 'M'], [0, 'm'], [10, 'M'], [3, 'M'], [5, 'M']],
  mel: ['4 - 3 4 | 2 - 0 .', '1 - 3 1 | -1 - - .', '4 - 5 6 | 7 - 6 4', '5 - - 3 | 5 - 6 .',
    '7 - 6 7 | 9 - 7 6', '4 - 3 1 | 3 - - .', '2 - 4 6 | 4 - 2 .', '3 - 5 4 | 3 - 1 .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(38, r, 8), ch = chord(reg(62, r, 8), q);
    const ost = [ch[0], ch[2], ch[0] + 12, ch[2], ch[1], ch[2], ch[0] + 12, ch[1] + 12];
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 3 || s === 11) K.tom(B, t, 100, 0.9, 0.35);
      if (s === 8) K.tom(B, t, 100, 0.75, 0.35);
      if (s === 6 || s === 14) K.tom(B, t, 150, 0.7, 0.25);
      if (s === 10) K.tom(B, t, 220, 0.6, 0.18);
      if (s === 0 || s === 8) K.kick(B, t, 0.6, { f0: 120, dec: 0.25 });
      if (s === 12) K.clap(B, t, 0.5);
      K.shaker(B, t, s % 4 === 2 ? 0.8 : 0.45);
      if (s === 0 || s === 6 || s === 8 || s === 11 || s === 14) K.bass(B, t, bass, K.st * (s === 0 ? 3 : 2), 0.85, { wave: 'triangle', cut: 650 });
      if (s % 2 === 0) K.marimba(B, t, ost[s / 2], K.st, 0.75);
      // もり上がり
      if ((i === 3 || i === 7) && s >= 12) K.tom(H, t, 260 - (s - 12) * 30, 0.7, 0.2);
      if (s % 2 === 1) K.marimba(H, t, ost[(s >> 1) % 8] + 12, K.st, 0.4);
    }
    if (i === 1 || i === 5) { K.bird(H, K.T(i, 3), 1); K.bird(H, K.T(i, 11), 0.8); }
    K.mel(B, i, this.mel[i], { root: 74, scale: 'dorian', inst: 'flute', v: 1, swing: 0.12 });
  },
};

// ================= 港・川・橋・海・空港・基地・工場: 重いグルーヴ =================
const HARBOR = {
  id: 'harbor', name: '港のグルーヴ', bpm: 112, bars: 8, seed: 67,
  prog: [[0, 'm'], [0, 'm'], [8, 'M'], [10, 'M'], [0, 'm'], [0, 'm'], [5, 'm'], [7, 'M']],
  mel: ['4 . 4 3 | 2 - 0 .', '2 . 3 4 | 6 - 4 .', '5 - 4 2 | 0 - 2 .', '1 - 3 4 | 6 - - .',
    '7 . 7 6 | 4 - 2 .', '4 . 6 7 | 9 - 7 .', '7 - 5 3 | 5 - 7 .', '8 - 6# 4 | 6# - - .'],
  riff: [[0, 0, 2], [2, 12, 1], [3, 0, 1], [5, 0, 1], [6, 'T', 2], [8, 7, 2], [10, 'T', 1], [11, 0, 2], [14, -2, 2]],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(36, r, 7), third = q === 'm' ? 3 : 4, cr = reg(60, r, 7);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 3 || s === 10) K.kick(B, t, 1, { dec: 0.4 });
      if (s === 8) K.kick(B, t, 0.75, { dec: 0.4 });
      if (s === 4 || s === 12) K.snare(B, t, 1, { tone: 180 });
      if (s % 2 === 0) K.hat(B, t, s % 4 === 2 ? 0.6 : 0.4);
      if (s === 7 || s === 15) K.snare(H, t, 0.25, { verb: false });
      if (s % 2 === 1) K.hat(H, t, 0.3);
    }
    for (const [s, n, len] of this.riff) K.bass(B, K.T(i, s), bass + (n === 'T' ? third : n), K.st * len * 0.9, 0.95, { slap: true, cut: 520 });
    K.pad(B, K.T(i, 0), chord(cr, q), K.bar * 0.95, 0.6, { wave: 'square', cut: 900 });
    for (const s of [6, 14]) K.brass(H, K.T(i, s), chord(cr + 12, q), K.st * 1.2, 0.8, { cut: 2600, open: 0.04, a: 0.01 });
    if (i === 0) K.brass(H, K.T(0, 0), [36, 43], K.bar * 0.9, 0.9, { cut: 900, a: 0.25 });   // 汽笛
    if (i === 3 || i === 7) for (let s = 12; s < 16; s++) K.tom(H, K.T(i, s), 200 - (s - 12) * 28, 0.75);
    K.mel(B, i, this.mel[i], { root: 60, scale: 'minor', inst: 'lead', v: 1.05, opts: { wave: 'sawtooth', detune: 6, cut: 1900, vib: 0.6 } });
  },
};

// ================= 墓地・崩壊地区: ダーク(鐘とオルガン、半分の速さのドラム) =================
const DARK = {
  id: 'dark', name: '夜の鐘', bpm: 136, bars: 8, seed: 79, hype: 1.1,  verb: 0.5,
  prog: [[0, 'm'], [1, 'M'], [0, 'm'], [8, 'M'], [0, 'm'], [1, 'M'], [10, 'M'], [7, 'M']],
  mel: ['4 - - - | 3 - 2 -', '1b - - - | 3 - - -', '2 - 0 - | 2 - 4 -', '5 - - - | 4 - - -',
    '7 - - - | 6 - 5 -', '4 - - - | 3 - - -', '6b - - - | 3 - 1 -', '6 - 4 - | 1 - - -'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(42, r, 6), org = reg(54, r, 6);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 10) K.kick(B, t, 1, { dec: 0.45, f1: 38 });
      if (s === 8) K.snare(B, t, 1, { tone: 170, dec: 0.25 });
      K.hat(B, t, s % 4 === 0 ? 0.45 : 0.25);
      if (s === 3 || s === 6) K.kick(H, t, 0.6, { dec: 0.3 });
      if ((i === 3 || i === 7) && s >= 12) K.tom(H, t, 120 - (s - 12) * 12, 0.8, 0.35);
    }
    K.bass(B, K.T(i, 0), bass, K.st * 6, 0.9, { cut: 300 });
    K.bass(B, K.T(i, 10), bass, K.st * 6, 0.8, { cut: 300 });
    K.organ(B, K.T(i, 0), chord(org, q), K.bar * 0.96, 0.85);
    K.choir(H, K.T(i, 0), chord(org + 12, q), K.bar * 0.96, 0.9);
    if (i === 1 || i === 5) K.anvil(H, K.T(i, 12), 0.8);
    if (i === 7) K.riser(H, K.T(i, 8), K.beat * 2, 0.8);
    K.mel(B, i, this.mel[i], { root: 78, scale: 'harm', inst: 'bell', v: 1.2 });
  },
};

// ================= 遊園地: おどけたサーカス =================
const CIRCUS = {
  id: 'circus', name: 'おどけサーカス', bpm: 168, bars: 8, seed: 89,
  prog: [[0, 'M'], [0, 'M'], [7, '7'], [7, '7'], [0, 'M'], [5, 'M'], [7, '7'], [0, 'M']],
  mel: ['4 3# 4 . | 2 1# 2 .', '0 - 2 4 | 7 - 4 .', '3 2 3 . | 1 0# 1 .', '-1 - 1 3 | 4 - - .',
    '7 - 6 7 | 9 - 7 .', '7 - 5 3 | 5 - 7 .', '8 - 6 4 | 3 - 1 .', '2 - 1 - | 0 - . .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(36, r, 7), cr = reg(60, r, 7);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 8) { K.kick(B, t, 0.7, { dec: 0.25 }); K.bass(B, t, bass + (s === 8 ? 7 : 0), K.st * 3, 1, { cut: 380 }); }
      if (s === 4 || s === 12) { K.snare(B, t, 0.55, { f: 2600, dec: 0.12 }); K.organ(B, t, chord(cr, q === '7' ? 'M' : q), K.st * 1.6, 0.8); }
      if (s % 4 === 2) K.wood(H, t, 1250, 0.4);
      if (i === 7 && s >= 8) K.snare(H, t, 0.25 + (s - 8) * 0.06, { verb: false, dec: 0.08 });
    }
    if (i === 0 || i === 4) K.crash(H, K.T(i, 0), 0.7);
    if (i === 3) K.slide(H, K.T(i, 8), K.beat * 1.4, 1, true);
    if (i === 7) K.slide(H, K.T(i, 2), K.beat * 1.2, 1, false);
    K.mel(B, i, this.mel[i], { root: 72, scale: 'major', inst: 'calliope', v: 1 });
    K.mel(H, i, this.mel[i], { root: 84, scale: 'major', inst: 'bell', v: 0.55 });
  },
};

// ================= ボス: 緊迫(フリギア・ツーバス・歪んだ刻み)。H = 怒りで 足す(警報・不協和音) =================
const BOSS = {
  id: 'boss', name: 'ボス戦', bpm: 160, bars: 8, seed: 97,
  prog: [[0, '5'], [1, '5'], [0, '5'], [10, 'm'], [0, '5'], [1, '5'], [3, 'M'], [1, 'M']],
  mel: ['7 - - - | 8 - 7 4', '8 - - - | 9 - 8 5', '7 - 4 7 | 11 - 10 8', '6 - 8 - | 10 - - -',
    '7 8 7 . | 4 5 4 .', '8 9 8 . | 5 6 5 .', '9 - 6 - | 4 - 2 -', '8 - 5 3 | 1 - - -'],
  chug: [0, 0, 12, 0, 0, 1, 0, 0, 0, 0, 12, 0, 1, 0, 0, 0],
  bar(K, i) {
    const { B, H } = K, [r] = this.prog[i];
    const bass = reg(40, r, 7), gtr = reg(52, r, 7);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 2 || s === 3 || s === 8 || s === 10 || s === 11) K.kick(B, t, s % 8 === 0 ? 1 : 0.8, { dec: 0.2 });
      if (s === 4 || s === 12) K.snare(B, t, 0.95);
      if (s % 2 === 0) K.hat(B, t, 0.55);
      K.bass(B, t, bass + this.chug[s], K.st * 0.8, 0.75, { cut: 620, dist: true });
      if (s === 0) K.power(B, t, gtr, K.st * 3, 0.85);
      else if (s % 2 === 0 && s !== 2) K.power(B, t, gtr + (s === 12 ? 1 : 0), K.st, 0.6, { mute: true });
      if (i % 2 === 1 && s >= 14) K.tom(B, t, s === 14 ? 170 : 130, 0.8);
      // 怒り
      if (s % 2 === 1) K.snare(H, t, 0.28, { verb: false, dec: 0.09 });
      if (s === 6 || s === 13) K.tom(H, t, 110, 0.8, 0.3);
    }
    if (i === 0 || i === 4) { K.crash(B, K.T(i, 0), 0.8); K.siren(H, K.T(i, 0), K.bar * 1.9, 1, 83); }
    if (i % 2 === 1) K.stab(H, K.T(i, 14), [bass + 24, bass + 25, bass + 30], 1);
    K.mel(B, i, this.mel[i], { root: 64, scale: 'phryg', inst: 'lead', v: 1.05, opts: { wave: 'sawtooth', detune: 8, cut: 2700, vib: 0.8 } });
  },
};

// ================= 大怪獣: さらに重く壮大(低い金管・ティンパニ・合唱) =================
const KAIJU = {
  id: 'kaiju', name: '大怪獣', bpm: 100, bars: 6, seed: 101, hype: 1.2,  verb: 0.55,
  prog: [[0, 'm'], [1, 'M'], [0, 'm'], [8, 'M'], [6, 'M'], [7, 'M']],
  mel: ['0 - - - | 4 - 3 2', '1b - - - | 5 - - -', '0 - 2 - | 4 - 7 -', '9 - - - | 7 - 5 -', '4b - - - | 6 - 4b -', '4 - - - | 6# - 8 -'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const low = reg(48, r, 6), tm = reg(36, r, 6);
    K.brass(B, K.T(i, 0), [low - 12, low - 5, low], K.bar * 0.96, 1.15, { cut: 1100, a: 0.12 });
    K.bass(B, K.T(i, 0), low - 24, K.bar * 0.95, 0.8, { cut: 230 });
    K.boom(B, K.T(i, 0), 0.9);
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 10) K.timp(B, t, tm, 1);
      if (s === 6) K.timp(B, t, tm + 7, 0.85);
      if (s === 0 || s === 8) K.taiko(B, t, 1, 60);
      if (s === 4 || s === 12) K.snare(B, t, 0.7, { tone: 150, dec: 0.3 });
      if (s === 12) K.anvil(B, t, 0.7);
      if (s >= 12) K.timp(H, t, tm, 0.35 + (s - 12) * 0.15);    // 連打で 盛り上げる
      if (s === 4) K.anvil(H, t, 0.6);
    }
    K.choir(H, K.T(i, 0), chord(low + 12, q), K.bar * 0.96, 1);
    if (i === 0) K.crash(H, K.T(0, 0), 0.8, 2.4);
    K.mel(B, i, this.mel[i], { root: 60, scale: 'minor', inst: 'brass', v: 1.1, opts: { cut: 1700, a: 0.05 } });
    K.mel(H, i, this.mel[i], { root: 72, scale: 'minor', inst: 'brass', v: 0.7, opts: { cut: 2400, a: 0.05 } });
  },
};

// ================= 召喚ロボ: 勇ましいヒーロー曲 + 少しの不穏(正義か悪か分からない) =================
const MECHA = {
  id: 'mecha', name: '機神の行進', bpm: 150, bars: 8, seed: 113, hype: 1.3, 
  prog: [[0, 'M'], [8, 'M'], [10, 'M'], [7, 'M'], [0, 'M'], [8, 'M'], [5, 'm'], [7, '7']],
  mel: ['-3 . 0 2 | 4 - - .', '5b - 4 5b | 7 - - .', '6b - 5b 4 | 3 - - .', '4 - 6 4 | 1 - -3 .',
    '7 - 4 7 | 9 - - .', '9b - 7 5b | 7 - - .', '7 - 5b 3 | 5b - 4 3', '4 - 6 8 | 11 - - .'],
  bar(K, i) {
    const { B, H } = K, [r, q] = this.prog[i];
    const bass = reg(38, r, 7), br = reg(62, r, 7), qq = q === '7' ? 'M' : q;
    for (let s = 0; s < 16; s++) {
      const t = K.T(i, s);
      if (s === 0 || s === 8 || s === 10) K.kick(B, t, 1);
      if (s === 4 || s === 12) K.snare(B, t, 0.95);
      if (s === 14 || s === 15) K.snare(B, t, 0.35, { verb: false });
      if (s % 2 === 0) K.hat(B, t, 0.5);
      if (s % 2 === 0) K.bass(B, t, bass + (s === 6 || s === 14 ? 12 : 0), K.st * 1.8, 0.9, { cut: 600 });
      if ((i === 3 || i === 7) && s >= 8) K.snare(H, t, 0.3 + (s - 8) * 0.07, { verb: false, dec: 0.09 });
    }
    K.brass(B, K.T(i, 0), chord(br, qq), K.st * 3, 0.9, { cut: 2400 });
    K.brass(B, K.T(i, 10), chord(br, qq), K.st * 2, 0.75, { cut: 2400 });
    // 不穏: 低い 三全音の かげ(4 小節目と 8 小節目)
    if (i === 3 || i === 7) K.pad(B, K.T(i, 0), [44, 50], K.bar * 0.95, 0.7, { cut: 600 });
    K.timp(H, K.T(i, 0), reg(38, r, 7), 0.8);
    K.choir(H, K.T(i, 0), chord(br, qq), K.bar * 0.95, 0.8);
    arp16(K, H, i, chord(br + 12, qq).concat([br + 24]), { v: 0.38, pat: [0, 1, 2, 1], opts: { wave: 'sawtooth', bright: 2600, dark: 600, dec: 0.07, len: 0.12 } });
    K.mel(B, i, this.mel[i], { root: 62, scale: 'major', inst: 'brass', v: 1.15, opts: { cut: 2800, a: 0.02, echo: true } });
  },
};

// ================= 勝ったときの 短いジングル(ループしない・約 2.4 秒) =================
const VICTORY = {
  id: 'victory', name: '勝利', bpm: 150, bars: 1, len: 2.4, loop: false, seed: 5,
  bar(K) {
    const { B } = K;
    for (let k = 0; k < 10; k++) K.snare(B, k * 0.03, 0.25 + k * 0.05, { verb: false, dec: 0.06 });
    [60, 64, 67].forEach((m, k) => K.brass(B, 0.02 + k * 0.1, [m + 12], 0.09, 0.9, { cut: 3000, a: 0.01 }));
    K.brass(B, 0.33, [60, 64, 67, 72], 1.5, 1.2, { cut: 3000, a: 0.02 });
    K.timp(B, 0.33, 48, 1); K.crash(B, 0.33, 0.9, 1.8); K.kick(B, 0.33, 1);
  },
};

export const SONGS = { rock: ROCK, neon: NEON, east: EAST, western: WESTERN, wild: WILD, harbor: HARBOR, dark: DARK, circus: CIRCUS, boss: BOSS, kaiju: KAIJU, mecha: MECHA, victory: VICTORY };

// 地区・場所 → 曲
const BY_ZONE = {
  plaza: 'rock', office: 'rock', shita: 'rock', town: 'rock',
  neon: 'neon', china: 'east', temple: 'east', ruins: 'dark', western: 'western',
  river: 'harbor', bridge: 'harbor', sea: 'harbor', harbor: 'harbor', airport: 'harbor', military: 'harbor', industrial: 'harbor',
  fun: 'circus', cemetery: 'dark',
  farm: 'wild', forest: 'wild', park: 'wild', lake: 'wild', suburb: 'wild',
};
export function zoneSong(key) { return BY_ZONE[key] || 'rock'; }
