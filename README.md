# Mytraining

App di allenamento per cyclette, tapis roulant, ellittica e vogatore. Si pedala, corre o rema in scenari 3D o su riprese reali, insieme a un istruttore che guida il programma. Funziona nel browser, si installa come PWA su iPad e Android e ha una piccola app per Fire TV Stick.

## Stato

Versione 0.7.0. Le novità sono in [CHANGELOG.md](CHANGELOG.md).

Provato qui: calcoli, protocolli Bluetooth simulati, interfaccia su schermi da telefono, tablet e TV, uso senza rete, compilazione dell'app per la Stick.

**Da provare su dispositivi veri:**

- [ ] Cyclette Toputure: collegamento e lettura di velocità, cadenza e watt.
- [x] Ellittica skandika Ares, 30 dicembre 2026: l'allenamento parte e più/meno cambiano la resistenza. Si presenta come HT più dieci cifre e usa il protocollo Delightech (`src/core/delightech.ts`), variante vecchia: pagine 0x20 e 0x30, senza watt, livello non riferito (l'app mostra quello chiesto, non quello cambiato dalla console).
- [ ] Voce registrata e nuovi riquadri di ritmo e battito (0.2.0): giudizio a orecchio e a occhio sulla macchina.
- [x] Pixel Watch 5: battito ricevuto dalla Fire TV Stick. Da provare il ricollegamento automatico su Chrome.
- [x] Fire TV Stick, 30 dicembre 2026: installazione, Bluetooth con ellittica Ares e Pixel Watch.
- [ ] Fire TV Stick: il 3D non è praticabile (meno di un'immagine al secondo, 30 dicembre 2026). Dalla 0.2.3 la scena è filmata con `tools/assets/filma.mjs` (strada: video; istruttore: fogli di immagini con `tools/filmati/istruttori.sh`, perché il video nel riquadro sulla Stick non si vedeva): da provare riquadro, fluidità e prontezza del telecomando.
- [ ] Un percorso reale completo di Van Gestel, in particolare quelli in AV1 su iPad.
- [ ] Fluidità del 3D su iPad e Android: qui non c'è una scheda grafica.

### Riprendere il lavoro

Partire dall'elenco qui sopra. Poi, in ordine di utilità: guscio nativo per iPad, altri scenari, esportazione delle statistiche dalla TV.

## Dispositivi

| Dispositivo | Come si usa | Bluetooth |
|---|---|---|
| Android | Chrome, poi Installa app | Sì |
| iPad | Safari per usarla senza collegamenti, oppure [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) (gratuito) | Solo con Bluefy: Safari non ha Web Bluetooth |
| Fire TV Stick con Fire OS | App da installare con Downloader, vedi [docs/FIRETV.md](docs/FIRETV.md) | Sì, dall'app |
| Computer | Chrome o Edge | Sì |

**Pixel Watch:** dalle impostazioni rapide apri Fitness connesso e scegli Connetti, poi nell'app Attrezzi, Collega il battito. L'orologio trasmette solo il battito: i passi vengono dalla macchina o da una stima.

**Senza Bluetooth** si può seguire l'istruttore a ritmo. Si salvano tempo, battito se c'è e calorie stimate, non la distanza.

## Sviluppo

Serve Node 22 o successivo.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # prove automatiche
npm run build      # controllo dei tipi e sito in dist/
npm run preview    # prova la versione finale, compreso l'uso senza rete
```

App per la Stick: `cd android && gradle assembleRelease`. Fotografie di controllo: `tools/dev/schermate.mjs` per l'interfaccia, `tools/dev/scatta.mjs` per il 3D.

**Pubblicazione:** `pubblica.yml` prova, compila e mette online il sito da `main`. Una volta sola, in Settings, Pages, scegliere **GitHub Actions** come Source. `firetv.yml` compila l'app per la Stick e la allega alla release `firetv`.

La chiave in `android/` è pubblica di proposito: serve solo a poter aggiornare l'app sopra quella già installata, e non prova chi l'ha compilata.

## Com'è fatto

| Cartella | Contenuto |
|---|---|
| `src/core` | Calcoli e formati, senza interfaccia: FTMS, iConsole+, sensori, sessione, programmi, livelli, archivio |
| `src/plugins` | Un driver per ogni famiglia di macchine e il gestore dei collegamenti |
| `src/ble` | Web Bluetooth e ponte verso l'app per Fire TV |
| `src/app` | Motore dell'allenamento, stato, telecomando, aggiornamenti |
| `src/coach` | Frasi e voce dell'istruttore |
| `src/film` | Riprese reali: importazione, GPX, velocità legata al movimento |
| `src/world` | Mondo 3D (three.js): scenari, persone, macchine, vegetazione |
| `src/ui` | Schermate (React) |
| `android` | App per Fire TV: finestra a schermo intero sul sito, più Bluetooth e voce |
| `tools/assets` | Script che hanno prodotto modelli e texture |

I dati restano sul dispositivo. L'app non ha server né account. Da Profilo si salva e si ripristina una copia.

## Estendere

**Livelli:** un pacchetto è un file JSON con nuovi programmi, da installare in Programmi. Esempio: [livelli-dolomiti.json](public/esempi/livelli-dolomiti.json). Ogni blocco ha fase, durata in secondi, intensità (1 è il ritmo sostenibile a lungo) e, se serve, cadenza e pendenza.

**Macchine:** un plugin è un file JSON che descrive i messaggi Bluetooth, da installare in Attrezzi. Non contiene codice, quindi non può fare altro. Esempio: [plugin-cyclette.json](public/esempi/plugin-cyclette.json). Protocolli più complessi si scrivono in TypeScript in `src/plugins`, seguendo `api.ts`.

**Riprese reali:** tre modi.

- Un percorso di [Fred Van Gestel](https://cycling.vangestel.online/indoor/videos/), importando lo ZIP (0,8-11 GB). La licenza è CC BY-NC-SA 4.0: uso non commerciale, citando l'autore. Quasi tutti sono in AV1, che alcuni dispositivi non leggono; in H.264 ci sono Menée 1, 2, 3 e Col de Pennes.
- Un video proprio, con il GPX se c'è.
- Un collegamento YouTube, mostrato nel lettore ufficiale.

## Licenze di terzi

- Cieli: fotografie HDR di [Poly Haven](https://polyhaven.com) (CC0), convertite con `tools/assets/cielo.py`.
- Filmati dei percorsi: piante, rocce e materiali di Poly Haven (CC0); rilievi [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), che usano dati Copernicus EU-DEM, SRTM ed ETOPO1. Foto aeree delle Dolomiti: Provincia autonoma di Bolzano, ortofoto 2023 (CC BY 4.0), modificate. Foto aeree del Lemano: SWISSIMAGE, © swisstopo, modificate.
- Voce dell'istruttore: registrazioni prodotte con [Kokoro-82M](https://github.com/hexgrad/kokoro) (Apache 2.0). Si rigenerano con `node tools/assets/voce.mjs <python> <cartella modello>` ogni volta che cambia una frase; una frase senza registrazione usa la voce del dispositivo.
- Personaggi: [ara3d](https://github.com/olatunde85/3d-gen) (MIT), da MakeHuman (CC0).
- Movimenti: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."
- Alberi, rocce, fiori, prato e terra: [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT).
- Carattere: Archivo (SIL OFL 1.1).
- Testi completi in [public/licenze.txt](public/licenze.txt).

I protocolli sono stati riscritti da zero e confrontati con pyftms (FTMS), iconsole-bike-client, gli appunti di vmedea e qdomyos-zwift (iConsole+ e console HT). Per le riprese si legge anche il formato di Incyclist.
