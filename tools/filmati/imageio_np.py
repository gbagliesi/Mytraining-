"""Legge un'immagine come matrice (riga 0 in alto) senza librerie esterne."""
import bpy, numpy as np, os
def load(path):
    i = bpy.data.images.load(os.path.abspath(path)); w, h = i.size; a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a); bpy.data.images.remove(i); return (a.reshape(h, w, 4)[::-1, :, :3] * 255).astype(np.uint8)
