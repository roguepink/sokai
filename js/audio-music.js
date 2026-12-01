// 音係(第7弾・音楽のリニューアル): 前もって作った曲(1 ループ)を 流す・切りかえる係。
//  - 曲は audio-kit.js の renderSong で OfflineAudioContext に作らせ、AudioBufferSourceNode の loop で 流す
//    → 絵が重くて メインの処理が止まっても 曲は とぎれない。毎秒 作る音の部品も ほぼ 0
//  - 切りかえ: 地区は 小節の頭で 2 秒の クロスフェード。ボス・大怪獣・ロボは 拍の頭で 1 秒。ボスを倒したら 短い勝利のジングル → 元の曲
//  - 2ch: ch0 = いつもの部分 / ch1 = もり上がり(コンボ・フィーバー・ボスの怒りで 音量を上げる)
//  - ロボの暴走(setMechaRage)= 歪み + 金属っぽい ゆがみ + こもり
//  - メモリ: 持っておく曲は 5 曲まで・18MB まで(古いものから 捨てる)。1 曲 約 2.5〜3.5MB(24000Hz・2ch)
//  - OfflineAudioContext が 使えない・2 回 失敗した ときは、前の方式(audio-bgm.js の Music)に 切りかえる
//  - 確認用: Audio.music.info(今の曲の名前・状態・メモリ・作った時間)
import { renderSong } from './audio-kit.js';
import { SONGS } from './audio-songs.js';
import { Music } from './audio-bgm.js';

const MAX_SONGS = 5, MAX_BYTES = 18e6;
const HYPE = [0.12, 0.42, 0.72, 1];
const THREAT = { boss: 1, kaiju: 1, mecha: 1 };

export class MusicBox {
  constructor(ctx, dest, noise) {
    this.ctx = ctx; this.dest = dest; this.noise = noise;
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.out = g(0); this.out.connect(dest);                 // 音量・はじめ/おわりのフェード
    this.muteG = g(1); this.muteG.connect(this.out);          // 消音
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000; this.lp.connect(this.muteG);
    this.shelf = ctx.createBiquadFilter(); this.shelf.type = 'highshelf'; this.shelf.frequency.value = 3000; this.shelf.gain.value = 0; this.shelf.connect(this.lp);
    this.input = g(1);
    this.dry = g(1); this.input.connect(this.dry).connect(this.shelf);
    // 暴走の ゆがみ(ふだんは 0)
    const sh = ctx.createWaveShaper(), cu = new Float32Array(512);
    for (let i = 0; i < 512; i++) { const x = i / 256 - 1; cu[i] = Math.tanh(x * 6); }
    sh.curve = cu;
    this.wetDist = g(0); this.ring = g(0); this.wetRing = g(0);
    this.input.connect(sh); sh.connect(this.wetDist).connect(this.shelf);
    sh.connect(this.ring); this.ring.connect(this.wetRing).connect(this.shelf);
    this.ringOsc = null;

    this.cache = new Map(); this.queue = []; this.busy = null; this.fails = 0;
    this.cur = null; this.players = []; this.pendingUntil = 0;
    this.want = 'rock'; this.wantOpt = {};
    this.active = false; this._muted = false; this.volume = 1;
    this.level = 0; this.fever = false; this.rage = 0; this.mechaRage = false;
    this.resumeAt = null; this.fb = null;
    this.renders = []; this.log = []; this.pins = new Set(['boss']);
    this.playing = false;
  }

