// 音係(第7弾・音楽のリニューアル): 曲の「1 ループぶん」を OfflineAudioContext で 前もって作る道具と、楽器。
//  - 作った曲は 2ch の AudioBuffer: ch0 = いつも鳴る部分(ドラム・ベース・和音・メロディ)/ ch1 = もり上がりで足す部分(アルペジオ・飾り)
//  - 作る間は 1 小節ごとに 休む(メインの処理を 止めない)。音にする計算は ブラウザの 別の場所で 進む
//  - 22050〜24000Hz・ループは 8〜16 秒。おわりの 響き(こだま・リバーブ)は 頭に 重ねて 自然に つながるようにする
//  - 画像・音のファイルは 使わない。全部 オシレーターと ノイズで 作る
export const SR = 24000;
const TAIL = 2.0;                 // おわりの 響きの長さ(頭に重ねる)
const TARGET_RMS = 0.095;         // 曲ごとの 音の大きさを そろえる(いつもの部分 + もり上がり半分)

export function offlineOK() { return !!(window.OfflineAudioContext || window.webkitOfflineAudioContext); }

// くり返しても同じになる 乱数
function seeded(s) { return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// 音階(半音の数)
export const SCALE = {
  minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10],
  phryg: [0, 1, 3, 5, 7, 8, 10], harm: [0, 2, 3, 5, 7, 8, 11], penta: [0, 3, 5, 7, 10], mixo: [0, 2, 4, 5, 7, 9, 10],
};
// 和音: 'm' 短 / 'M' 長 / '7' 属七 / 'd' 減 / '5' 根音と5度
export function chord(root, q = 'M') {
  if (q === 'm') return [root, root + 3, root + 7];
  if (q === '7') return [root, root + 4, root + 7, root + 10];
  if (q === 'd') return [root, root + 3, root + 6];
  if (q === '5') return [root, root + 7, root + 12];
  return [root, root + 4, root + 7];
}

