// 召喚ロボの係: 画面の部品。
//   召喚ボタン(input.js が作る .btn-summon)の 光るゲージ(たまると「召喚OK!」)・出ている間は 残り秒
//   残り時間の バー(30 → 0 秒)/ 召喚の瞬間の 白い光と「⚡ 召喚 ⚡」/ 名前のカード / 帰るときの「任務完了」
import { Events } from './events.js';
import { NAME_JP, TITLE_JP } from './mecha-name.js';

const DUR = 30;

export const MechaUI = {
  M: null, btn: null, bar: null, fill: null, sec: null, fx: null,
  _p: -1, _st: '', _sec: -1, _cardT: 0,

  init(M) {
    this.M = M;
    this.btn = document.querySelector('#controls .btn-summon');
    if (this.btn) {
      this.lbl = this.btn.querySelector('.sm-lbl'); this.sub = this.btn.querySelector('.sm-sub');
    }
    // 残り時間の バー
    const hud = document.getElementById('hud') || document.body;
    const bar = this.bar = document.createElement('div');
    bar.className = 'mecha-bar hidden';
    bar.innerHTML = `<b>${NAME_JP}</b><div class="mb-track"><i></i></div><em>30</em>`;
    hud.appendChild(bar);
    this.fill = bar.querySelector('i'); this.sec = bar.querySelector('em');
    // 演出の層(HUD を 引っこめている 場面カットの間も 見える)
    const fx = this.fx = document.createElement('div');
    fx.id = 'mechaFx';
    fx.innerHTML = `<div class="mfx-flash"></div><div class="mfx-call"><b>⚡ 召喚 ⚡</b><small>SUMMON</small></div>
      <div class="mfx-card"><small>巨大機動兵器 ― 召喚</small><b>${NAME_JP}</b><span>${TITLE_JP}</span><i></i></div>
      <div class="mfx-end"><b>任務完了</b><small>${NAME_JP} 帰還</small></div>`;
    document.body.appendChild(fx);
    this.flash = fx.querySelector('.mfx-flash'); this.call = fx.querySelector('.mfx-call'); this.card = fx.querySelector('.mfx-card'); this.endEl = fx.querySelector('.mfx-end');
    Events.on('mechaAct', (a) => {
      if (!a) return;
      if (a.act === 'summon') { this._play(this.flash); this._play(this.call); }
      else if (a.act === 'land') this._play(this.flash, 'soft');
      else if (a.act === 'pose') this._play(this.card);
      else if (a.act === 'mega') this._play(this.flash, 'soft');
      else if (a.act === 'liftoff') this._play(this.endEl);
    });
    Events.on('reset', () => { for (const el of [this.flash, this.call, this.card, this.endEl]) el.classList.remove('on', 'soft'); });
  },

  _play(el, extra) {
    el.classList.remove('on', 'soft');
    void el.offsetWidth;          // アニメを はじめから
    el.classList.add('on');
    if (extra) el.classList.add(extra);
  },

  update() {
    const M = this.M; if (!M) return;
    const b = this.btn;
    const st = M.on ? 'active' : M.ready ? 'ready' : 'charge';
    if (b) {
      const p = M.on ? M.left / DUR : M.gauge;
      const pr = Math.round(p * 200) / 200;
      if (pr !== this._p) { this._p = pr; b.style.setProperty('--p', pr.toFixed(3)); }
      if (st !== this._st) {
        b.classList.toggle('ready', st === 'ready'); b.classList.toggle('active', st === 'active');
        if (this.lbl) this.lbl.textContent = st === 'ready' ? '召喚OK!' : st === 'active' ? '出撃中' : '召喚';
        if (st === 'ready') { b.classList.remove('smpop'); void b.offsetWidth; b.classList.add('smpop'); }
      }
      if (this.sub) {
        const t = st === 'active' ? '残り ' + Math.ceil(M.left) : st === 'charge' ? Math.floor(M.gauge * 100) + '%' : '';
        if (t !== this._subT) { this._subT = t; this.sub.textContent = t; }
      }
    }
    if (st !== this._st) { this._st = st; this.bar.classList.toggle('hidden', st !== 'active'); }
    if (st === 'active') {
      const left = M.left, s = Math.ceil(left);
      this.fill.style.transform = `scaleX(${(left / DUR).toFixed(3)})`;
      if (s !== this._sec) { this._sec = s; this.sec.textContent = s; this.bar.classList.toggle('hurry', s <= 5); }
    }
  },
};
