// 3D の描画係: レンダラー・シーン・カメラ・光・影・画面効果(光のにじみ)・画面ゆれ・ヒットストップ。
import * as THREE from '../vendor/three/build/three.module.min.js';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { CONFIG } from './config.js';
import { World } from './world.js';
import { Events } from './events.js';
import { damp, hashValue, HASH } from './util.js';
import { ViewCam } from './view-camera.js';
import { Air } from './depth-air.js';
import { makeFinalPass } from './depth-post.js';
import { Diet } from './mem-diet.js';

const C = CONFIG.CAMERA, V = CONFIG.VIEW, RD = CONFIG.RENDER;

export const Engine = {
  renderer: null, scene: null, camera: null, composer: null, bloom: null,
  sun: null, hemi: null,
  quality: 'high',          // 'low' | 'mid' | 'high'
  timeScale: 1,             // ヒットストップ・スロー演出用(ゲーム計算の速さ)
  fps: 60,
  // カメラ
  camTarget: new THREE.Vector3(),
  camDist: C.DIST,
  camDistWant: C.DIST,
  camPitch: C.PITCH,
  street: 0,               // 高い建物にはさまれた道にいる(0..1。main が入れる)
  // 視点: 'top' = 見下ろし(いつもの) / 'tps' = 肩越し(三人称) / 'fps' = 主人公の目線(一人称)
  viewMode: 'top',
  lookYaw: 0,               // tps/fps で見ている向き(facing と同じ決まり: 0 = 北)
  lookPitch: 0,             // tps/fps の上下(+ = 上を見る)
  viewDir: new THREE.Vector3(0, 0, -1),   // 見ている向き(XZ、長さ1)。top のときは北
  camYaw: 0,                // 0 = 北(-z)を上に見る。固定(スティックの向きと画面の向きをそろえるため)
  ctx: null,                // main が入れる { Player, Zombies, Weapons, Input, World }(視点係が読むだけ)
  get hideHero() { return ViewCam.hideHero && this.viewMode !== 'top'; },   // 主人公を見せない(一人称・壁ぎわ)
  get cross() { return ViewCam.cross; },
  get heroFade() { return this.viewMode === 'tps' ? ViewCam.heroFade : 1; },   // 主人公の こさ(肩越しで壁ぎわ = うすく)   // 照準の画面の位置 {x, y}(px)
  _shake: 0, _hitStop: 0, _slow: 0, _slowScale: 1,
  _fpsAcc: 0, _fpsN: 0, _lowFpsTime: 0,

  init(container) {
    const q = hashValue('q');
    const saved = loadSettings();
    this.quality = q || saved.quality || (isMobile() ? 'mid' : 'high');
    // 省エネモード: 設定で保存。アドレスの #eco でも(確認用。#eco=0 で切る)
    this.eco = HASH.has('eco') || (hashValue('eco') ? hashValue('eco') !== '0' : saved.eco === true);
    this.prof = PROFILE[this.quality] || PROFILE.high;
    // 第5弾(立体感): 空気のかすみ・ふちの光の部品を、どの材質よりも前に入れる(depth-air.js)
    Air.install();

    // 軽量化: 画面効果(光のにじみ)を使うときは、絵は いったん別の紙(にじみ用)に描くので、
    // キャンバスの なめらか処理(MSAA)は 効かない(重いだけ)。だから切る(見た目は変わらない)
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = this.quality !== 'low';
    r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    r.domElement.id = 'game';
    // 軽量化: 形・模様の 元の写しは 描く側へ送ったら捨てている(mem-diet.js)。描く準備が いったん なくなって もどったら
    // 送り直せないので、ページを読みこみ直す(点数は 一時停止のたびに 保存されている)
    r.domElement.addEventListener('webglcontextrestored', () => { try { location.reload(); } catch (e) {} });
    this.renderer = r;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1b22);
    scene.fog = new THREE.Fog(0x1a1b22, CONFIG.RENDER.FOG_NEAR, CONFIG.RENDER.FOG_FAR);
    // 軽量化: シーンそのものは動かさない。動くことにしておくと 毎コマ「全部の物の位置を 計算し直せ」となり、
    // 動かない町の区画(2000 こ以上)まで 毎コマ 行列の かけ算をしていた。動く物は 自分で 計算するので 変わらない
    scene.matrixAutoUpdate = false;
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(C.FOV, 1, 0.5, 400);

    // 光: 空と地面の照り返し + 太陽(影つき)
    this.hemi = new THREE.HemisphereLight(0x9fb4d8, 0x3a2e24, 1.1);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffe2c0, 2.4);
    sun.position.set(30, 60, 20);
    sun.castShadow = r.shadowMap.enabled;
    const S = CONFIG.RENDER.SHADOW_AREA;
    sun.shadow.mapSize.set(this.quality === 'high' ? CONFIG.RENDER.SHADOW_SIZE : 1024, this.quality === 'high' ? CONFIG.RENDER.SHADOW_SIZE : 1024);
    // 影の地図は 自分で「今回 描きなおす」を決める(スマホは 2 回に 1 回。render() を見る)
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 200 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    this.sun = sun;

    // 画面効果: 光のにじみ(爆発・銃口の光が輝く)
    if (this.quality !== 'low') {
      this.composer = new EffectComposer(r);
      this.composer.addPass(new RenderPass(scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.9);
      lightenBloom(this.bloom, this);
      this._bloomScale = this.prof.bloom >= 1 && !this.eco ? 1 : 0.5;
      this.composer.addPass(this.bloom);
      // 色の仕上げ(前は OutputPass)。同じ 1 回の中で 画面のふちを暗く・コントラストを少し(depth-post.js)
      this.final = makeFinalPass();
      this.composer.addPass(this.final);
      this.bloom.setScale(this._bloomScale);
    }

    // 自動で軽くする段(見た目の変化が小さい順に 積み上げる)
    const lv = [{ dpr: 1 }];
    const add = (o) => lv.push(Object.assign({}, lv[lv.length - 1], o));
    if (this.composer && this.prof.bloom >= 1) add({ halfBloom: true });
    if (r.shadowMap.enabled && this.prof.shadowEvery < 2) add({ shadow: 2 });
    for (const d of [0.85, 0.72, 0.62, 0.55]) add({ dpr: d });
    if (this.composer) add({ noBloom: true });
    this._levels = lv;

    addEventListener('resize', () => this.resize());
    this.resize();
  },

  resize() {
    const w = innerWidth, h = innerHeight;
    // 絵の細かさ(1 CSS ピクセルを 何ピクセルで描くか)。スマホ(中)は 1.25 まで(点数などの文字は HTML なので くっきりのまま)
    const maxDpr = this.eco ? Math.min(this.prof.dpr, 1) : this.prof.dpr;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr) * (this._dprScale || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();   // 画角(fov)は カメラを動かすたびに決める(post)
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      if (this.bloom) this.bloom.resolution.set(w / 2, h / 2);
    }
  },

  // 画面ゆれ(大きいほど強い。0.2 = 小, 1 = 大爆発)
  shake(amount) { this._shake = Math.min(2, Math.max(this._shake, amount)); },
  // ヒットストップ(一瞬止める。気持ちよさの演出。秒)
  hitStop(sec) { this._hitStop = Math.max(this._hitStop, sec); },
  // スロー演出(scale = 0.3 なら 3割の速さ)
  slowMo(sec, scale = 0.35) { this._slow = Math.max(this._slow, sec); this._slowScale = scale; },
  // カメラの引き具合(1 = いつも, 1.5 = 引く)
  setZoom(mult) { this._zoomMult = mult; },
  // 第5弾: 遠くまで見せる(超巨大なボス用)。v = 1 ふつう 〜 3。霧の距離を v 倍にし(上限 350m)、影をつくる光も 高い所まで とどくようにする。
  // setZoom で 大きく引いたとき(3〜4 倍)は 引いた分だけ 霧と影の広さが 自動で 広がるので、ふつうは 呼ばなくてよい。
  // 「引いても まだ ボスの上のほうが 霧で かすむ / 影が とちゅうで切れる」ときに 足す。終わったら setFarBoost(1) でもどす
  setFarBoost(v) { this.farBoost = Math.max(1, Math.min(3, +v || 1)); },
  farBoost: 1,
  // 第5弾(仕上げ): 超巨大なボス(大怪獣)用のカメラ。kaiju-cam.js が 毎フレーム 入れる(k = 0 なら いつものカメラ)
  //   見下ろし: k だけ「怪獣戦のカメラ」へ = 主人公の 南・低い所(dist m・elev ラジアン)から、主人公を 画面の下(下から frac)に置いて 北の空を 見上げる。
  //             スティックの向き(上 = 北 = 画面の奥)は 変わらない。画角は fov(たて長は fovTall)
  //   肩越し・一人称: カメラだけ upPitch(ラジアン)上を向き、画角を upFov 度 広げる(ねらう向き lookYaw・lookPitch は そのまま)
  giant: { k: 0, dist: 32, elev: 0.36, fov: 68, fovTall: 80, frac: 0.15, upPitch: 0, upFov: 0 },
  // カメラを 決めた すぐあとに 呼ぶ(場面カット: カメラを 置きかえる。kaiju-cam.js)。cineCam = 置きかえている間(霧と かすみを 肩越しと同じに。world-sky.js)
  camHook: null, cineCam: false,
  fogScale: 1,              // 霧の距離に かける数(引き具合 × farBoost)。world-sky.js が読む
  // 画角のパンチ(度。爆発・叩きつけなどで 一瞬 広がる。肩越し・一人称のとき)
  fovKick(deg) { ViewCam.punch(deg); },
  // カメラのかたむき(ラジアン。ダッシュで横へ)。0 でもどる
  setRoll(rad) { ViewCam.rollWant = rad; },
  // 着地でカメラが沈む(0.1〜0.5)
  landDip(amount) { ViewCam.land(amount); },
  // 第4弾(演出係): カメラを 少しのあいだ ある場所(ボス)へ向ける。操作は とらない(見る向き・撃つ向きは そのまま)。
  //   見下ろし: カメラの中心を その場所へ weight だけ寄せ、zoom 倍に引き、pitch だけ 低く(横から見る感じ)する
  //   肩越し・一人称: カメラだけ その場所へ ふり向く(最大 weight の割合・45° まで)。照準の向きは変わらない
  //   sec 秒(実時間)たったら なめらかに もどる。y = 見たい高さ(m)
  focusOn(x, y, z, sec, o = {}) {
    const f = this.focus;
    f.x = x; f.y = y; f.z = z; f.t = sec; f.dur = sec;
    f.weight = o.weight != null ? o.weight : 0.6; f.zoom = o.zoom || 1.25; f.pitch = o.pitch || 0; f.inT = o.inT || 0.25; f.outT = o.outT || 0.45;
  },
  focusTrack(x, y, z) { const f = this.focus; if (f.t > 0) { f.x = x; f.y = y; f.z = z; } },
  focusEnd() { const f = this.focus; if (f.t > f.outT) f.t = f.outT; },
  focus: { x: 0, y: 0, z: 0, t: 0, dur: 1, w: 0, weight: 0.6, zoom: 1.25, pitch: 0, inT: 0.25, outT: 0.45 },
  _focusStep(realDt) {
    const f = this.focus;
    if (f.t > 0) f.t -= realDt;
    // 入り(inT)と 出(outT)を なめらかに
    let w = 0;
    if (f.t > 0) {
      const age = f.dur - f.t;
      w = Math.min(1, age / Math.max(0.01, f.inT), f.t / Math.max(0.01, f.outT));
      w = w * w * (3 - 2 * w);
    }
    f.w = w * f.weight;
  },
  // 光のにじみを 一瞬 強く(ボス撃破の光)。一人称・肩越しは 白く飛ばないよう 小さく
  bloomKick(amount, sec = 0.5) {
    const cap = this.viewMode === 'fps' ? 0.18 : this.viewMode === 'tps' ? 0.3 : 0.7;
    this._bk = Math.min(cap, Math.max(this._bk || 0, amount)); this._bkDecay = this._bk / Math.max(0.05, sec);
  },

  // ゲーム計算の速さ(フレームごとに main が呼ぶ。実時間 realDt を渡す)
  stepTime(realDt) {
    if (this._hitStop > 0) { this._hitStop -= realDt; this.timeScale = 0.05; return; }
    if (this._slow > 0) { this._slow -= realDt; this.timeScale = this._slowScale; return; }
    this.timeScale = 1;
  },

  // 視点を切りかえる(イベント viewChange {mode} を出す)。保存もする。カメラは なめらかに移る
  setViewMode(mode, yaw, save = true) {
    if (!['top', 'tps', 'fps'].includes(mode) || mode === this.viewMode) return;
    ViewCam.startBlend(this.camera, this.viewMode === 'top' || mode === 'top' ? V.BLEND : V.BLEND * 0.7);
    const prev = this.viewMode;
    this.viewMode = mode;
    this._viewT = 3;            // 切りかえ直後は 影を毎回 描きなおす
    if (yaw !== undefined) this.lookYaw = yaw;
    if (prev === 'top' || yaw !== undefined) this.lookPitch = mode === 'fps' ? V.FPS.PITCH0 : V.TPS.PITCH0;
    this.look(0, 0);
    if (save) { const s = loadSettings(); s.view = mode; saveSettings(s); }
    this.resize();
    Events.emit('viewChange', { mode, prev });
  },
  // tps/fps: 指やマウスで向きを変える(ラジアン)。上下は 見すぎないように かぎる
  look(dYaw, dPitch) {
    const L = this.viewMode === 'fps' ? V.FPS : V.TPS;
    this.lookYaw += dYaw;
    this.lookPitch = Math.max(L.PITCH_MIN, Math.min(L.PITCH_MAX, this.lookPitch + dPitch));
  },

  // 操作の設定(保存される): sens = 向きを変える速さ(0.5〜2)/ autoTurn = 自動で向きを合わせる / invertY = 上下を反対に
  settings: {
    _c: null,
    _get() { return this._c || (this._c = loadSettings()); },
    _set(k, v) { const s = loadSettings(); s[k] = v; saveSettings(s); this._c = s; },
    get sens() { const v = +this._get().lookSens; return v > 0 ? v : 1; },
    set sens(v) { this._set('lookSens', Math.max(0.3, Math.min(3, +v || 1))); },
    get autoTurn() { return this._get().autoTurn !== false; },
    set autoTurn(v) { this._set('autoTurn', !!v); },
    get invertY() { return this._get().invertY === true; },
    set invertY(v) { this._set('invertY', !!v); },
  },

  // カメラをプレイヤーに追従させる
  updateCamera(realDt, target, inside, demo) {
    if (!this._vcInit) { this._vcInit = true; ViewCam.init(); }
    this._demo = demo;
    const close = !demo && this.viewMode !== 'top';
    if (!demo && ViewCam.shot) ViewCam.endShot(this.camera);
    this._focusStep(demo ? 1 : realDt);
    let mode = 'top';
    if (close || ViewCam.shot) this.camTarget.set(target.x, target.y + 1, target.z);   // 見下ろしにもどったとき とばないように
    if (close) {
      ViewCam.close(this, realDt, target);
      this.viewDir.set(Math.sin(this.lookYaw), 0, -Math.cos(this.lookYaw));
      mode = 'close';
    } else if (demo && ViewCam.cine(this, realDt, target)) mode = 'close';
    else this._topCamera(realDt, target, inside, demo);
    ViewCam.post(this, realDt, mode, this._topFov(demo, inside));
    this.cineCam = false;
    if (this.camHook && !demo) this.camHook(realDt);
    this._updateSun(target, close, realDt);
  },

  // 太陽(夜は月)の向きを 時間に合わせる。影は主人公のまわりだけ計算する(肩越し・一人称は 見ている方を広めに)。
  // マップ係が World.sunDir / World.moonDir を持っていれば それを使う。なければ World.timeOfDay から 空と同じ式で出す
  _updateSun(target, close, realDt = 0.016) {
    const sun = this.sun; if (!sun) return;
    let t = 0.22;
    try { t = World.timeOfDay ?? 0.22; } catch (e) {}
    const sa = t * Math.PI * 2;
    if (World.sunDir && World.sunDir.isVector3) _sd.copy(World.sunDir).normalize();
    else _sd.set(-Math.sin(sa) * 0.92, Math.cos(sa) * 0.9 + 0.06, 0.38).normalize();
    if (World.moonDir && World.moonDir.isVector3) _md.copy(World.moonDir).normalize();
    else _md.set(Math.sin(sa) * 0.7 + 0.2, Math.max(0.25, -Math.cos(sa) * 0.75), -0.5).normalize();
    const sunY = _sd.y;       // 空の太陽の高さ(昼か夜かは これで決める)
    // 第5弾(立体感): 影をつくる光の向きを 整える(空に見える太陽の位置は そのまま)
    //  - 見下ろし: 光は いつも 西(画面の左)から。影が 右へ のびて 体に かくれず、体・建物に 明るい面と 暗い面が できる。
    //    地面の石の 浮き彫り(world-tex.js。左からの光で 焼きこんである)とも 向きが そろう
    //    (前は 光が カメラの側から当たり、影が 物のうしろに かくれて 平たく見えた)。肩越し・一人称は 空の太陽の向きのまま
    //  - 真昼でも 高さを SUN_MAX_Y(見下ろしは TOP_SUN_MAX_Y)まで下げる(影に 長さが出る)
    this._topK = damp(this._topK === undefined ? (close ? 0 : 1) : this._topK, close ? 0 : 1, 5, realDt);
    if (this._topK > 0.001) {
      const kx = RD.TOP_LIGHT_X, tk = this._topK;
      _sd.x += (-(kx + (1 - kx) * Math.abs(_sd.x)) - _sd.x) * tk; _sd.z += (RD.TOP_LIGHT_Z - _sd.z) * tk;
      _md.x += (-(kx + (1 - kx) * Math.abs(_md.x)) - _md.x) * tk; _md.normalize();      // 月も 同じ側から(夕方・明け方に 影が ぐるっと回らない)
    }
    _sd.normalize();
    const maxY = RD.SUN_MAX_Y + (RD.TOP_SUN_MAX_Y - RD.SUN_MAX_Y) * this._topK;
    if (_sd.y > maxY) { const h = Math.hypot(_sd.x, _sd.z), hw = Math.sqrt(1 - maxY * maxY); if (h > 1e-4) { _sd.x *= hw / h; _sd.z *= hw / h; _sd.y = maxY; } else _sd.set(-hw, maxY, 0); }
    // 太陽が しずむ前後で 月の向きへ なめらかに うつす
    const day = Math.max(0, Math.min(1, (sunY + 0.02) / 0.16));
    const k = day * day * (3 - 2 * day);
    _ld.copy(_md).lerp(_sd, k);
    // 低すぎると 影が のびすぎて ちらつくので、高さは 24° 以上にする
    const MIN_Y = 0.42;
    if (_ld.y < MIN_Y) { const h = Math.hypot(_ld.x, _ld.z) || 1; const s = Math.sqrt(1 - MIN_Y * MIN_Y) / h; _ld.x *= s; _ld.z *= s; _ld.y = MIN_Y; }
    _ld.normalize();
    // 夜(月)と くもり・雨は 影を うすく
    if ('intensity' in sun.shadow) {
      let w = 'clear'; try { w = World.weather || 'clear'; } catch (e) {}
      const wk = w === 'storm' ? 0.5 : w === 'rain' || w === 'fog' || w === 'snow' || w === 'ash' ? 0.65 : 1;
      sun.shadow.intensity = (0.45 + 0.55 * k) * wk;
    }
    // 影の中心: 見下ろし = 主人公 / 肩越し・一人称 = 見ている方へ 少し先
    let cx = target.x, cz = target.z;
    if (close) { cx += this.viewDir.x * 20; cz += this.viewDir.z * 20; }
    // 影の ちらつき止め: 影の地図の 1 マスきざみに 中心をそろえる(光から見た 横・縦の向きで)
    // 第5弾: 大きく引いたとき(ボス)は 影の広さも 段で広げる(行ったり来たり しないよう 少し遊びを入れる)。超巨大なボスは 光を遠くへ
    const zr = close ? 1 : this.camDist / C.DIST, stepOf = (z) => (z > 2.6 ? 3 : z > 1.75 ? 2 : z > 1.25 ? 1.45 : 1);
    let sc = this._shSc || 1;
    if (stepOf(zr) > sc) sc = stepOf(zr); else if (stepOf(zr / 0.9) < sc) sc = stepOf(zr / 0.9);
    // 影の地図に入れる広さ(光から見た 横 Sr・縦 Su の半分。m)。肩越し・一人称は 四角(SHADOW_AREA)。
    // 見下ろしは 画面に入る地面に 合わせて しぼる(光は いつも 西から = 横 Sr が 南北・縦 Su が 東西)。
    // せまい分 影が 細かく くっきりし、影の地図に入る物(描く回数)も へる
    const wide = close || this._demo;        // タイトルの見本プレイは カメラが回るので 四角のまま
    const Sr = (wide ? RD.SHADOW_AREA : RD.TOP_SHADOW_NS) * sc, Su = (wide ? RD.SHADOW_AREA : RD.TOP_SHADOW_EW) * sc;
    const ldist = (close ? 90 : 80 * sc) * Math.max(1, this.farBoost);      // 光を置く距離(これより 高い物の影は 切れる)
    if (Sr !== this._shS || Su !== this._shU || ldist !== this._shDist) {
      this._shS = Sr; this._shU = Su; this._shDist = ldist;
      const sc_ = sun.shadow.camera;
      sc_.left = -Sr; sc_.right = Sr; sc_.top = Su; sc_.bottom = -Su; sc_.far = ldist + (close ? 110 : 55 * sc);
      sc_.updateProjectionMatrix();
      this._viewT = Math.max(this._viewT || 0, 2);      // 広さが変わった直後は 影を すぐ 描きなおす
    }
    this._shSc = sc;
    if (!wide) cz -= 8 * sc;      // 見下ろしは 画面の奥(北)のほうが 広く見えるので、影の中心を 少し奥へ
    const texel = (2 * Sr) / sun.shadow.mapSize.x, texelU = (2 * Su) / sun.shadow.mapSize.y;
    _rt.set(-_ld.z, 0, _ld.x).normalize();               // 光から見た 横
    _up.crossVectors(_ld, _rt);                           // 光から見た 縦
    _c.set(cx, 0, cz);
    const a = Math.round(_c.dot(_rt) / texel) * texel, b = Math.round(_c.dot(_up) / texelU) * texelU, n = _c.dot(_ld);
    _c.copy(_rt).multiplyScalar(a).addScaledVector(_up, b).addScaledVector(_ld, n);
    sun.target.position.copy(_c);
    sun.position.copy(_c).addScaledVector(_ld, ldist);
  },

  // 見下ろしの画角(怪獣戦のカメラは 広く)
  _topFov(demo, inside) {
    const tall = innerWidth < innerHeight, G = this.giant, gk = demo || inside ? 0 : G.k;
    const base = tall ? C.FOV * 1.35 : C.FOV;
    return gk > 0.001 ? base + ((tall ? G.fovTall : G.fov) - base) * gk : base;
  },

  // 見下ろしのカメラ(いつもの)
  _topCamera(realDt, target, inside, demo) {
    this.viewDir.set(0, 0, -1);
    // タイトルの見本プレイ: ゆっくり回りこみ、少し低い角度で 迫力を出す。プレイが始まったら北が上にもどす
    if (demo) {
      this.camYaw += realDt * 0.07;
      this.camPitch = damp(this.camPitch, innerWidth < innerHeight ? 0.8 : 0.66, 1.5, realDt);      // たて長は 画角が広いので 少し上から(地平線が 入らないように)
    } else {
      if (this.camYaw) this.camYaw = 0;             // スティックの向き = 画面の向き にするため、すぐもどす
      // 高い建物にはさまれた道では、真上に近い角度にして 壁で主人公がかくれないように(main が street を 0..1 で入れる)
      this._street = damp(this._street || 0, inside ? 0 : this.street, 2.5, realDt);
      const tall = innerWidth < innerHeight ? C.TALL_PITCH : 0;      // たて長の画面は 少し 上から(奥が 入りすぎて 重くならないように)
      let wp = Math.min(1.25, C.PITCH + tall + (inside ? C.INSIDE_PITCH : 0) + C.STREET_PITCH * this._street);
      if (!inside && this.giant.k > 0.001) wp += (this.giant.elev - wp) * this.giant.k;      // 怪獣戦のカメラ: 低い所から
      this.camPitch = damp(this.camPitch, wp, 4, realDt);
    }
    const G = this.giant, gk = demo || inside ? 0 : G.k;
    // ボスを見せる(focusOn): 中心を寄せる・引く・少し低い角度
    const fw = demo ? 0 : this.focus.w, F = this.focus;
    let want = (inside ? C.INSIDE_DIST : C.DIST) * (this._zoomMult || 1) * (demo ? 1.12 + 0.08 * Math.sin(this.camYaw * 2.3) : 1 + 0.08 * (this._street || 0))
      * (1 + (F.zoom - 1) * (fw > 0 ? Math.min(1, fw / Math.max(0.01, F.weight)) : 0));
    if (gk > 0.001) want += (G.dist - want) * gk;
    this.camDist = damp(this.camDist, want, fw > 0 ? 5 : 3, realDt);
    // 第5弾: 走ると カメラが 進む先を 少し見る(行く先が広く見える・景色が流れて 奥行きが出る)。操作の向きは 変わらない
    const hero = this.ctx && this.ctx.Player, hv = hero && hero.vel;
    let lx = 0, lz = 0;
    if (hv && !demo && !inside) {
      const sp = Math.hypot(hv.x, hv.z), k = sp > 0.5 ? Math.min(1.25, sp / CONFIG.PLAYER.SPEED) * C.LEAD / sp : 0;
      lx = hv.x * k; lz = hv.z * k;
    }
    this._leadX = damp(this._leadX || 0, lx, 2.2, realDt); this._leadZ = damp(this._leadZ || 0, lz, 2.2, realDt);
    const tx = target.x + this._leadX + (F.x - target.x) * fw, tz = target.z + this._leadZ + (F.z - target.z) * fw;
    this.camTarget.x = damp(this.camTarget.x, tx, C.LERP, realDt);
    this.camTarget.z = damp(this.camTarget.z, tz, C.LERP, realDt);
    this.camTarget.y = damp(this.camTarget.y, target.y + 1 + (F.y * 0.35) * fw, C.LERP, realDt);
    const d = this.camDist, p = Math.max(Math.min(this.camPitch, 0.52, gk > 0.001 ? G.elev : 9), this.camPitch - F.pitch * (fw > 0 ? Math.min(1, fw / Math.max(0.01, F.weight)) : 0));
    const cam = this.camera;
    cam.position.set(
      this.camTarget.x + Math.sin(this.camYaw) * Math.cos(p) * d,
      this.camTarget.y + Math.sin(p) * d,
      this.camTarget.z + Math.cos(this.camYaw) * Math.cos(p) * d,
    );
    if (this._shake > 0) {
      const s = this._shake * this._shake * 0.6;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this._shake = Math.max(0, this._shake - realDt * 2.2);
    }
    cam.lookAt(this.camTarget);
    // 怪獣戦のカメラ: 見る向きを 上へ かたむける(主人公が 画面の下から frac の所に来る。上は 空 = 巨体が そびえる)
    if (gk > 0.001) cam.rotateX(gk * Math.atan((1 - 2 * G.frac) * Math.tan(this._topFov(demo, inside) * Math.PI / 360)));
  },

  // ---------- 軽量化: 1 秒に描く回数をそろえる ----------
  // 120Hz・90Hz の画面のスマホでも 1 秒に 60 回まで(省エネモードは 30 回)。タイトルの見本は 30 回、一時停止中は 15 回。
  // ゲームの計算は main が 1/60 秒きざみで進めるので、描く回数を減らしても 速さは変わらない。
  // main のループの最初で `if (!Engine.shouldRender(now, state)) return;` と呼ぶ(呼ばれないときは render() が自分で間引く)
  // state: 'play' | 'title' | 'paused' | 'result'(省略 = 'play')
  maxFps(state) {
    const s = state || this._state || 'play';
    if (s === 'paused' || s === 'result') return 15;
    if (s === 'title') return 30;
    return this.eco ? 30 : 60;
  },
  shouldRender(now, state) {
    this._gated = true;
    return this._gate(now, state);
  },
  _gate(now, state) {
    if (state) this._state = state;
    const cap = this.maxFps();
    this._cap = cap;
    const iv = 1000 / cap;
    // 画面の切りかえの ゆらぎ(数ミリ秒)で 1 回とばさないよう、4 分の 1 だけ ゆるす
    if (now < this._nextT - iv * 0.25) return false;
    this._nextT = Math.max(this._nextT + iv, now);
    if (this._nextT > now + iv * 1.5) this._nextT = now + iv;     // 回数の上限が変わった直後(一時停止 → プレイ)に 待ちすぎない
    return true;
  },
  beforeRender: [],           // 描く直前に呼ぶ(ほかの係が足してよい。軽い処理だけ)
  _nextT: 0, _cap: 60, _state: 'play', _gated: false, _shadowN: 0,

  render(realDt) {
    // main が shouldRender を呼んでいないとき(古いループ)は、ここで間引く
    if (!this._gated && !this._gate(performance.now(), this._demo ? 'title' : 'play')) return;
    if (this._bk > 0) this._bk = Math.max(0, this._bk - (this._bkDecay || 1) * Math.min(0.1, realDt || 0.016));
    if (this.bloom) this.bloom.strength = (this.viewMode === 'fps' ? 0.35 : this.viewMode === 'tps' ? 0.42 : 0.5) + (this._bk || 0);
    // 第5弾: 霧の距離(引いた分だけ 遠くへ)と、画面の仕上げ(夜は コントラストを弱く・暗い所を 少し持ち上げる)
    const zr = this.viewMode === 'top' || this._demo ? Math.max(1, this.camDist / C.DIST) : 1;
    const fk = this.viewMode === 'top' && this.focus.w > 0 ? 1 + 0.6 * Math.min(1, this.focus.w / Math.max(0.01, this.focus.weight)) : 1;   // ボスを見せている間は 遠くまで
    this.fogScale = Math.pow(zr, 0.9) * this.farBoost * fk;
    this.lowCam = !!(this._demo && ViewCam.shot);      // タイトルの「映画のような低い角度」の間(world-sky.js が 霧とかすみを 肩越しと同じに する)
    if (this.lowCam) this.fogScale *= 2.4;
    if (this.final) {
      let n = 0; try { n = World.night || 0; } catch (e) { /* なし */ }
      this.final.grade.set(RD.VIGNETTE * (this.viewMode === 'top' ? 1 : 0.8) * (1 - 0.45 * n), RD.CONTRAST * (1 - 0.65 * n), 1.06, 0.035 * n);
    }
    this._measureFps();
    this._shadowTick();
    for (let i = 0; i < this.beforeRender.length; i++) this.beforeRender[i]();
    // 軽量化: 描く側へ送りおわった canvas の模様を ちぢめる(2 秒に 1 回 見回る。mem-diet.js)
    if ((this._dietT = (this._dietT || 0) - (realDt || 0.016)) <= 0) { this._dietT = 2; Diet.sweep(this.scene, this.renderer); }
    if (this.composer && !this._noBloom) this.composer.render(realDt);
    else this.renderer.render(this.scene, this.camera);
  },

  // 影の地図を描きなおすか。スマホ(中)は 2 回に 1 回(影は 1 秒に 30 回。動きの小さいゾンビの影では 分からない)。
  // 主人公が ダッシュ・ジャンプ中、視点を切りかえた直後、1 秒 30 回以下で描いているときは 毎回
  _shadowTick() {
    const sm = this.renderer.shadowMap;
    if (!sm.enabled) return;
    let every = this._shadowEvery || this.prof.shadowEvery;
    if (this._cap <= 30) every = 1;
    const P = this.ctx && this.ctx.Player, mv = P && P.moves;
    if (mv && (mv.dashing || mv.airborne)) every = 1;
    if (this._viewT > 0) { this._viewT--; every = 1; }
    if (++this._shadowN >= every) { this._shadowN = 0; sm.needsUpdate = true; }
  },

  // 3D の位置 → 画面の位置(px)。画面の外・後ろなら null
  project(x, y, z, out = {}) {
    const cam = this.camera;
    _v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    if (_v.z > -cam.near) return null;          // カメラの後ろ(肩越し・一人称で よくある)
    _v.applyMatrix4(cam.projectionMatrix);
    if (_v.z > 1) return null;
    out.x = (_v.x * 0.5 + 0.5) * innerWidth;
    out.y = (-_v.y * 0.5 + 0.5) * innerHeight;
    return out;
  },

  // 遅いとき(スマホが熱くなって 力を落としたときも)は 自動で 少しずつ軽くする。余裕がもどったら 少しずつ戻す。
  // 段(_levels。init で作る): そのまま → 光のにじみを半分の細かさ → 影を 2 回に 1 回 → 絵の細かさ 0.85 … 0.55 → 光のにじみをやめる
  // (はじめから そうなっている段は とばす。見た目の変化が小さい順)
  // 「遅い」= 目標(1 秒 60 回。省エネ 30 回)の 4 分の 3 より少ない が 3 秒続いた。戻すのは 目標の 93% 以上が 8 秒(下げたばかりの段は もっと長く)
  _measureFps() {
    const now = performance.now(), dt = this._fpsLast ? Math.min(0.25, (now - this._fpsLast) / 1000) : 0;   // 描いた間の 本当の時間(main が間引いても 正しく)
    this._fpsLast = now;
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc < 1) return;
    this.fps = this._fpsN / this._fpsAcc;
    this._fpsAcc = 0; this._fpsN = 0;
    if (document.hidden || this._state !== 'play') { this._lowFpsTime = 0; this._goodFpsTime = 0; return; }
    const cap = this._cap || 60;
    if (this.fps < cap * 0.75) { this._lowFpsTime++; this._goodFpsTime = 0; }
    else { this._lowFpsTime = Math.max(0, this._lowFpsTime - 1); this._goodFpsTime = this.fps > cap * 0.93 ? (this._goodFpsTime || 0) + 1 : 0; }
    const lv = this.level || 0;
    if (this._lowFpsTime >= 3 && lv < this._levels.length - 1) {
      this._setLevel(lv + 1);
      this._lowFpsTime = 0;
      this._upWait = Math.min(60, (this._upWait || 8) * 1.5);   // 行ったり来たり しないように、戻すのは だんだん慎重に
    } else if (lv > 0 && this._goodFpsTime >= (this._upWait || 8)) {
      this._setLevel(lv - 1);
      this._goodFpsTime = 0;
    }
  },
  level: 0,
  _setLevel(lv) {
    this.level = lv;
    const L = this._levels[lv];
    this._dprScale = L.dpr;
    this._shadowEvery = L.shadow ? Math.max(L.shadow, this.prof.shadowEvery) : 0;
    this._noBloom = !!L.noBloom;
    if (this.bloom) this.bloom.setScale(L.halfBloom || this.eco || this.prof.bloom < 1 ? 0.5 : 1);
    this.resize();
  },

  // 省エネモード(設定で えらぶ。保存される): 1 秒 30 回・絵の細かさ 1 まで・光のにじみは半分の細かさ。読みこみ直しは いらない
  setEco(on) {
    this.eco = !!on;
    const s = loadSettings(); s.eco = this.eco; saveSettings(s);
    this._setLevel(0);
    this._upWait = 8;
  },

  setQuality(q) {
    const s = loadSettings(); s.quality = q; saveSettings(s);
    location.reload();
  },
};