// ---------- 楽器のセット(1 回の「作る」ごとに 1 つ) ----------
function makeKit(ctx, def) {
  const rnd = seeded(def.seed || 7);
  const beat = 60 / def.bpm, bar = beat * 4, st = beat / 4, swing = def.swing || 0;
  // ノイズ(このときだけ使う)
  const nb = ctx.createBuffer(1, SR, SR), nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;
  // ひびき(短い リバーブ)
  const ib = ctx.createBuffer(1, Math.floor(SR * 1.3), SR), id = ib.getChannelData(0);
  for (let i = 0; i < id.length; i++) id[i] = (rnd() * 2 - 1) * Math.pow(1 - i / id.length, 2.6);
  const tanh = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; tanh[i] = Math.tanh(x * 4); }
  const merger = ctx.createChannelMerger(2); merger.connect(ctx.destination);

  function layer(ch) {
    const out = ctx.createGain(); out.connect(merger, 0, ch);
    if (ch === 1) out.gain.value = def.hype || 1.7;          // もり上がりの部分は 少し大きめに
    const verb = ctx.createGain(); verb.gain.value = 0.32;
    const cv = ctx.createConvolver(); cv.normalize = true; cv.buffer = ib;
    const vw = ctx.createGain(); vw.gain.value = (def.verb != null ? def.verb : 0.35);
    verb.connect(cv).connect(vw).connect(out);
    const echo = ctx.createGain(); echo.gain.value = 0.3;
    const dl = ctx.createDelay(2); dl.delayTime.value = def.echoT ? def.echoT * beat : beat * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2400;
    echo.connect(dl); dl.connect(dlp).connect(fb).connect(dl); dlp.connect(out);
    const dist = ctx.createWaveShaper(); dist.curve = tanh;
    const dlp2 = ctx.createBiquadFilter(); dlp2.type = 'lowpass'; dlp2.frequency.value = 3400;
    const dg = ctx.createGain(); dg.gain.value = 0.42;
    dist.connect(dlp2).connect(dg).connect(out);
    const hats = ctx.createBiquadFilter(); hats.type = 'highpass'; hats.frequency.value = 7000; hats.connect(out);
    const cym = ctx.createBiquadFilter(); cym.type = 'highpass'; cym.frequency.value = 4200; cym.connect(out); cym.connect(verb);
    const shk = ctx.createBiquadFilter(); shk.type = 'bandpass'; shk.frequency.value = 6500; shk.Q.value = 0.9; shk.connect(out);
    return { out, verb, echo, dist, hats, cym, shk };
  }

  const osc = (type, f, t) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); return o; };
  const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q = 0.8) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const noise = (t, dur) => { const s = ctx.createBufferSource(); s.buffer = nb; s.start(t, rnd() * 0.6); s.stop(t + dur + 0.05); return s; };
  // 打楽器の音量の形(すぐ上がって 消える)
  const perc = (g, t, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dec); };
  // のばす音の形(a で上がり、dur のあと rel で消える)
  const adsr = (g, t, a, peak, dur, rel, sus = 0.8) => {
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a);
    if (sus < 1) g.gain.setTargetAtTime(peak * sus, t + a, 0.12);
    g.gain.setTargetAtTime(0, t + Math.max(a, dur), rel / 3);
  };
  const end = (o, t) => { o.start(t); o.stop(t + 0.05); };
  void end;

  const K = {
    ctx, def, rnd, beat, bar, st, B: layer(0), H: layer(1),
    // bar 番目の 小節の step 番目(16分)の時刻。裏の 16分は swing だけ 遅らせる
    T(b, s) { return b * bar + s * st + (s % 2 ? swing * st : 0); },

    // ---- 打楽器 ----
    kick(L, t, v = 1, o = {}) {
      const f0 = o.f0 || 160, f1 = o.f1 || 44, dec = o.dec || 0.32;
      const k = osc('sine', f0, t); k.frequency.exponentialRampToValueAtTime(f1, t + 0.11);
      const g = gain(); perc(g, t, 0.95 * v, dec); k.connect(g).connect(L.out); k.start(t); k.stop(t + dec + 0.05);
      const c = osc('square', 900, t), cg = gain(); perc(cg, t, 0.05 * v, 0.012); c.connect(cg).connect(L.out); c.start(t); c.stop(t + 0.03);
    },
    snare(L, t, v = 1, o = {}) {
      const n = noise(t, 0.22), f = filt('bandpass', o.f || 1900, 0.7), g = gain(); perc(g, t, 0.5 * v, o.dec || 0.17);
      n.connect(f).connect(g); g.connect(L.out); if (o.verb !== false) g.connect(L.verb);
      const b = osc('triangle', o.tone || 210, t); b.frequency.exponentialRampToValueAtTime((o.tone || 210) * 0.7, t + 0.06);
      const bg = gain(); perc(bg, t, 0.32 * v, 0.09); b.connect(bg).connect(L.out); b.start(t); b.stop(t + 0.12);
    },
    clap(L, t, v = 1) {
      const n = noise(t, 0.25), f = filt('bandpass', 1150, 1.1), g = gain();
      const p = 0.5 * v; g.gain.setValueAtTime(0.0001, t);
      for (const d of [0, 0.011, 0.022]) { g.gain.setValueAtTime(p, t + d); g.gain.exponentialRampToValueAtTime(p * 0.15, t + d + 0.009); }
      g.gain.setValueAtTime(p, t + 0.031); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      n.connect(f).connect(g); g.connect(L.out); g.connect(L.verb);
    },
    hat(L, t, v = 1, open = false) { const n = noise(t, open ? 0.2 : 0.06), g = gain(); perc(g, t, 0.24 * v, open ? 0.16 : 0.035); n.connect(g).connect(L.hats); },
    shaker(L, t, v = 1) {
      const n = noise(t, 0.09), g = gain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2 * v, t + 0.014); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
      n.connect(g).connect(L.shk);
    },
    crash(L, t, v = 1, dur = 1.6) { const n = noise(t, dur), g = gain(); perc(g, t, 0.2 * v, dur); n.connect(g).connect(L.cym); },
    ride(L, t, v = 1) {
      const n = noise(t, 0.3), g = gain(); perc(g, t, 0.09 * v, 0.28); n.connect(g).connect(L.cym);
      const b = osc('square', 3300, t), bf = filt('bandpass', 5200, 6), bg = gain(); perc(bg, t, 0.03 * v, 0.2); b.connect(bf).connect(bg).connect(L.out); b.start(t); b.stop(t + 0.25);
    },
    tom(L, t, f = 140, v = 1, dec = 0.26) {
      const o = osc('sine', f, t); o.frequency.exponentialRampToValueAtTime(f * 0.58, t + dec * 0.7);
      const g = gain(); perc(g, t, 0.62 * v, dec); o.connect(g); g.connect(L.out); g.connect(L.verb); o.start(t); o.stop(t + dec + 0.05);
    },
    taiko(L, t, v = 1, f = 72) {
      K.tom(L, t, f, v * 1.1, 0.75);
      const n = noise(t, 0.12), lp = filt('lowpass', 420), g = gain(); perc(g, t, 0.45 * v, 0.11); n.connect(lp).connect(g); g.connect(L.out); g.connect(L.verb);
    },
    timp(L, t, m, v = 1) {
      const f = hz(m), o = osc('sine', f * 1.02, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.25);
      const g = gain(); perc(g, t, 0.75 * v, 1.4); o.connect(g); g.connect(L.out); g.connect(L.verb); o.start(t); o.stop(t + 1.45);
      const o2 = osc('sine', f * 1.5, t), g2 = gain(); perc(g2, t, 0.22 * v, 0.6); o2.connect(g2).connect(L.out); o2.start(t); o2.stop(t + 0.65);
      const n = noise(t, 0.1), lp = filt('lowpass', 600), g3 = gain(); perc(g3, t, 0.3 * v, 0.08); n.connect(lp).connect(g3).connect(L.out);
    },
    wood(L, t, f = 900, v = 1) { const o = osc('triangle', f, t), g = gain(); perc(g, t, 0.34 * v, 0.055); o.connect(g).connect(L.out); o.start(t); o.stop(t + 0.08); },
    kane(L, t, v = 1) { const o = osc('square', 1760, t), f = filt('bandpass', 2600, 5), g = gain(); perc(g, t, 0.22 * v, 0.09); o.connect(f).connect(g); g.connect(L.out); g.connect(L.verb); o.start(t); o.stop(t + 0.12); },
    anvil(L, t, v = 1) {
      [[1, 1, 0.7], [1.48, 0.6, 0.45], [2.31, 0.4, 0.3], [3.72, 0.25, 0.18]].forEach(([k, a, d]) => {
        const o = osc('sine', 760 * k, t), g = gain(); perc(g, t, 0.11 * a * v, d); o.connect(g); g.connect(L.out); g.connect(L.verb); o.start(t); o.stop(t + d + 0.05);
      });
    },
    whip(L, t, v = 1) { const n = noise(t, 0.1), f = filt('highpass', 2200), g = gain(); perc(g, t, 0.5 * v, 0.07); n.connect(f).connect(g); g.connect(L.out); g.connect(L.verb); },
    riser(L, t, dur, v = 1) {
      const n = noise(t, dur), f = filt('bandpass', 300, 2.5), g = gain();
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(5200, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3 * v, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
      n.connect(f).connect(g).connect(L.out);
    },
    boom(L, t, v = 1) { const o = osc('sine', 62, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.2); const g = gain(); perc(g, t, 0.7 * v, 1.4); o.connect(g).connect(L.out); o.start(t); o.stop(t + 1.45); },
    bird(L, t, v = 1) {
      for (const d of [0, 0.09]) {
        const o = osc('sine', 2600, t + d); o.frequency.linearRampToValueAtTime(3900, t + d + 0.04); o.frequency.linearRampToValueAtTime(2700, t + d + 0.07);
        const g = gain(); perc(g, t + d, 0.06 * v, 0.08); o.connect(g); g.connect(L.out); g.connect(L.verb); o.start(t + d); o.stop(t + d + 0.1);
      }
    },
    slide(L, t, dur, v = 1, up = true) {
      const o = osc('sine', up ? 500 : 1700, t); o.frequency.exponentialRampToValueAtTime(up ? 1700 : 500, t + dur);
      const g = gain(); adsr(g, t, 0.03, 0.09 * v, dur, 0.05, 1); o.connect(g); g.connect(L.out); g.connect(L.echo); o.start(t); o.stop(t + dur + 0.1);
    },
    siren(L, t, dur, v = 1, m = 84) {
      const o = osc('square', hz(m), t), f = filt('lowpass', 2000), g = gain();
      for (let x = 0; x < dur; x += 0.25) o.frequency.setValueAtTime(hz(m + ((x / 0.25) % 2 ? -5 : 0)), t + x);
      adsr(g, t, 0.02, 0.06 * v, dur, 0.05, 1); o.connect(f).connect(g); g.connect(L.out); g.connect(L.echo); o.start(t); o.stop(t + dur + 0.1);
    },

    // ---- 音程のある楽器(m = MIDI の番号)----
    bass(L, t, m, dur, v = 1, o = {}) {
      const f = hz(m), a = osc(o.wave || 'sawtooth', f, t), b = osc('square', f / 2, t), sg = gain(0.45);
      const cut = o.cut || 480, lp = filt('lowpass', cut, o.q || 5);
      lp.frequency.setValueAtTime(cut * (o.slap ? 6 : 2.6), t); lp.frequency.exponentialRampToValueAtTime(cut, t + (o.slap ? 0.14 : 0.08));
      const g = gain(); adsr(g, t, 0.004, 0.42 * v, dur * 0.92, 0.06, 0.75);
      a.connect(lp); b.connect(sg).connect(lp); lp.connect(g).connect(o.dist ? L.dist : L.out);
      const e = t + dur + 0.12; a.start(t); b.start(t); a.stop(e); b.stop(e);
    },
    // 弦をはじく音(ギター・琴・バンジョー)。bend = 少し上から すべり落ちる
    pluck(L, t, m, dur, v = 1, o = {}) {
      const f = hz(m), a = osc(o.wave || 'sawtooth', f * Math.pow(2, (o.bend || 0) / 12), t);
      if (o.bend) a.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      const lp = filt('lowpass', o.bright || 3200, 1.2); lp.frequency.exponentialRampToValueAtTime(o.dark || 520, t + (o.dec || 0.25));
      const len = o.len || Math.max(0.3, dur * 1.3), g = gain(); perc(g, t, 0.3 * v, len);
      a.connect(lp).connect(g); g.connect(L.out); if (o.echo) g.connect(L.echo); if (o.verb) g.connect(L.verb);
      a.start(t); a.stop(t + len + 0.05);
    },
    koto(L, t, m, dur, v = 1) { K.pluck(L, t, m, dur, v * 1.1, { wave: 'sawtooth', bright: 5200, dark: 700, dec: 0.32, len: 0.95, bend: 0.25, verb: true }); },
    twang(L, t, m, dur, v = 1, o = {}) { K.pluck(L, t, m, dur, v, Object.assign({ wave: 'sawtooth', bright: 2600, dark: 900, dec: 0.4, len: 0.7, bend: -0.5, echo: true }, o)); },
    marimba(L, t, m, dur, v = 1) {
      const f = hz(m), a = osc('sine', f, t), g = gain(); perc(g, t, 0.42 * v, 0.5); a.connect(g); g.connect(L.out); g.connect(L.verb); a.start(t); a.stop(t + 0.55);
      const b = osc('sine', f * 4, t), g2 = gain(); perc(g2, t, 0.1 * v, 0.06); b.connect(g2).connect(L.out); b.start(t); b.stop(t + 0.08);
    },
    bell(L, t, m, dur, v = 1) {
      const f = hz(m);
      [[1, 1, 2.0], [2, 0.45, 1.2], [2.76, 0.32, 0.8], [5.4, 0.16, 0.35]].forEach(([k, a, d]) => {
        const o = osc('sine', f * k, t), g = gain(); perc(g, t, 0.16 * a * v, d); o.connect(g); g.connect(L.out); g.connect(L.verb); o.start(t); o.stop(t + d + 0.05);
      });
    },
    // のばすメロディ(矩形波・のこぎり波)。vib = ビブラート、glide = 下から すべり上がる、detune = 2 つ重ねて 太く
    lead(L, t, m, dur, v = 1, o = {}) {
      const f = hz(m), w = o.wave || 'square', lp = filt('lowpass', o.cut || 2600, 1);
      const oscs = o.detune ? [osc(w, f, t), osc(w, f, t)] : [osc(w, f, t)];
      if (o.detune) { oscs[0].detune.value = -o.detune; oscs[1].detune.value = o.detune; }
      if (o.glide) for (const x of oscs) { x.frequency.setValueAtTime(f * 0.94, t); x.frequency.exponentialRampToValueAtTime(f, t + 0.06); }
      let lfo = null;
      if (o.vib) {
        lfo = osc('sine', o.vibHz || 5.6, t); const lg = gain(0);
        lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.007 * o.vib, t + Math.min(0.4, dur * 0.7));
        lfo.connect(lg); for (const x of oscs) lg.connect(x.frequency);
      }
      const g = gain(); adsr(g, t, o.a || 0.012, (o.peak || 0.24) * v / Math.sqrt(oscs.length), dur, o.rel || 0.09, o.sus != null ? o.sus : 0.8);
      for (const x of oscs) x.connect(o.cut === 0 ? g : lp);
      if (o.cut !== 0) lp.connect(g);
      g.connect(L.out); if (o.echo !== false) g.connect(L.echo); if (o.verb) g.connect(L.verb);
      const e = t + dur + (o.rel || 0.09) + 0.1;
      for (const x of oscs) { x.start(t); x.stop(e); }
      if (lfo) { lfo.start(t); lfo.stop(e); }
    },
    whistle(L, t, m, dur, v = 1) { K.lead(L, t, m, dur, v * 1.05, { wave: 'sine', cut: 0, vib: 1.5, vibHz: 5.2, glide: true, a: 0.04, sus: 0.9, verb: true }); },
    flute(L, t, m, dur, v = 1) {
      K.lead(L, t, m, dur, v * 1.1, { wave: 'triangle', cut: 0, vib: 1.1, vibHz: 5, a: 0.05, sus: 0.85, verb: true });
      const n = noise(t, 0.12), f = filt('bandpass', hz(m) * 2, 3), g = gain(); perc(g, t, 0.07 * v, 0.1); n.connect(f).connect(g).connect(L.out);
    },
    calliope(L, t, m, dur, v = 1) { K.lead(L, t, m, dur, v, { wave: 'square', cut: 2400, vib: 2.4, vibHz: 7.5, a: 0.008, sus: 0.85, peak: 0.2 }); K.lead(L, t, m + 12, dur, v * 0.45, { wave: 'sine', cut: 0, echo: false }); },
    // 金管(のこぎり波を ずらして 重ね、あける)
    brass(L, t, ms, dur, v = 1, o = {}) {
      ms = Array.isArray(ms) ? ms : [ms];
      const cut = o.cut || 2200, lp = filt('lowpass', cut * 0.25, 1.4);
      lp.frequency.setValueAtTime(cut * 0.25, t); lp.frequency.exponentialRampToValueAtTime(cut, t + (o.open || 0.09)); lp.frequency.setTargetAtTime(cut * 0.65, t + 0.15, 0.2);
      const g = gain(); adsr(g, t, o.a || 0.03, (o.peak || 0.2) * v / Math.sqrt(ms.length), dur, o.rel || 0.12, 0.85);
      lp.connect(g); g.connect(L.out); g.connect(L.verb); if (o.echo) g.connect(L.echo);
      const e = t + dur + (o.rel || 0.12) + 0.1;
      for (const m of ms) for (const d of [-8, 8]) { const x = osc('sawtooth', hz(m), t); x.detune.value = d; x.connect(lp); x.start(t); x.stop(e); }
    },
    pad(L, t, ms, dur, v = 1, o = {}) {
      const lp = filt('lowpass', o.cut || 1000, 0.7), g = gain(), pk = (o.peak || 0.09) * v / Math.sqrt(ms.length);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, t + Math.min(o.a || 0.5, dur * 0.4));
      g.gain.setValueAtTime(pk, t + dur * 0.85); g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
      lp.connect(g); g.connect(L.out); g.connect(L.verb);
      for (const m of ms) for (const d of [-9, 9]) { const x = osc(o.wave || 'sawtooth', hz(m), t); x.detune.value = d; x.connect(lp); x.start(t); x.stop(t + dur + 0.3); }
    },
    organ(L, t, ms, dur, v = 1) {
      const g = gain(); adsr(g, t, 0.01, 0.15 * v / Math.sqrt(ms.length), dur, 0.06, 0.95); g.connect(L.out); g.connect(L.verb);
      for (const m of ms) {
        const a = osc('triangle', hz(m), t), b = osc('sine', hz(m) * 2, t), bg = gain(0.5);
        a.connect(g); b.connect(bg).connect(g); a.start(t); b.start(t); a.stop(t + dur + 0.1); b.stop(t + dur + 0.1);
      }
    },
    choir(L, t, ms, dur, v = 1) {
      const f1 = filt('bandpass', 760, 2.2), f2 = filt('bandpass', 1220, 3), g = gain(), pk = 0.5 * v / Math.sqrt(ms.length);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, t + Math.min(0.6, dur * 0.4)); g.gain.setValueAtTime(pk, t + dur * 0.85); g.gain.linearRampToValueAtTime(0, t + dur + 0.3);
      f1.connect(g); f2.connect(g); g.connect(L.out); g.connect(L.verb);
      for (const m of ms) for (const d of [-11, 11]) { const x = osc('sawtooth', hz(m), t); x.detune.value = d; x.connect(f1); x.connect(f2); x.start(t); x.stop(t + dur + 0.35); }
    },
    // 歪んだギターの和音(根音・5度・オクターブ)。mute = ミュート(短く こもった刻み)
    power(L, t, m, dur, v = 1, o = {}) {
      const g = gain(); adsr(g, t, 0.003, 0.2 * v, dur * (o.mute ? 0.6 : 0.95), o.mute ? 0.03 : 0.08, o.mute ? 0.6 : 0.9);
      let node = g;
      if (o.mute) { const lp = filt('lowpass', 1100, 0.7); g.connect(lp); node = lp; }
      node.connect(L.dist);
      for (const k of [0, 7, 12]) { const x = osc('sawtooth', hz(m + k), t); x.detune.value = k ? 4 : -4; x.connect(g); x.start(t); x.stop(t + dur + 0.12); }
    },
    stab(L, t, ms, v = 1, o = {}) {
      const lp = filt('lowpass', 3400, 1.2); lp.frequency.exponentialRampToValueAtTime(900, t + 0.11);
      const g = gain(); perc(g, t, 0.13 * v / Math.sqrt(ms.length) * 1.6, o.dec || 0.14);
      lp.connect(g); g.connect(L.out); g.connect(L.echo);
      for (const m of ms) for (const d of [-9, 9]) { const x = osc('sawtooth', hz(m), t); x.detune.value = d; x.connect(lp); x.start(t); x.stop(t + (o.dec || 0.14) + 0.05); }
    },

    // メロディを 文字で書く: 小節 b に、トークン(空白で区切る)を 等しい長さで並べる
    //   数字 = 音階の何番目(0 = 主音。7 で 1 オクターブ上。-1 で下)/ # b = 半音 上げ下げ / '-' = 前の音をのばす / '.' = 休み / '|' は 見やすさだけ
    mel(L, b, str, o) {
      const tk = str.split(/\s+/).filter((x) => x && x !== '|');
      const sc = SCALE[o.scale || 'minor'], n = sc.length, step = bar / tk.length, notes = [];
      for (let i = 0; i < tk.length; i++) {
        const x = tk[i];
        if (x === '-') { if (notes.length) notes[notes.length - 1].len++; continue; }
        if (x === '.') { notes.push(null); continue; }
        const mm = /^(-?\d+)([#b]?)$/.exec(x); if (!mm) { notes.push(null); continue; }
        const d = +mm[1], semi = sc[((d % n) + n) % n] + 12 * Math.floor(d / n) + (mm[2] === '#' ? 1 : mm[2] === 'b' ? -1 : 0);
        notes.push({ i, m: o.root + semi, len: 1 });
      }
      const inst = K[o.inst || 'lead'];
      for (const nt of notes) {
        if (!nt) continue;
        const t = b * bar + nt.i * step + (o.swing && nt.i % 2 ? o.swing * step : 0);
        inst(L, t, nt.m, nt.len * step * (o.legato || 0.92), o.v || 1, o.opts || {});
      }
    },
  };
  return K;
}

