// 軽量化の係(2026-12-02): 「描く側へ送ったあとの 元の写し」を捨てて、スマホの記憶を へらす。
//  - 動かない形(町・建物・地面の まとめた形)は、描く側(GPU)へ送ったら JS の中の配列を捨てる(Diet.geo)。
//    1 回送ったら もう読まない形だけに使う(当たり判定は 箱 World.boxes を使うので 形の配列は いらない)
//  - canvas で描いた模様は、描く側へ送ったら canvas を 1×1 にちぢめる(Diet.sweep が ときどき見回る)。生の絵(DataTexture)は data を捨てる。
//    canvas の中身(1024 角で 4MB)は 描く側に写しがあるので いらない。あとから描きかえる模様は userData.keep = true にする
//  - 描く準備(WebGL)が いったん なくなって もどったときは、写しが ないので ページを読みこみ直す(engine.js)
// オブラ・エテルナの「まとめたあとの元の配列を捨てる」と同じ考え。

function drop() { this.array = null; }

export const Diet = {
  freedGeoB: 0,          // 捨てた形の配列(バイト。確認用)
  freedTexB: 0,          // ちぢめた canvas(バイト。確認用)
  freedTex: 0,

  // canvas を 縦横 半分に(光る窓の絵など。スマホの画質 mid・low 用。描く側の記憶が 4 分の 1)
  half(c) {
    const h = document.createElement('canvas'); h.width = Math.max(1, c.width >> 1); h.height = Math.max(1, c.height >> 1);
    const x = h.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, h.width, h.height);
    c.width = c.height = 1;       // 元は もう いらない
    return h;
  },

  // 形 g の配列を、描く側へ送ったあとに捨てる。囲む球・箱は 先に計算しておく(画面の外の判定に使う)
  geo(g) {
    if (!g || g.userData.diet) return g;
    g.userData.diet = true;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    const self = this;
    const mark = (a) => {
      if (!a || !a.array) return;
      a.onUpload(function () { self.freedGeoB += this.array ? this.array.byteLength : 0; this.array = null; });
    };
    for (const k in g.attributes) mark(g.attributes[k]);
    mark(g.index);
    return g;
  },

  // 描く側へ送りおわった canvas の模様を ちぢめる(シーンを見回る。数秒に 1 回で十分)
  sweep(scene, renderer) {
    const P = renderer.properties, seen = this._seen || (this._seen = new WeakSet());
    const look = (t) => {
      if (!t || !t.isTexture || seen.has(t)) return;
      const im = t.image;
      const data = t.isDataTexture && im && im.data && im.data.byteLength > 65536;      // 生の絵(ゾンビの絵 1024 角 = 4MB など)
      if (!im || (typeof im.getContext !== 'function' && !data) || (t.userData && t.userData.keep) || t.isVideoTexture) { seen.add(t); return; }
      const p = P.get(t);
      if (!p.__webglTexture || p.__version !== t.version) return;      // まだ送っていない(次の見回りで)
      seen.add(t);
      if (data) { this.freedTexB += im.data.byteLength; this.freedTex++; t.userData.gpuW = im.width; t.userData.gpuH = im.height; im.data = null; return; }
      if (im.width <= 1) return;
      this.freedTexB += im.width * im.height * 4; this.freedTex++;
      t.userData.gpuW = im.width; t.userData.gpuH = im.height;      // 描く側の大きさ(確認用)
      im.width = 1; im.height = 1;      // 中身を捨てる(描く側の写しは そのまま)
    };
    scene.traverse((o) => {
      const m = o.material; if (!m) return;
      const ms = Array.isArray(m) ? m : [m];
      for (let i = 0; i < ms.length; i++) {
        const mt = ms[i];
        look(mt.map); look(mt.emissiveMap); look(mt.alphaMap); look(mt.roughnessMap); look(mt.normalMap); look(mt.bumpMap);
        const U = mt.uniforms;
        if (U) for (const k in U) { const v = U[k] && U[k].value; if (v && v.isTexture) look(v); }
      }
    });
  },
};
