#!/bin/sh
# Monta i fotogrammi in un video che si ripete sfumando: monta.sh <cartella fotogrammi> <uscita.mp4> [bitrate in k, 5000]
set -e; D=$1; O=$2; K=${3:-5000}; T=$(ls "$D"/[0-9]*[0-9].jpg | wc -l | tr -d ' '); F=24; N=$((T-F))
ffmpeg -y -loglevel error -framerate 24 -i "$D/%05d.jpg" -filter_complex "[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,split=3[a][b][c];[a]trim=start_frame=$F:end_frame=$N,setpts=PTS-STARTPTS[m];[b]trim=start_frame=$N:end_frame=$T,setpts=PTS-STARTPTS[t];[c]trim=start_frame=0:end_frame=$F,setpts=PTS-STARTPTS[h];[t][h]xfade=transition=fade:duration=1:offset=0,setsar=1[x];[m][x]concat=n=2:v=1[v]" -map '[v]' -c:v libx264 -preset slow -crf 21 -maxrate ${K}k -bufsize $((K*2))k -pix_fmt yuv420p -profile:v high -level 4.1 -g 48 -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart "$O"
ls -la "$O"
