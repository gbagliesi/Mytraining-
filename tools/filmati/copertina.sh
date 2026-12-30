#!/bin/bash
# copertina.sh <scena> <secondo> [lato|fronte] [specchio]: immagine di anteprima public/scene/<scena>.webp, dal filmato, con istruttrice e avatar in bici
set -e; cd "$(dirname "$0")/../.."; S=$1; T=$2; L=${3:-lato}; M=${4:+hflip,}
F=$(node -e '
const [s,t,l,m]=process.argv.slice(1),fs=require("fs"),k=JSON.parse(fs.readFileSync(`public/filmati/${s}.json`)),p=JSON.parse(fs.readFileSync("src/world/persone.json")),a=k.spots[Math.round(t/k.every)],W=1920,H=1080,out=[];
for(const [i,who] of [[1,"giulia"],[0,"atleta_m"]]){const c=p[`${who}-bike-${l}`],w=Math.round(c.metres*k.focal*W/k.far[i]),h=Math.round(w*c.h/c.w);out.push(`crop=${c.w}:${c.h}:0:0,${m||""}scale=${w}:${h}:flags=lanczos`,`${Math.round(a[i*2]*W-(m?1-c.x:c.x)*w)}:${Math.round(a[i*2+1]*H-c.y*h)}`)}
console.log(`[1:v]${out[0]}[g];[2:v]${out[2]}[a];[0:v][g]overlay=${out[1]}[x];[x][a]overlay=${out[3]},scale=960:540:flags=lanczos`)' "$S" "$T" "$L" "$M")
ffmpeg -v error -y -ss "$T" -i "public/filmati/$S.mp4" -i "public/filmati/strada-giulia-bike-$L.webp" -i "public/filmati/strada-atleta_m-bike-$L.webp" -filter_complex "$F" -frames:v 1 -c:v libwebp -quality 84 "public/scene/$S.webp"