  // ---------------- 外から 呼ぶ ----------------
  get muted() { return this._muted; }
  set muted(v) {
    v = !!v; if (this.fb) { this.fb.muted = v; }
    if (v === this._muted) return;
    this._muted = v;
    const t = this.ctx.currentTime;
    this.muteG.gain.cancelScheduledValues(t); this.muteG.gain.setTargetAtTime(v ? 0 : 1, t, 0.05);
    if (v) setTimeout(() => { if (this._muted) this._halt(); }, 400);
    else this._ensure();
  }
  setVolume(v) { this.volume = v; if (this.fb) return this.fb.setVolume(v); if (this.active) this._fade(v, 0.3); }
  setLevel(l) { this.level = Math.max(0, Math.min(3, l | 0)); if (this.fb) this.fb.setLevel(l); }
  setFever(f) { this.fever = !!f; if (this.fb) this.fb.setFever(f); }
  setRage(r) { this.rage = Math.max(0, Math.min(2, r | 0)); if (this.fb) this.fb.setRage(r); }
  setMechaRage(on) {
    on = !!on; if (on === this.mechaRage) return; this.mechaRage = on;
    if (this.fb) return;
    const t = this.ctx.currentTime;
    if (on && !this.ringOsc) {   // 金属っぽい ゆがみ(リングモジュレーション)。使う時だけ 鳴らす
      const o = this.ringOsc = this.ctx.createOscillator(); o.frequency.value = 47; o.connect(this.ring.gain); o.start();
    }
    this.dry.gain.setTargetAtTime(on ? 0.55 : 1, t, 0.15);
    this.wetDist.gain.setTargetAtTime(on ? 0.22 : 0, t, 0.15);
    this.wetRing.gain.setTargetAtTime(on ? 0.35 : 0, t, 0.15);
    this.lp.frequency.setTargetAtTime(on ? 2400 : 20000, t, 0.2);
    if (!on && this.ringOsc) { const o = this.ringOsc; this.ringOsc = null; setTimeout(() => { try { o.stop(); o.disconnect(); } catch (e) {} }, 800); }
  }
  // 曲を決める。o.when = 'bar'(小節の頭)| 'beat'(拍の頭)、o.xfade = 秒、o.victory = 勝利のジングルを はさむ
  setSong(id, o = {}) {
    if (!SONGS[id]) return;
    if (this.fb) { this.fb.setMode(THREAT[id] ? 'boss' : 'normal'); return; }
    if (id !== this.want) { this.want = id; this.wantOpt = o; this._log('want ' + id); }
    this._need(id, true);
    this.update();
  }
  // 先読み。force = 場所がなければ 古い曲を 捨ててでも 作る(次の地区の曲など)。ふつうは 空きがある時だけ
  prefetch(id, force) {
    if (this.fb || !SONGS[id] || this.cache.has(id)) return;
    if (!force && id !== 'victory' && this._count() >= MAX_SONGS - 1) return;
    this._need(id, false);
  }
  // とっておく曲(捨てない)。ボス・大怪獣の予告中・ロボのゲージが たまった時
  pin(id, on) { if (on) this.pins.add(id); else this.pins.delete(id); }
  _count() { let n = 0; for (const k of this.cache.keys()) if (k !== 'victory') n++; return n; }

  start() {
    if (this.fb) { this.fb.start(this.fb.wantMode); return; }
    this.active = true; this.playing = true;
    this._fade(this.volume, 0.6);
    this._ensure();
  }
  stop(fade = 0.5) {
    if (this.fb) { this.fb.stop(fade); return; }
    this.active = false; this.playing = false;
    this._fade(0, fade);
    if (this.cur) { const t = this.ctx.currentTime + fade; this.resumeAt = { id: this.cur.id, off: this._pos(this.cur, t) }; }
    const was = this.cur;
    setTimeout(() => { if (!this.active && this.cur === was) this._halt(); }, fade * 1000 + 120);
  }

  // 0.25 秒ごと(audio.js の _ambient)
  update() {
    if (this.fb) return;
    const t = this.ctx.currentTime;
    if (this.cur) this.cur.gh.gain.setTargetAtTime(this._hype(this.cur.id), t, 0.35);
    this.shelf.gain.setTargetAtTime(this.fever ? 4 : 0, t, 0.3);
    this._need(this.want, true);
    if (!this.active || this._muted) return;
    if (!this.cur) { this._ensure(); return; }
    if (this.cur.id === this.want || t < this.pendingUntil || !this.cache.has(this.want)) return;
    this._switch(this.want, this.wantOpt || {});
  }

