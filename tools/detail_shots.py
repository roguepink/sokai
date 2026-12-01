#!/usr/bin/env python3
"""作り込みの係: いろいろな場所 × 視点 × 昼夜 を「止めた同じ場面」で写す(画面なし・音なし)。

  ~/.local/venvs/ryokoshi/bin/python3 tools/detail_shots.py --tag now [--root _check/base] [--q mid] [--only plaza,west]
  - 場所の近くで 立てる所を さがし、いちばん遠くまで見通せる向き(通りの向き)を向いて写す
  - 結果は _check/detail/<tag>/<場所>_<視点>_<昼夜>.png。--root で前の版も同じ場面で写せる
  - --pair base,now で 2 つを左右に並べた絵(_check/detail/pair/)を作る
"""
import argparse, functools, http.server, socketserver, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SEED_JS = "(() => { let s = 123456789; Math.random = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; }; })();"
# 場所: 名前 → (x, z)
PLACES = {
    "plaza": (0, 12), "office": (152, -140), "china": (-76, 76), "neon": (76, 4),
    "temple": (-152, -152), "shita": (-152, 0), "ruins": (112, 150), "west": (100, -245),
    "forest": (0, -400), "harbor": (460, 0), "inside": ("bld", 0),
}
VIEWS = ["top", "tps", "fps"]
FREEZE = """(() => { const G = __game; G.Input.auto = false; G.Zombies.reset(); if (G.FX.reset) G.FX.reset(); G.Director.update = () => {};
  G.World.timeSpeed = 0; G.World.setWeather && G.World.setWeather('clear', true); G.Player.vel && G.Player.vel.set(0, 0, 0);
  const st = document.createElement('style'); st.textContent = '#app > *:not(canvas){visibility:hidden !important} .overlay,#hud{visibility:hidden !important}'; document.head.appendChild(st); return 1; })()"""
AO_WAIT = "(async()=>{try{const m=await import('./js/detail-shade.js'); for(let i=0;i<150&&m.Detail._job;i++) await new Promise(r=>setTimeout(r,100)); return m.Detail.aoReady;}catch(e){return 0;}})()"
# 立てる所をさがし、いちばん遠くまで見通せる向きを返す
PLACE_JS = """(([x, z]) => { const W = __game.World; let px = x, pz = z;
  if (x === 'bld') { const b = W.buildings.filter(b=>!b.small&&b.roofs&&b.roofs.length).sort((a,b)=>(b.maxX-b.minX)*(b.maxZ-b.minZ)-(a.maxX-a.minX)*(a.maxZ-a.minZ))[0]; px=(b.minX+b.maxX)/2; pz=(b.minZ+b.maxZ)/2; }
  else if (W.blockedAt(px, pz, 0.8)) { outer: for (let r = 2; r < 40; r += 2) for (let a = 0; a < 16; a++) { const qx = x + Math.cos(a/16*6.283)*r, qz = z + Math.sin(a/16*6.283)*r; if (!W.blockedAt(qx, qz, 0.8)) { px = qx; pz = qz; break outer; } } }
  let best = 0, by = 0;
  for (let a = 0; a < 16; a++) { const f = a / 16 * 6.283, dx = Math.sin(f), dz = -Math.cos(f); const t = W.segmentHit(px, pz, px + dx * 60, pz + dz * 60); const d = (t == null ? 1 : t) * 60; if (d > best + 0.5) { best = d; by = f; } }
  __game.Player.pos.set(px, 0, pz); return [px, pz, by]; })"""


def shoot(page, outdir, places, views, times):
    for name in places:
        x, z = PLACES[name]
        px, pz, yaw = page.evaluate(PLACE_JS, [x, z])
        for view in views:
            for tn, t in times:
                page.evaluate(f"(()=>{{const E=__game.Engine; __game.Player.pos.set({px},0,{pz}); E.setViewMode('{view}',{yaw},false); E.lookYaw={yaw}; E.lookPitch=-0.05; __game.Player.facing={yaw}; __game.World.setTime({t}); __game.Zombies.reset(); return 1;}})()")
                page.wait_for_timeout(1800)
                page.screenshot(path=str(outdir / f"{name}_{view}_{tn}.png"))


def run(root, q, outdir, places, views, times, zombies, js=""):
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
            page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            page.goto(f"http://127.0.0.1:{port}/index.html#play&q={q}")
            page.wait_for_function("window.__stats && window.__stats.state === 'play'", timeout=180000)
            page.wait_for_timeout(1500)
            page.evaluate(FREEZE)
            # 暗がりの地図(あとから焼く)が できるまで待つ(前の版には ないので 失敗しても よい)
            print("ao", page.evaluate(AO_WAIT))
            if js:
                page.evaluate(js)
                page.wait_for_timeout(500)
            if zombies:
                # ゾンビを前に並べて止める(見た目の確認用)
                page.evaluate("""(()=>{const G=__game; G.Zombies.update0=G.Zombies.update; return 1;})()""")
            shoot(page, outdir, places, views, times)
            br.close()
        srv.shutdown()
    return errs


def pair(a, b, outdir):
    from PIL import Image, ImageDraw
    A = ROOT / "_check/detail" / a
    B = ROOT / "_check/detail" / b
    outdir.mkdir(parents=True, exist_ok=True)
    for fa in sorted(A.glob("*.png")):
        fb = B / fa.name
        if not fb.exists():
            continue
        ia, ib = Image.open(fa).convert("RGB"), Image.open(fb).convert("RGB")
        w, h = ia.size
        im = Image.new("RGB", (w * 2 + 8, h), (255, 255, 255))
        im.paste(ia, (0, 0)); im.paste(ib, (w + 8, 0))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 60, 18], fill=(0, 0, 0)); d.text((6, 3), "BEFORE", fill=(255, 255, 255))
        d.rectangle([w + 8, 0, w + 68, 18], fill=(0, 0, 0)); d.text((w + 14, 3), "AFTER", fill=(255, 255, 255))
        im.save(outdir / fa.name)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="now")
    ap.add_argument("--root", default="")
    ap.add_argument("--q", default="mid")
    ap.add_argument("--only", default="")
    ap.add_argument("--views", default="top,tps,fps")
    ap.add_argument("--times", default="day,night")
    ap.add_argument("--pair", default="")
    ap.add_argument("--js", default="", help="止めたあとに動かす JS(確認用)")
    a = ap.parse_args()
    if a.pair:
        x, y = a.pair.split(",")
        pair(x, y, ROOT / "_check/detail/pair")
        return
    root = (ROOT / a.root) if a.root else ROOT
    outdir = ROOT / "_check/detail" / a.tag
    outdir.mkdir(parents=True, exist_ok=True)
    places = a.only.split(",") if a.only else list(PLACES)
    tmap = {"day": 0.05, "dusk": 0.23, "night": 0.5}
    times = [(t, tmap[t]) for t in a.times.split(",")]
    errs = run(root, a.q, outdir, places, a.views.split(","), times, False, a.js)
    print("errors", errs[:10])


if __name__ == "__main__":
    main()
