#!/usr/bin/env python3
"""作り込みの係: 絵を描く側(GPU)が 1 コマに かかる時間を、止めた同じ場面で はかる(画面なし・音なし)。
  CPU の 1 コマ(__stats.ms)には 出ない「シェーダーの重さ」を 前後で くらべる用。

  ~/.local/venvs/ryokoshi/bin/python3 tools/detail_gpu.py [--root _check/base] [--q mid] [--size 844x390] [--dpr 2]
  - EXT_disjoint_timer_query_webgl2 で renderer.render 1 回(影・画面効果ふくむ)の 時間を 平均する
  - Mac の GPU の数字。スマホは 何倍も遅いので「前と後の 差の割合」を見る
"""
import argparse, functools, http.server, socketserver, threading
from pathlib import Path
import detail_shots as DS

ROOT = Path(__file__).resolve().parent.parent
SCENES = [("plaza", "top"), ("plaza", "tps"), ("plaza", "fps"), ("neon", "tps"), ("office", "tps"), ("shita", "fps"), ("inside", "fps"), ("west", "tps")]
GPU_JS = """(() => {
  const E = __game.Engine, r = E.renderer, gl = r.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return 0;
  const A = window.__gpu = { sum: 0, n: 0, f: 0, pend: [] };
  E.beforeRender.push(() => { A.f++; });
  const orig = r.render; let depth = 0;
  r.render = function () {
    let q = null;
    if (depth === 0) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    depth++;
    try { return orig.apply(this, arguments); }
    finally { depth--; if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); A.pend.push(q); } }
  };
  setInterval(() => {
    const dis = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (A.pend.length && gl.getQueryParameter(A.pend[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = A.pend.shift(); const ns = gl.getQueryParameter(q, gl.QUERY_RESULT); gl.deleteQuery(q);
      if (!dis) { A.sum += ns / 1e6; A.n++; }
    }
  }, 50);
  return 1;
})()"""


def run(root, q, size, dpr):
    from playwright.sync_api import sync_playwright

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *x):
            pass
    socketserver.TCPServer.allow_reuse_address = True
    w, h = map(int, size.split("x"))
    out = {}
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root))) as srv:
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with sync_playwright() as p:
            br = p.chromium.launch(executable_path=DS.CHROME, headless=True, args=["--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
            ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr)
            ctx.add_init_script(DS.SEED_JS)
            page = ctx.new_page()
            page.goto(f"http://127.0.0.1:{port}/index.html#play&q={q}")
            page.wait_for_function("window.__stats && window.__stats.state === 'play'", timeout=180000)
            page.wait_for_timeout(4000)
            page.evaluate(DS.FREEZE)
            page.evaluate(GPU_JS)
            for place, view in SCENES:
                x, z = DS.PLACES[place]
                px, pz, yaw = page.evaluate(DS.PLACE_JS, [x, z])
                page.evaluate(f"(()=>{{const E=__game.Engine; __game.Player.pos.set({px},0,{pz}); E.setViewMode('{view}',{yaw},false); E.lookYaw={yaw}; E.lookPitch=-0.05; __game.Player.facing={yaw}; __game.World.setTime(0.05); __game.Zombies.reset(); return 1;}})()")
                page.wait_for_timeout(1500)
                page.evaluate("(()=>{__gpu.sum=0; __gpu.n=0; __gpu.f=0; return 1;})()")
                page.wait_for_timeout(3000)
                s, n, f = page.evaluate("[__gpu.sum, __gpu.n, __gpu.f]")
                out[f"{place}_{view}"] = (s / f if f else 0, f)
            br.close()
        srv.shutdown()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="")
    ap.add_argument("--q", default="mid")
    ap.add_argument("--size", default="844x390")
    ap.add_argument("--dpr", type=float, default=2)
    a = ap.parse_args()
    root = (ROOT / a.root) if a.root else ROOT
    for k, (ms, n) in run(root, a.q, a.size, a.dpr).items():
        print(f"{k:14s} GPU {ms:6.2f} ms  ({n} コマ)")


if __name__ == "__main__":
    main()
