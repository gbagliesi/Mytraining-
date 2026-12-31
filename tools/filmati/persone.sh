#!/bin/bash
# persone.sh <risorse> <texture dei personaggi> <cartella di lavoro> [opzioni di istruttore.py, per esempio --gpu]
# Avatar e istruttori visti da dietro, su fondo trasparente, da mettere dentro i filmati delle strade (serve `npm run dev`). Riprende da dove era.
# Quattro luci, col sole a sinistra di tanti gradi (l'app le specchia quando è a destra); LUCI="lato:125" ne calcola una sola. Le misure vanno in src/world/persone.json.
set -e; cd "$(dirname "$0")/../.."; R=$1; T=$2; W=$3; shift 3
for l in ${LUCI:-lato:125 fronte:0 obliquo:60 dietro:180}; do for k in bike elliptical treadmill; do for c in atleta_m giulia atleta_f marco; do
  n=$c-$k; o=$W/s-$n/${l%:*}; [ -f "$W/s-$n/posa.json" ] || node tools/filmati/posa.mjs $c $k "$W/s-$n" strada
  ${PY:-python} tools/filmati/istruttore.py "$W/s-$n" "$R" "$T" "$o" --vista strada --sole ${l#*:} --campioni 14 --misura 440x440 "$@" 2>&1 | grep -E '^[0-9]+ [0-9.]+ s|Error' || true
  ffmpeg -v error -y -framerate 24 -i "$o/%05d.png" -vf tile=6x4 -frames:v 1 -c:v libwebp -pix_fmt yuva420p -quality 82 "public/filmati/strada-$n-${l%:*}.webp"
  ffmpeg -v error -y -framerate 24 -i "$o/%05d.png" -vf scale=iw/2:-2:flags=lanczos,tile=6x4 -frames:v 1 -c:v libwebp -pix_fmt yuva420p -quality 82 "public/filmati/strada-$n-${l%:*}-tv.webp"
  python3 - "$o/misure.json" src/world/persone.json "$n-${l%:*}" <<'P'
import json,os,sys
a,b,k=sys.argv[1:]; d=json.load(open(b)) if os.path.exists(b) else {}; m=json.load(open(a)); d[k]={q:round(v,4) for q,v in m.items()}; open(b,'w').write('{\n'+',\n'.join(f'  {json.dumps(q)}: {json.dumps(d[q])}' for q in sorted(d))+'\n}\n')
P
  echo "$n ${l%:*} pronto"
done; done; done
