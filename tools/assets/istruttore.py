"""Un ciclo di pedalata (passo, vogata) dell'istruttore in una sola immagine: python istruttore.py <cartella dei fotogrammi> <cicli filmati> <uscita.webp>
I fotogrammi li lascia `filma.mjs istruttore`. Il foglio è 6x4: src/ui/FilmedScene.tsx lo sfoglia al ritmo di chi si allena, senza decoder video."""
import sys, glob
from PIL import Image
src, cycles, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
files = sorted(glob.glob(src + '/*.jpg')); n = len(files) - 8; per = n / cycles; W, H, N = 640, 400, 24
at = lambda p: Image.open(files[round(per * (1 + p))]).convert('RGB').resize((W, H), Image.LANCZOS)
sheet = Image.new('RGB', (W * 6, H * 4))
for i in range(N):
    f = at(i / N)
    if i >= N - 4: f = Image.blend(f, at(i / N - 1), (i - N + 5) / 5)  # il ciclo si chiude senza scatto
    sheet.paste(f, ((i % 6) * W, (i // 6) * H))
sheet.save(out, quality=80, method=6)
