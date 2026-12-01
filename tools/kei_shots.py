#!/usr/bin/env python3
"""軽量化の係: 前の版と今の版を「同じ場所・同じ向き・止めた状態」で写して、見た目が変わっていないか比べる。

  ~/.local/venvs/ryokoshi/bin/python3 tools/kei_shots.py --base _check/kei/base --q mid [--out _check/kei/cmp]
  - ゾンビ・出現・時間の流れを止め、画面の文字(HUD)を隠して、場面ごとに写す
  - <out>/<場面>-base.png / -now.png / -diff.png(ちがう所を明るく)と、ちがいの大きさ(平均・ちがう点の割合)を出す
"""
import argparse, functools, http.server, socketserver, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SEED_JS = "(() => { let s = 123456789; Math.random = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; }; })();"
# 場面: 名前, x, z, 視点, 向き(ラジアン), 時刻
SHOTS = [
    ("plaza_top", 0, 0, "top", 0, 0.05),
    ("plaza_tps_n", 0, 10, "tps", 0, 0.05),
    ("plaza_tps_e", 0, 0, "tps", 1.57, 0.05),
    ("plaza_fps_w", 0, 0, "fps", -1.57, 0.05),
    ("plaza_night", 0, 0, "top", 0, 0.5),
    ("neon_tps", 60, 40, "tps", 0.8, 0.5),
    ("west_top", 40, -240, "top", 0, 0.05),
    ("west_tps", 100, -245, "tps", 1.57, 0.2),
    ("forest_tps", 0, -400, "tps", 0, 0.05),
    ("harbor_top", 460, 0, "top", 0, 0.05),
    ("suburb_top", -260, 60, "top", 0, 0.05),
    ("inside_top", "bld", 0, "top", 0, 0.05),
]
FREEZE = """(() => { const G = __game; G.Input.auto = false; G.Zombies.reset(); if (G.FX.reset) G.FX.reset(); G.Director.update = () => {};
  G.World.timeSpeed = 0; G.Player.vel && G.Player.vel.set(0, 0, 0);
  for (const el of document.querySelectorAll('#app > *:not(canvas), .overlay, #hud')) el.style.visibility = 'hidden';
  const st = document.createElement('style'); st.textContent = '#app > *:not(canvas){visibility:hidden !important}'; document.head.appendChild(st); return 1; })()"""


def shoot(page, outdir, tag):
    for name, x, z, view, yaw, t in SHOTS:
        if x == "bld":
            page.evaluate("(()=>{const b=__game.World.buildings.filter(b=>!b.small&&b.roofs&&b.roofs.length).sort((a,b)=>(b.maxX-b.minX)*(b.maxZ-b.minZ)-(a.maxX-a.minX)*(a.maxZ-a.minZ))[0]; __game.Player.pos.set((b.minX+b.maxX)/2,0,(b.minZ+b.maxZ)/2); return 1;})()")
        else:
            page.evaluate(f"__game.Player.pos.set({x},0,{z}); 1")
        page.evaluate(f"(()=>{{const E=__game.Engine; E.setViewMode('{view}',{yaw},false); E.lookYaw={yaw}; __game.Player.facing={yaw}; __game.World.setTime({t}); __game.Zombies.reset(); return 1;}})()")
        page.wait_for_timeout(2200)
        page.screenshot(path=str(outdir / f"{name}-{tag}.png"))


def run(root, q, outdir, tag):
    from playwright.sync_api import sync_playwright

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *x):
            pass
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root))) as srv:
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with sync_playwright() as p:
            br = p.chromium.launch(executable_path=CHROME, headless=True, args=["--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
            ctx = br.new_context(viewport={"width": 844, "height": 390})
            ctx.add_init_script(SEED_JS)
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(f"http://127.0.0.1:{port}/index.html#play&q={q}")
            page.wait_for_function("window.__stats && window.__stats.state === 'play'", timeout=180000)
            page.wait_for_timeout(1500)
            page.evaluate(FREEZE)
            shoot(page, outdir, tag)
            br.close()
        srv.shutdown()
    return errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="_check/kei/base")
    ap.add_argument("--q", default="mid")
    ap.add_argument("--out", default="_check/kei/cmp")
    ap.add_argument("--skip-base", action="store_true")
    a = ap.parse_args()
    outdir = ROOT / a.out / a.q
    outdir.mkdir(parents=True, exist_ok=True)
    if not a.skip_base:
        print("base errors", run(ROOT / a.base, a.q, outdir, "base"))
    print("now errors", run(ROOT, a.q, outdir, "now"))
    from PIL import Image, ImageChops
    for name, *_ in SHOTS:
        A = Image.open(outdir / f"{name}-base.png").convert("RGB")
        B = Image.open(outdir / f"{name}-now.png").convert("RGB")
        d = ImageChops.difference(A, B).convert("L")
        hist = d.histogram()
        n = sum(hist)
        mean = sum(i * c for i, c in enumerate(hist)) / n
        big = sum(hist[24:]) / n
        d.point(lambda v: min(255, v * 4)).save(outdir / f"{name}-diff.png")
        print(f"{name:14s} 平均のちがい {mean:5.2f}  はっきりちがう点 {big * 100:5.2f}%")


if __name__ == "__main__":
    main()
