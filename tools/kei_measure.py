#!/usr/bin/env python3
"""軽量化の係: 重さを場面ごとに測る道具(画面なし・音なしの Chrome)。

  source ~/.local/venvs/ryokoshi/bin/activate
  python3 tools/kei_measure.py --q mid --tag before [--cpu 4] [--shots] [--scenes plaza_top,west_top,...]

  測るもの(場面ごと):
    起動の時間(window.__boot の合計と マップを作る時間)
    1コマの計算時間(__stats.ms)と fps
    描く回数・三角の数(影・画面効果も入れた 1コマの合計の平均)
    形・模様の数(renderer.info.memory)
    JS の記憶(performance.memory.usedJSHeapSize。gc のあと)
    描く側の記憶の見積もり(シーンの BufferGeometry の attribute の byteLength 合計 + 模様の 幅×高さ×4×(ミップ 1.33) + 描く紙)
  結果は _check/kei/<tag>-<q>[-cpuN].json。--shots で場面ごとの写真 _check/kei/<tag>-<q>-<場面>.png
  Math.random は種を決めて同じ並びにする(前後を比べやすく)。
"""
import argparse, functools, http.server, json, socketserver, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# 場面: (名前, x, z, 視点, 時刻)。時刻 0 = 昼 / 0.5 = 真夜中
SCENES = {
    "plaza_top": (0, 0, "top", 0.05),
    "plaza_tps": (0, 0, "tps", 0.05),
    "plaza_fps": (0, 0, "fps", 0.05),
    "plaza_night": (0, 0, "top", 0.5),
    "west_top": (40, -240, "top", 0.05),
    "west_tps": (40, -240, "tps", 0.05),
    "forest_top": (0, -400, "top", 0.05),
    "harbor_top": (460, 0, "top", 0.05),
    "inside_top": ("bld", 0, "top", 0.05),
}

SEED_JS = """(() => { let s = 123456789; Math.random = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; }; })();"""