// OfflineAudioContext の「作る」(古い Safari は promise を返さない)
function renderCtx(ctx) {
  return new Promise((res, rej) => {
    ctx.oncomplete = (e) => res(e.renderedBuffer);
    try { const p = ctx.startRendering(); if (p && p.then) p.then(res, rej); } catch (e) { rej(e); }
  });
}

const nap = () => new Promise((r) => setTimeout(r, 0));

// 曲(def)を 1 ループぶん 作る。返り値: { buffer, loopLen, bar, beat, bytes, buildMs, renderMs, postMs, stats }
export async function renderSong(def) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const beat = 60 / def.bpm, bar = beat * 4, loop = def.loop !== false;
  const loopLen = def.len || bar * def.bars;
  const frames = Math.ceil((loopLen + TAIL) * SR);
  const ctx = new OAC(2, frames, SR);
  const K = makeKit(ctx, def);
  let buildMs = 0;
  if (def.setup) { const a = performance.now(); def.setup(K); buildMs += performance.now() - a; }
  const nb = def.bars || 1;
  for (let i = 0; i < nb; i++) {
    const a = performance.now(); def.bar(K, i); buildMs += performance.now() - a;
    await nap();                                   // 1 小節ごとに 休む(絵を止めない)
  }
  const r0 = performance.now();
  const buf = await renderCtx(ctx);
  const renderMs = performance.now() - r0;
  // 仕上げ: おわりの響きを 頭に重ねる → 音の大きさをそろえる → 数字を調べる
  const p0 = performance.now(); let postBusy = 0;
  const b = buf.getChannelData(0), h = buf.getChannelData(1);
  const loopN = Math.floor(loopLen * SR), tailN = buf.length - loopN;
  if (loop) for (let i = 0; i < tailN; i++) { b[i] += b[loopN + i]; h[i] += h[loopN + i]; }
  await nap();
  const N = loop ? loopN : buf.length;
  let sMix = 0, sB = 0, sH = 0, peak = 0;
  for (let i = 0; i < N; i++) {
    const x = b[i], y = h[i], mix = x + 0.5 * y, full = x + y;
    sMix += mix * mix; sB += x * x; sH += y * y;
    const a = full < 0 ? -full : full; if (a > peak) peak = a;
  }
  await nap();
  const rmsMix = Math.sqrt(sMix / N) || 1e-6;
  const g = Math.min(TARGET_RMS / rmsMix, 0.97 / (peak || 1));
  // 無音の区間(0.25 秒ごとの RMS が とても小さい所)を 数える
  const win = Math.floor(SR * 0.25); let silent = 0, longest = 0, run = 0;
  for (let w = 0; w + win <= N; w += win) {
    let s = 0; for (let i = w; i < w + win; i++) { b[i] *= g; h[i] *= g; s += b[i] * b[i]; }
    if (Math.sqrt(s / win) < 0.004) { silent++; run++; if (run > longest) longest = run; } else run = 0;
  }
  for (let i = N - (N % win); i < buf.length; i++) { b[i] *= g; h[i] *= g; }
  if (!loop) for (let i = N; i < buf.length; i++) { b[i] = 0; h[i] = 0; }
  postBusy = performance.now() - p0;
  // つなぎ目の段差(ループの終わり → 頭)。ふつうの となり合う 2 つの差と くらべる
  let dsum = 0; for (let i = 1; i < 2000; i++) dsum += Math.abs(b[i] - b[i - 1]);
  const seam = loop ? +(Math.abs(b[0] - b[N - 1]) / (dsum / 1999 || 1e-6)).toFixed(2) : 0;
  return {
    buffer: buf, loopLen, bar, beat, bytes: buf.length * 2 * 4, buildMs, renderMs, postMs: postBusy,
    stats: { rmsBase: +(Math.sqrt(sB / N) * g).toFixed(4), rmsHype: +(Math.sqrt(sH / N) * g).toFixed(4), peak: +(peak * g).toFixed(3), gain: +g.toFixed(2), silentWins: silent, longestSilentSec: longest * 0.25, seam },
  };
}
