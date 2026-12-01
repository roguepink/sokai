// 作り込みの係(2026-12-02): 建物の 1 階まわりの 小さな物(室外機・たての雨どい・電気のメーター箱)。
//  - 肩越し・一人称で 路地や 建物の横を 通ると 目に入る高さ(地面〜3m)だけ。2 階より上・屋根は 今のまま
//  - 形は 町の小物と 同じ材質(M.plain)の まとめ描きに 混ぜる → 描く回数は 増えない(三角が 少し増える)。
//    M.plain は 165m より遠い区画では 描かない(world-tex.js の vis)
//  - となりの建物と くっついて 見えない面には 置かない(マップを ぜんぶ作ったあとに 壁の箱で しらべる。flush)
//  - 乱数は 自分のもの(ほかの物の 並びを 変えない)
// 使い方: fbuild(world-dkit.js)が StreetKit.wall(...) で 建物を 覚え、World.generate が まとめ描きの仕上げ(B.finish)の前に flush(ctx)
import { seeded } from './util.js';

const AC = [0.8, 0.6, 0.32];       // 室外機: 幅・高さ・奥行き(m)

export const StreetKit = {
  list: [],
  added: 0,        // 置いた数(確認用)

  // 建物 1 つを 覚える(x0..x1 / z0..z1、床の高さ y、屋根の高さ H、店先の面 front [nx,nz] か null = 全部 店先)
  wall(x0, z0, x1, z1, y, H, front) { this.list.push([x0, z0, x1, z1, y, H, front]); },

  flush(ctx) {
    const { B, M, W } = ctx;
    if (!B || !M || !M.plain) { this.list.length = 0; return; }
    const R = seeded(5150);
    const box = (a0, b0, a1, b1, ya, yb, col, skip) => B.box(M.plain, Math.min(a0, a1), ya, Math.min(b0, b1), Math.max(a0, a1), yb, Math.max(b0, b1), { col, skip });
    const OUT = { '1,0': 'e', '-1,0': 'w', '0,1': 's', '0,-1': 'n' };
    const INV = { e: 'w', w: 'e', s: 'n', n: 's' };
    for (const [x0, z0, x1, z1, y, H, front] of this.list) {
      if (x1 - x0 < 3 || z1 - z0 < 3 || H - y < 2.6) continue;
      const fs = [[0, 1, x0, z1, x1 - x0], [0, -1, x1, z0, x1 - x0], [1, 0, x1, z1, z1 - z0], [-1, 0, x0, z0, z1 - z0]];
      for (const [nx, nz, sx, sz, L] of fs) {
        const rx = nz, rz = -nx;
        const at = (t, d) => [sx + rx * t + nx * d, sz + rz * t + nz * d];
        // 面の前が ふさがっている(となりの建物)なら 置かない
        const free = (t, d, r) => { const [px, pz] = at(t, d); return !W.blockedAt(px, pz, r); };
        if (!free(L * 0.5, 0.9, 0.3) || (!free(L * 0.15, 0.9, 0.2) && !free(L * 0.85, 0.9, 0.2))) continue;
        const isFront = !front || (front[0] === nx && front[1] === nz);
        const o = OUT[nx + ',' + nz], keep = (l) => 'btnsew'.replace(l, '');
        // たての雨どい(角の近く。上から下まで)と、とめ金
        if (R() < (isFront ? 0.45 : 0.75)) {
          const t = R() < 0.5 ? 0.25 + R() * 0.3 : L - 0.35 - R() * 0.3, top = Math.min(H - 0.15, y + 14);
          const [ax, az] = at(t - 0.055, 0.03), [bx, bz] = at(t + 0.055, 0.14);
          const pc = R() < 0.5 ? [0.42, 0.41, 0.39] : [0.28, 0.27, 0.26];
          box(ax, az, bx, bz, y, top, pc, 'bt' + INV[o]);
          const [cx, cz] = at(t - 0.11, 0.02), [dx, dz] = at(t + 0.11, 0.06);
          box(cx, cz, dx, dz, y + 0.06, y + 0.22, [pc[0] * 0.7, pc[1] * 0.7, pc[2] * 0.7], 'b' + INV[o]);      // 下の 受け口
          this.added++;
        }
        if (isFront) continue;
        // 室外機(横・裏の面。4m に 1 つ くらい)
        for (let t = 0.6; t + AC[0] < L - 0.6; t += 3.2 + R() * 3) {
          if (R() > 0.45 || !free(t + AC[0] / 2, 0.6, 0.3)) continue;
          const c = 0.72 + R() * 0.12, body = [c, c, c * 0.96];
          const [ax, az] = at(t, 0.05), [bx, bz] = at(t + AC[0], 0.05 + AC[2]);
          box(ax, az, bx, bz, y, y + AC[1], body, 'b');
          // ファンの あみ(前の面だけ。黒っぽい四角)
          const [gx, gz] = at(t + 0.08, 0.05 + AC[2]), [hx, hz] = at(t + 0.5, 0.05 + AC[2] + 0.012);
          box(gx, gz, hx, hz, y + 0.08, y + 0.52, [0.12, 0.12, 0.13], keep(o));
          // 壁へ もぐる 冷媒の管(2 本)
          const [px, pz] = at(t + AC[0] - 0.12, 0.0), [qx, qz] = at(t + AC[0] - 0.04, 0.05);
          box(px, pz, qx, qz, y + 0.3, y + 1.9, [0.86, 0.85, 0.8], 'bt' + INV[o]);
          this.added++;
          // 2 段に 積む(ときどき)
          if (R() < 0.18) { box(ax, az, bx, bz, y + AC[1] + 0.25, y + AC[1] * 2 + 0.25, body, 'b'); box(ax, az, bx, bz, y + AC[1], y + AC[1] + 0.04, [0.3, 0.3, 0.3], 'b'); }
        }
        // 電気・ガスの メーター箱(目の高さ)
        if (R() < 0.5) {
          const t = 0.8 + R() * Math.max(0.1, L - 1.8);
          if (free(t, 0.4, 0.15)) {
            const [ax, az] = at(t, 0.0), [bx, bz] = at(t + 0.36, 0.14);
            box(ax, az, bx, bz, y + 1.25, y + 1.75, [0.62, 0.64, 0.6], 'b' + INV[o]);
            this.added++;
          }
        }
      }
    }
    this.list.length = 0;
  },
};
