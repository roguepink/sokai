#!/bin/sh
# 作り込みの係: ゾンビを 肩越しの前に 並べて 止めて撮る(見た目の確認用)。引数 1 = 出力の名前(_check/zb/<名>-*.png)、引数 2 = 中身のフォルダ(省くと 今の版)
# 使い方: sh tools/detail_zombie.sh now   /   sh tools/detail_zombie.sh base _check/base
OUT=${1:-now}
cd "$(dirname "$0")/.." || exit 1
~/.local/venvs/ryokoshi/bin/python3 -u tools/steps.py --hash play --out "_check/zb/$OUT" -- \
  "js:(()=>{const G=__game; G.Input.auto=false; G.Director.update=()=>{}; G.Zombies.reset(); G.World.timeSpeed=0; G.World.setWeather('clear',true); G.World.setTime(0.05); G.Player.pos.set(0,0,12); G.Engine.setViewMode('tps',0,false); G.Engine.lookYaw=0; G.Player.facing=0; const st=document.createElement('style'); st.textContent='#app > *:not(canvas){visibility:hidden !important} .overlay,#hud{visibility:hidden !important}'; document.head.appendChild(st); return 1;})()" \
  wait:1 \
  "js:(()=>{const G=__game,Z=G.Zombies; const t=['walker','walker','runner','brute','walker','runner','walker']; for(let i=0;i<7;i++){ Z.spawn(t[i], -3+i*1.0, 12-3.2-(i%2)*1.4); } for (const e of Z.list){ e.speed=0; e.def={...e.def, speed:0}; } return 1;})()" \
  wait:1.2 "js:(()=>{for (const e of __game.Zombies.list){ e.vx=0; e.vz=0; } return 1;})()" shot:tps \
  "js:(()=>{__game.Engine.setViewMode('fps',0,false); return 1;})()" wait:0.6 shot:fps
