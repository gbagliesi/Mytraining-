# Filmati delle strade

Le strade di Filmata si calcolano con Blender (modulo Python `bpy`), con modelli, materiali e cieli di Poly Haven (licenza CC0).

1. `uv venv --python 3.13 .venv && uv pip install bpy==5.3.1`
2. `python scarica.py risorse` (circa 1,2 GB, riprende da solo)
3. `python quote.py risorse` (quote vere del terreno, per i rilievi)
4. `python filma.py sardegna risorse fotogrammi/sardegna --gpu` (un file a fotogramma: rilanciandolo riprende)
5. `./monta.sh fotogrammi/sardegna sardegna.mp4`

Istruttori: con `npm run dev` attivo, `./istruttori.sh risorse texture lavoro [--gpu]` esporta le pose dall'app (`posa.mjs`), le calcola (`istruttore.py`, circa 25 s a immagine su 4 processori) e scrive i fogli in `public/filmati`. `texture` contiene le immagini di `ara3d-data/assets/textures` più quelle generate dentro i GLB di `tools/assets/bake.cjs`.

`base.py` contiene i mattoni comuni; ogni scena è un file con `build()`. Prova veloce: `--da 700 --a 701 --misura 960x540 --campioni 24`.

Dati aperti da citare: rilievi Terrain Tiles; foto aeree della Provincia autonoma di Bolzano (ortofoto 2023, CC BY 4.0) e SWISSIMAGE (© swisstopo). `python aeree.py risorse` le scarica (serve per `dolomiti` e `lemano`).

Stato (30 dicembre 2026): Sardegna approvata e in calcolo sul Mac; Dolomiti (`dolomiti.py`, `case.py`) prime immagini; Lemano (`lemano.py`) approvato: tutte e tre in coda sul Mac (`~/lavoro/mytraining-filmati`, prerelease `filmati`). Istruttori fatti. Quando arriva un filmato: metterlo in `public/filmati/<scena>.mp4`, un fotogramma in `public/scene/<scena>.webp`, la scena in `FILMED` (`src/world/filmati.ts`) e la fonte delle foto aeree in `public/licenze.txt`.
