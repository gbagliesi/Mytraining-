"""Cielo fotografico per uno scenario: python cielo.py ingresso.hdr uscita.webp luminanza [colore] [qualità]
Tiene la metà sopra l'orizzonte, mette il sole al centro e comprime la luce con c/(1+c). Colore 1 lascia le tinte come sono. Serve: numpy, opencv-python-headless, pillow.
Sorgenti (CC0): https://polyhaven.com/hdris/skies/pure-skies, formato HDR 4k."""
import sys, cv2, numpy as np
from PIL import Image
src, out, level, tint, q = sys.argv[1], sys.argv[2], float(sys.argv[3]), float((sys.argv + ['1'])[4]), int((sys.argv + ['1', '80'])[5] if len(sys.argv) > 5 else 80)
i = cv2.imread(src, -1)[:, :, ::-1]; h, w = i.shape[:2]; sky = i[:h // 2]
blur = cv2.GaussianBlur(np.minimum(sky.sum(2), 3e4), (0, 0), w / 400); y, x = np.unravel_index(blur.argmax(), blur.shape)
print('altezza del sole', round(90 - 180 * (y + .5) / h, 1), 'gradi')
sky = np.roll(sky, w // 2 - x, 1); lum = sky @ np.array([.2126, .7152, .0722]); sky = np.maximum(lum[..., None] + (sky - lum[..., None]) * tint, 0) * (level / np.median(lum[h // 4:])); print('orizzonte', sky[-20:].mean((0, 1)).round(2), 'zenit', sky[:40].mean((0, 1)).round(2))
v = sky / (1 + sky); v = np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-6) ** (1 / 2.4) - .055)
Image.fromarray((np.clip(v, 0, 1) * 255 + .5).astype('uint8')).save(out, quality=q, method=6)