const _v = new THREE.Vector3();
const _sd = new THREE.Vector3(), _md = new THREE.Vector3(), _ld = new THREE.Vector3(), _rt = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3();

// スマホ・タブレット: iPad は「Mac」と名のるので、指でさわれる Mac も タブレットとみなす
function isMobile() {
  const ua = navigator.userAgent, tp = navigator.maxTouchPoints || 0;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && tp > 1) || (tp > 1 && innerWidth < 1100);
}

// 画質ごとの重さ: dpr = 絵の細かさの上限 / bloom = 光のにじみの細かさ(1 = 半分の大きさで計算、0.5 = 4 分の 1)/ shadowEvery = 影を何回に 1 回 描きなおすか
const PROFILE = {
  high: { dpr: 2, bloom: 1, shadowEvery: 1 },
  mid: { dpr: 1.25, bloom: 0.5, shadowEvery: 2 },
  low: { dpr: 1, bloom: 0.5, shadowEvery: 2 },
};

// 光のにじみ(UnrealBloomPass)を 軽くできるようにする: pass.setScale(0.5) で 4 分の 1 の大きさで計算する。
// ぼかしの幅は 半分の点数で 同じ広さになるようにし(見た目の広がりは同じ)、明るい所を取り出すときは 4 点の平均をとる(小さな火花が ちらつかない)
function lightenBloom(pass) {
  const full = pass.separableBlurMaterials, lite = [3, 5, 7, 9, 11].map((k) => pass._getSeparableBlurMaterial(k));
  const hpFull = pass.materialHighPassFilter, U = pass.highPassUniforms;
  U.uTexel = { value: new THREE.Vector2(1 / 1024, 1 / 1024) };
  const hpLite = new THREE.ShaderMaterial({
    uniforms: U, vertexShader: hpFull.vertexShader,
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 defaultColor; uniform float defaultOpacity; uniform float luminosityThreshold; uniform float smoothWidth; uniform vec2 uTexel;
      varying vec2 vUv;
      vec4 hp(vec2 uv){ vec4 t = texture2D(tDiffuse, uv); float v = luminance(t.xyz); return mix(vec4(defaultColor, defaultOpacity), t, smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v)); }
      void main(){ gl_FragColor = 0.25 * (hp(vUv + uTexel * vec2(-1.0, -1.0)) + hp(vUv + uTexel * vec2(1.0, -1.0)) + hp(vUv + uTexel * vec2(-1.0, 1.0)) + hp(vUv + uTexel * vec2(1.0, 1.0))); }`,
  });
  const setSize = pass.setSize.bind(pass);
  pass._scale = 1; pass._w = 2; pass._h = 2;
  pass.setSize = (w, h) => {
    pass._w = w; pass._h = h;
    U.uTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    setSize(Math.max(4, Math.round(w * pass._scale)), Math.max(4, Math.round(h * pass._scale)));
  };
  pass.setScale = (s) => {
    s = s < 1 ? 0.5 : 1;
    if (s === pass._scale) return;
    pass._scale = s;
    pass.separableBlurMaterials = s < 1 ? lite : full;
    pass.materialHighPassFilter = s < 1 ? hpLite : hpFull;
    pass.setSize(pass._w, pass._h);
  };
}

export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(CONFIG.SETTINGS_KEY)) || {}; } catch (e) { return {}; }
}
export function saveSettings(s) {
  try { localStorage.setItem(CONFIG.SETTINGS_KEY, JSON.stringify(s)); } catch (e) {}
}
