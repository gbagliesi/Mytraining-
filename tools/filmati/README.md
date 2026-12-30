# Filmati delle strade

Le strade di Filmata si calcolano con Blender (modulo Python `bpy`), con modelli, materiali e cieli di Poly Haven (licenza CC0).

1. `uv venv --python 3.13 .venv && uv pip install bpy==5.3.1`
2. `python scarica.py risorse` (circa 1,2 GB, riprende da solo)
3. `python quote.py risorse` (quote vere del terreno, per i rilievi)
4. `python filma.py sardegna risorse fotogrammi/sardegna --gpu` (un file a fotogramma: rilanciandolo riprende)
5. `./monta.sh fotogrammi/sardegna sardegna.mp4`

`base.py` contiene i mattoni comuni; ogni scena è un file con `build()`. Prova veloce: `--da 700 --a 701 --misura 960x540 --campioni 24`.

Dati aperti da citare: rilievi Terrain Tiles; foto aeree della Provincia autonoma di Bolzano (ortofoto 2023, CC BY 4.0). `python aeree.py risorse` le scarica (serve per `dolomiti`).

Stato (30 dicembre 2026): Sardegna approvata e in calcolo sul Mac; Dolomiti (`dolomiti.py`, `case.py`) prime immagini; da fare lago Lemano, istruttori realistici.