  get info() {
    let mb = 0; for (const e of this.cache.values()) mb += e.bytes;
    const c = this.cur;
    return {
      song: c ? c.id : null, name: c ? SONGS[c.id].name : null, want: this.want,
      state: this.fb ? 'fallback' : !this.active ? 'stopped' : this._muted ? 'muted' : c ? 'playing' : 'loading',
      hype: c ? +this._hype(c.id).toFixed(2) : 0, level: this.level, fever: this.fever, rage: this.rage, mechaRage: this.mechaRage,
      cached: [...this.cache.keys()], mb: +(mb / 1e6).toFixed(2), busy: this.busy, queue: this.queue.slice(), fails: this.fails,
      renders: this.renders.slice(-14), log: this.log.slice(-14), players: this.players.length,
    };
  }

  // ---------------- 中の しくみ ----------------
  _log(s) { this.log.push(+this.ctx.currentTime.toFixed(2) + ' ' + s); if (this.log.length > 40) this.log.shift(); }
  _fade(v, sec) { const g = this.out.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + sec); }
  _hype(id) {
    let h = HYPE[this.level] || 0.12;
    if (this.fever) h = 1;
    if (id === 'boss' || id === 'kaiju') h = Math.max(h, [0.35, 0.7, 1][this.rage] || 0.35);
    if (id === 'mecha') h = Math.max(h, this.mechaRage ? 1 : 0.65);
    return h;
  }
  _pos(p, t) { const L = p.e.loopLen; return (((t - p.t0) % L) + L) % L; }

  // まだ 何も鳴っていなければ、今の曲を 鳴らし始める
  _ensure() {
    if (this.fb || !this.active || this._muted || this.cur) return;
    const id = this.want;
    if (!this.cache.has(id)) { this._need(id, true); return; }
    const t = this.ctx.currentTime + 0.05;
    const off = this.resumeAt && this.resumeAt.id === id ? this.resumeAt.off : 0;
    this.resumeAt = null;
    this.cur = this._play(id, t, 0.8, off);
    this._log('start ' + id);
  }

  _play(id, when, fade, off = 0) {
    const c = this.ctx, e = this.cache.get(id); e.used = c.currentTime;
    const src = c.createBufferSource(); src.buffer = e.buffer;
    if (e.loop !== false) { src.loop = true; src.loopStart = 0; src.loopEnd = e.loopLen; }
    const sp = c.createChannelSplitter(2), gb = c.createGain(), gh = c.createGain(), gs = c.createGain();
    gh.gain.value = this._hype(id);
    src.connect(sp); sp.connect(gb, 0); sp.connect(gh, 1); gb.connect(gs); gh.connect(gs); gs.connect(this.input);
    gs.gain.setValueAtTime(0, c.currentTime); gs.gain.setValueAtTime(0, when); gs.gain.linearRampToValueAtTime(1, when + fade);
    off = off % e.loopLen;
    src.start(when, off);
    const p = { id, e, src, gs, gb, gh, sp, t0: when - off };
    src.onended = () => { try { src.disconnect(); sp.disconnect(); gb.disconnect(); gh.disconnect(); gs.disconnect(); } catch (er) {} const k = this.players.indexOf(p); if (k >= 0) this.players.splice(k, 1); };
    this.players.push(p);
    return p;
  }
  _fadeOut(p, when, fade) {
    const g = p.gs.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setValueAtTime(Math.max(0.0001, g.value), Math.max(t, when));
    g.linearRampToValueAtTime(0, Math.max(t, when) + fade);
    try { p.src.stop(Math.max(t, when) + fade + 0.1); } catch (e) {}
  }
  _halt() {
    const t = this.ctx.currentTime;
    for (const p of this.players.slice()) this._fadeOut(p, t, 0.08);
    this.cur = null; this.pendingUntil = 0;
  }

  _switch(id, o) {
    const c = this.ctx, t = c.currentTime, cur = this.cur, threat = THREAT[id] || THREAT[cur.id];
    let when, fade;
    if (o.victory && this.cache.has('victory')) {
      // 勝利: いまの曲を すっと下げて ジングル → 1.6 秒後に 次の曲
      this._fadeOut(cur, t, 0.35);
      const j = this._play('victory', t + 0.05, 0.01);
      try { j.src.stop(t + 2.6); } catch (e) {}
      when = t + 1.6; fade = 1.4;
      this.cur = this._play(id, when, fade, 0);
    } else {
      const unit = threat ? cur.e.beat : cur.e.bar;
      const k = Math.ceil((t + 0.06 - cur.t0) / unit);
      when = Math.max(t + 0.05, cur.t0 + k * unit);
      fade = o.xfade || (threat ? 1.0 : 2.0);
      this._fadeOut(cur, when, fade);
      this.cur = this._play(id, when, fade, 0);
    }
    this.pendingUntil = when + 0.1;
    this.wantOpt = {};
    this._log(cur.id + ' -> ' + id + ' at +' + (when - t).toFixed(2) + 's' + (o.victory ? ' (victory)' : ''));
  }

  // 曲を作る順番待ち(1 曲ずつ)
  _need(id, prio) {
    if (this.fb || !SONGS[id] || this.cache.has(id) || this.busy === id) return;
    const k = this.queue.indexOf(id);
    if (k >= 0) { if (prio && k > 0) { this.queue.splice(k, 1); this.queue.unshift(id); } return; }
    if (prio) this.queue.unshift(id); else this.queue.push(id);
    this._pump();
  }
  async _pump() {
    if (this.busy || this.fb) return;
    const id = this.queue.shift(); if (!id) return;
    if (this.cache.has(id)) { this._pump(); return; }
    this.busy = id;
    const w0 = performance.now();
    try {
      const r = await renderSong(SONGS[id]);
      r.loop = SONGS[id].loop; r.used = this.ctx.currentTime;
      this.cache.set(id, r);
      this.renders.push({ id, wallMs: Math.round(performance.now() - w0), buildMs: +r.buildMs.toFixed(1), renderMs: Math.round(r.renderMs), postMs: Math.round(r.postMs), mb: +(r.bytes / 1e6).toFixed(2), sec: +r.loopLen.toFixed(2), stats: r.stats });
      if (this.renders.length > 30) this.renders.shift();
      this._evict();
    } catch (e) {
      this.fails++; this._log('render fail ' + id + ' ' + (e && e.message));
      if (this.fails >= 2) this._fallback();
    }
    this.busy = null;
    this.update();
    setTimeout(() => this._pump(), 40);
  }
  _evict() {
    const keep = new Set([this.want, 'victory', ...this.pins]);
    for (const p of this.players) keep.add(p.id);
    const total = () => { let n = 0, b = 0; for (const [k, e] of this.cache) if (k !== 'victory') { n++; b += e.bytes; } return [n, b]; };
    for (;;) {
      const [n, b] = total(); if (n <= MAX_SONGS && b <= MAX_BYTES) break;
      let old = null, ot = Infinity;
      for (const [k, e] of this.cache) if (!keep.has(k) && e.used < ot) { ot = e.used; old = k; }
      if (!old) break;
      this.cache.delete(old); this._log('drop ' + old);
    }
  }
  // 前の方式(その場で 音を作る)に 切りかえる
  _fallback() {
    if (this.fb) return;
    this._log('fallback');
    this._halt(); this.cache.clear(); this.queue.length = 0;
    this._fade(0, 0.1);
    this.fb = new Music(this.ctx, this.dest, this.noise);
    this.fb.muted = this._muted;
    this.fb.setVolume(this.volume);
    if (this.active) this.fb.start(THREAT[this.want] ? 'boss' : 'normal');
  }
}