SETUP_JS = r"""(() => {
  const G = __game, E = G.Engine, r = E.renderer;
  r.info.autoReset = false;
  const acc = window.__kei = { calls: 0, tris: 0, n: 0 };
  E.beforeRender.push(() => { const R = r.info.render; acc.calls += R.calls; acc.tris += R.triangles; acc.n++; r.info.reset(); });
  window.__keiReset = () => { acc.calls = 0; acc.tris = 0; acc.n = 0; };
  // 描いたことのある形(= 描く側に写しがある)を おぼえる
  const drawn = window.__keiDrawn = new WeakSet(), orig = r.renderBufferDirect;
  r.renderBufferDirect = function (c, s, g) { drawn.add(g); return orig.apply(this, arguments); };
  window.__keiMem = () => {
    const sc = E.scene, geos = new Set(), texs = new Set();
    let geoB = 0, gpuGeoB = 0, cnvB = 0, texB = 0, objs = 0, visDraw = 0, farDraw = 0, hiddenDraw = 0, castOn = 0;
    const cam = E.camera.position, fogFar = sc.fog ? sc.fog.far : 400;
    const attrB = (a) => a ? (a.array ? a.array.byteLength : (a.data && a.data.array ? a.data.array.byteLength : 0)) : 0;
    const big = {};
    const addTex = (t) => { if (t && t.isTexture) texs.add(t); };
    const visChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    const _s = new (E.camera.position.constructor)();
    sc.traverse((o) => {
      objs++;
      const draw = o.isMesh || o.isPoints || o.isLine || o.isSprite;
      if (o.geometry && !geos.has(o.geometry)) {
        geos.add(o.geometry); let b = 0, gb = 0, freed = false;
        const g = o.geometry, pc = g.attributes.position ? g.attributes.position.count : 0;
        const full = (a, idx) => a ? (a.array ? attrB(a) : (freed = true, a.count * a.itemSize * (idx ? (pc > 65535 ? 4 : 2) : 4))) : 0;
        for (const k in g.attributes) { b += attrB(g.attributes[k]); gb += full(g.attributes[k]); }
        b += attrB(g.index); gb += full(g.index, true);
        if (freed || drawn.has(g) || visChain(o)) gpuGeoB += gb;
        geoB += b;
        // どの係の物か(いちばん上の名前のある親)
        let top = o; while (top.parent && top.parent !== sc && top.parent.parent !== sc) top = top.parent;
        const key = (o.name || '').split(':')[0] || (top.name || top.type);
        big[key] = (big[key] || 0) + b;
      }
      if (o.isInstancedMesh) { geoB += attrB(o.instanceMatrix) + attrB(o.instanceColor); }
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        for (const k in m) addTex(m[k]);
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) addTex(v); else if (Array.isArray(v)) v.forEach(addTex); }
      }
      if (draw) {
        const vis = visChain(o);
        if (!vis) hiddenDraw++;
        else {
          visDraw++;
          if (o.castShadow) castOn++;
          if (o.geometry && o.frustumCulled !== false) {
            if (!o.geometry.boundingSphere) { try { o.geometry.computeBoundingSphere(); } catch (e) {} }
            const bs = o.isInstancedMesh ? (o.boundingSphere || (o.computeBoundingSphere && (o.computeBoundingSphere(), o.boundingSphere))) : o.geometry.boundingSphere;
            if (bs) { _s.copy(bs.center).applyMatrix4(o.matrixWorld); const d = _s.distanceTo(cam) - bs.radius * o.matrixWorld.getMaxScaleOnAxis(); if (d > fogFar) farDraw++; }
          }
        }
      }
    });
    const texList = [];
    for (const t of texs) {
      const im = t.image; if (!im) continue;
      const w = (t.userData && t.userData.gpuW) || im.width || 0, h = (t.userData && t.userData.gpuH) || im.height || 0;
      if (typeof im.getContext === 'function') cnvB += im.width * im.height * 4;
      const mip = t.generateMipmaps && t.minFilter !== 1006 && t.minFilter !== 1003 ? 1.333 : 1;
      const bpp = t.isDataTexture && im.data ? im.data.BYTES_PER_ELEMENT * (t.format === 1023 ? 4 : t.format === 1028 ? 1 : 4) : 4;
      const b = w * h * bpp * mip * (t.isCubeTexture ? 6 : 1);
      texB += b; texList.push([t.name || (im.constructor && im.constructor.name) || '?', w, h, Math.round(b / 1024)]);
    }
    texList.sort((a, b) => b[3] - a[3]);
    // 描く紙(画面効果・影の地図)
    let rtB = 0; const dpr = r.getPixelRatio(), W = innerWidth * dpr, H = innerHeight * dpr;
    rtB += W * H * 4 * 2;                     // 画面
    if (E.composer && !E._noBloom) rtB += W * H * 4 * 2 * 2 + W * H * 4 * 0.7;   // composer 2 枚(半精度) + bloom のミップ
    const sh = E.sun && E.sun.shadow && E.sun.shadow.map; if (sh && r.shadowMap.enabled) rtB += E.sun.shadow.mapSize.x * E.sun.shadow.mapSize.y * 4 * 2;
    const bigList = Object.entries(big).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => [k, Math.round(v / 1024 / 1024 * 10) / 10]);
    return { geoMB: geoB / 1048576, gpuGeoMB: gpuGeoB / 1048576, cnvMB: cnvB / 1048576, texMB: texB / 1048576, rtMB: rtB / 1048576, geos: geos.size, texs: texs.size,
      infoGeo: r.info.memory.geometries, infoTex: r.info.memory.textures, objs, visDraw, hiddenDraw, farDraw, castOn,
      programs: (r.info.programs || []).length, bigGeo: bigList, bigTex: texList.slice(0, 12) };
  };
  return 1;
})()"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--q", default="mid")
    ap.add_argument("--tag", default="now")
    ap.add_argument("--cpu", type=float, default=0)
    ap.add_argument("--size", default="844x390")
    ap.add_argument("--scenes", default=",".join(SCENES))
    ap.add_argument("--wait", type=float, default=2.5)
    ap.add_argument("--shots", action="store_true")
    ap.add_argument("--root", default="", help="別のフォルダの中身を測る(前の版と比べる用)")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright

    outdir = ROOT / "_check" / "kei"
    outdir.mkdir(parents=True, exist_ok=True)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *x):
            pass
    handler = functools.partial(Quiet, directory=a.root or str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    res = {"q": a.q, "cpu": a.cpu, "scenes": {}}
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler) as srv:
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        w, h = (int(x) for x in a.size.split("x"))
        with sync_playwright() as p:
            br = p.chromium.launch(executable_path=CHROME, headless=True,
                                   args=["--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist",
                                         "--enable-precise-memory-info", "--js-flags=--expose-gc"])
            ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
            ctx.add_init_script(SEED_JS)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            if a.cpu:
                cdp = ctx.new_cdp_session(page)
                cdp.send("Emulation.setCPUThrottlingRate", {"rate": a.cpu})
            page.goto(f"http://127.0.0.1:{port}/index.html?q={a.q}#play&auto&q={a.q}")
            page.wait_for_function("window.__stats && window.__stats.state === 'play'", timeout=180000)
            page.wait_for_timeout(1500)
            res["boot"] = page.evaluate("JSON.parse(JSON.stringify(window.__boot))")
            res["worldGenMs"] = page.evaluate("__game.World.genMs")
            page.evaluate(SETUP_JS)
            page.evaluate("window.gc && gc(); 1")
            res["heapStartMB"] = page.evaluate("performance.memory.usedJSHeapSize/1048576")
            for name in a.scenes.split(","):
                x, z, view, t = SCENES[name]
                if x == "bld":
                    js = "(()=>{const b=__game.World.buildings.filter(b=>!b.small&&b.roofs&&b.roofs.length).sort((a,b)=>(b.maxX-b.minX)*(b.maxZ-b.minZ)-(a.maxX-a.minX)*(a.maxZ-a.minZ))[0]; __game.Player.pos.set((b.minX+b.maxX)/2,0,(b.minZ+b.maxZ)/2); return b.name||'bld';})()"
                    res.setdefault("bld", page.evaluate(js))
                else:
                    page.evaluate(f"__game.Player.pos.set({x},0,{z}); 1")
                page.evaluate(f"__game.Engine.setViewMode('{view}',0,false); __game.World.setTime({t}); 1")
                page.wait_for_timeout(int(a.wait * 1000))
                page.evaluate("__keiReset(); 1")
                page.wait_for_timeout(1500)
                st = page.evaluate("JSON.parse(JSON.stringify({s: __stats, k: __kei, lvl: __game.Engine.level}))")
                mem = page.evaluate("__keiMem()")
                page.evaluate("window.gc && gc(); 1")
                heap = page.evaluate("performance.memory.usedJSHeapSize/1048576")
                k = st["k"]
                row = {"ms": st["s"]["ms"], "fps": st["s"]["fps"], "zombies": st["s"]["zombies"], "level": st["lvl"],
                       "calls": round(k["calls"] / max(1, k["n"]), 1), "tris": round(k["tris"] / max(1, k["n"])), "heapMB": round(heap, 1)}
                row.update({kk: (round(v, 1) if isinstance(v, float) else v) for kk, v in mem.items()})
                row["totalMB"] = round(row["heapMB"] + row["cnvMB"] + row["gpuGeoMB"] + row["texMB"] + row["rtMB"], 1)
                res["scenes"][name] = row
                if a.shots:
                    page.screenshot(path=str(outdir / f"{a.tag}-{a.q}-{name}.png"))
                print(f"{name:12s} ms={row['ms']:5} fps={row['fps']:3} calls={row['calls']:6} tris={row['tris']:8} heap={row['heapMB']:6} cnv={row['cnvMB']:5} gGeo={row['gpuGeoMB']:5} tex={row['texMB']:6} TOTAL={row['totalMB']:6} rt={row['rtMB']:5} vis={row['visDraw']} hid={row['hiddenDraw']} far={row['farDraw']} cast={row['castOn']} z={row['zombies']}", flush=True)
            br.close()
        srv.shutdown()
    res["errors"] = errors[:20]
    fn = outdir / f"{a.tag}-{a.q}{'-cpu%g' % a.cpu if a.cpu else ''}.json"
    fn.write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print("boot", res["boot"], "worldGen", res["worldGenMs"], "heapStart", round(res["heapStartMB"], 1))
    print("errors", len(errors), errors[:5])
    print("saved", fn)


if __name__ == "__main__":
    main()
