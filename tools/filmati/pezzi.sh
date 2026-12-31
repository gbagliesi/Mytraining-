#!/bin/sh
# Taglia un filmato lungo, già montato con monta.sh, in pezzi da 8 secondi che l'app incolla uno dopo l'altro: pezzi.sh <giro.mp4> <scena>  ->  public/filmati/<scena>/
set -e; D="$(dirname "$0")/../../public/filmati/$2"; mkdir -p "$D"; rm -f "$D"/p*.m4s "$D"/inizio.mp4 "$D"/giro.m3u8
ffmpeg -y -loglevel error -i "$1" -map 0:v -c copy -f hls -hls_time 8 -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename inizio.mp4 -hls_segment_filename "$D/p%03d.m4s" "$D/giro.m3u8"
ls "$D" | wc -l; du -sh "$D"
