#!/bin/bash
# istruttori.sh <risorse> <texture dei personaggi> <cartella di lavoro> [opzioni di istruttore.py, per esempio --gpu]
# Tutti gli istruttori su tutte le macchine: pose dall'app (serve `npm run dev`), 24 immagini a giro, quattro fogli 3x2 in public/filmati. Riprende da dove era.
set -e; cd "$(dirname "$0")/../.."; R=$1; T=$2; W=$3; shift 3
for k in bike elliptical treadmill rower; do for c in giulia marco; do
  n=$c-$k; [ -f "$W/$n/posa.json" ] || node tools/filmati/posa.mjs $c $k "$W/$n"
  ${PY:-python} tools/filmati/istruttore.py "$W/$n" "$R" "$T" "$W/$n/immagini" --campioni 32 --misura 1280x800 "$@" | grep -E '^[0-9]+ [0-9.]+ s|Error' || true
  for q in 1280:800: 960:600:-tv; do IFS=: read -r l a x <<< "$q" # quattro fogli 3x2, sempre sotto i 4096 punti che i televisori accettano
    ffmpeg -v error -y -framerate 24 -i "$W/$n/immagini/%05d.jpg" -vf "scale=$l:$a:flags=lanczos,tile=3x2" -start_number 0 -c:v libwebp -quality 80 -f image2 "public/filmati/$n$x-%d.webp"; done
  echo "$n pronto"
done; done
