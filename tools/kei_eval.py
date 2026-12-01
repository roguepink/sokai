#!/usr/bin/env python3
"""軽量化の係: ゲームを開いて、ファイルに書いた JS を走らせ、結果を出す(画面なし・音なし)。

  ~/.local/venvs/ryokoshi/bin/python3 tools/kei_eval.py --q mid --before _check/kei/a.js --eval _check/kei/b.js [--wait 4] [--png out.png] [--cpu 4]
  Math.random は種を決めて同じ並びにする。
"""
import argparse, functools, http.server, json, socketserver, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SEED_JS = "(() => { let s = 123456789; Math.random = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; }; })();"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *x):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--q", default="mid")
    ap.add_argument("--before", default="")
    ap.add_argument("--eval", default="")
    ap.add_argument("--wait", type=float, default=4)
    ap.add_argument("--png", default="")
    ap.add_argument("--cpu", type=float, default=0)
    ap.add_argument("--hash", default="play&auto")
    ap.add_argument("--root", default="", help="別のフォルダの中身で開く(前の版と比べる用)")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=a.root or str(ROOT))) as srv:
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with sync_playwright() as p:
            br = p.chromium.launch(executable_path=CHROME, headless=True, args=[
                "--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist",
                "--enable-precise-memory-info", "--js-flags=--expose-gc"])
            ctx = br.new_context(viewport={"width": 844, "height": 390})
            ctx.add_init_script(SEED_JS)
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.on("console", lambda m: errs.append(m.text) if m.type in ("error", "warning") else None)
            if a.cpu:
                ctx.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": a.cpu})
            page.goto(f"http://127.0.0.1:{port}/index.html#{a.hash}&q={a.q}")
            page.wait_for_function("window.__stats && window.__stats.state === 'play'", timeout=180000)
            page.wait_for_timeout(1000)
            if a.before:
                print("before:", page.evaluate(Path(a.before).read_text()))
            page.wait_for_timeout(int(a.wait * 1000))
            if a.png:
                page.screenshot(path=a.png)
            if a.eval:
                r = page.evaluate(Path(a.eval).read_text())
                print(r if isinstance(r, str) else json.dumps(r, ensure_ascii=False, indent=1))
            print("errors", len(errs), errs[:8])
            br.close()
        srv.shutdown()


if __name__ == "__main__":
    main()
