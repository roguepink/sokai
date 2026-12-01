#!/usr/bin/env python3
"""軽量化の係: kei_measure.py の結果(前 / 後)を 表にする。
  python3 tools/kei_table.py before-mid after-mid
"""
import json, sys
from pathlib import Path

D = Path(__file__).resolve().parent.parent / "_check" / "kei"
a = json.loads((D / (sys.argv[1] + ".json")).read_text())
b = json.loads((D / (sys.argv[2] + ".json")).read_text())
cols = [("totalMB", "記憶の合計MB"), ("heapMB", "JS記憶MB"), ("gpuGeoMB", "描く側の形MB"), ("texMB", "模様MB"), ("cnvMB", "canvasMB"), ("calls", "描く回数"), ("tris", "三角(千)"), ("ms", "1コマms")]
print("| 場面 | " + " | ".join(c[1] for c in cols) + " |")
print("|---|" + "---|" * len(cols))
for sc, ra in a["scenes"].items():
    rb = b["scenes"].get(sc)
    if not rb:
        continue
    cells = []
    for k, _ in cols:
        x, y = ra.get(k, 0), rb.get(k, 0)
        if k == "tris":
            x, y = x / 1000, y / 1000
        pct = (y - x) / x * 100 if x else 0
        cells.append(f"{x:.0f}→{y:.0f} ({pct:+.0f}%)" if k != "ms" else f"{x:.1f}→{y:.1f}")
    print(f"| {sc} | " + " | ".join(cells) + " |")
print(f"起動: 前 {a['boot']} / 後 {b['boot']}")
