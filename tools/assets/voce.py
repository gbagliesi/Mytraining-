"""Legge da stdin [{text, voice, speed, out}] e scrive un MP3 per frase. Usato da voce.mjs."""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from kokoro_onnx import Kokoro

folder = sys.argv[1]
kokoro = Kokoro(f"{folder}/kokoro-v1.0.onnx", f"{folder}/voices-v1.0.bin")


def encode(job, wave, rate):
    # Every sentence at the same loudness, with a breath of silence at the end so that the last vowel is not cut.
    wave = np.concatenate([wave, np.zeros(int(rate * 0.12), dtype=wave.dtype)])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-",
                    "-af", "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=7,aresample=24000", "-c:a", "libmp3lame", "-b:a", "48k", job["out"]],
                   input=wave.astype(np.float32).tobytes(), check=True)


with ThreadPoolExecutor(3) as pool:
    done = []
    for job in json.load(sys.stdin):
        wave, rate = kokoro.create(job["text"], voice=job["voice"], speed=job["speed"], lang="it")
        done.append(pool.submit(encode, job, wave, rate))
    for d in done:
        d.result()
