# Filmati delle strade

Le strade di Filmata si calcolano con Blender (modulo Python `bpy`), con modelli, materiali e cieli di Poly Haven (licenza CC0).

1. `uv venv --python 3.13 .venv && uv pip install bpy==5.3.1`
2. `python scarica.py risorse` (circa 1,2 GB, riprende da solo)
3. `python quote.py risorse` (quote vere del terreno, per i rilievi)
4. `python filma.py sardegna risorse fotogrammi/sardegna --gpu` (un file a fotogramma: rilanciandolo riprende)
5. `./monta.sh fotogrammi/sardegna sardegna.mp4`

Istruttori: con `npm run dev` attivo, `./istruttori.sh risorse texture lavoro [--gpu]` esporta le pose dall'app (`posa.mjs`), le calcola (`istruttore.py`, circa 25 s a immagine su 4 processori) e scrive i fogli in `public/filmati`. `texture` contiene le immagini di `ara3d-data/assets/textures` più quelle generate dentro i GLB di `tools/assets/bake.cjs`.

Avatar e istruttori dentro la strada: con `npm run dev -- --port 5180` attivo, `PORTA=5180 ./persone.sh risorse texture lavoro [--gpu]` calcola 24 immagini da dietro per persona, macchina e luce (circa un'ora in tutto su 4 processori; riprende da dove era) e scrive fogli `strada-*.webp` e `src/world/persone.json`. Il punto della strada dove metterli viene da `tracce.py <scena> <risorse> public/filmati/<scena>.json` per i filmati Blender (scrive anche la mappa del percorso in `src/world/percorsi.json`) e da `node tools/assets/filma.mjs tracce <costa|alpi>` per gli altri: va rifatto se cambia la strada o la telecamera. Il lato del sole di ogni strada sta in `SUN` di `src/world/filmati.ts`.

`base.py` contiene i mattoni comuni; ogni scena è un file con `build()`. Prova veloce: `--da 700 --a 701 --misura 960x540 --campioni 24`.

Dati aperti da citare: rilievi Terrain Tiles; foto aeree della Provincia autonoma di Bolzano (ortofoto 2023, CC BY 4.0) e SWISSIMAGE (© swisstopo). `python aeree.py risorse` le scarica (serve per `dolomiti` e `lemano`).

Anelli da 2 km (`anello_sardegna.py`, `anello_dolomiti.py`, `anello_lemano.py`): strada chiusa (`Ring` in `base.py`), un giro di 12343 fotogrammi più 24 per la dissolvenza. `filma.py` mette solo le piante che si vedono dal pezzo in calcolo (`--da`, `--a`), sempre le stesse: conviene quindi calcolare a pezzi di 150 fotogrammi. Poi `monta.sh` con tutti i fotogrammi, `pezzi.sh giro.mp4 <scena>` per tagliare il video in `public/filmati/<scena>/`, `tracce.py anello_<scena> risorse public/filmati/<scena>.json` per persone e mappa, e la scena in `RINGS` (`src/world/filmati.ts`). L'app incolla i pezzi senza stacchi (`src/world/giro.ts`).

Stato (1 gennaio 2027): Sardegna pubblicata nella 0.5.0, Dolomiti (`dolomiti.py`, `case.py`) nella 0.6.0, Lemano (`lemano.py`) nella 0.7.0; i tre anelli in calcolo sul Mac (`~/lavoro/mytraining-filmati`, prerelease `filmati`). Istruttori fatti. Quando arriva un filmato: metterlo in `public/filmati/<scena>.mp4`, l'anteprima con `./copertina.sh <scena> <secondo>` (per il sole a destra aggiungere `lato specchio`), la scena in `FILMED` (`src/world/filmati.ts`) e la fonte delle foto aeree in `public/licenze.txt`.
