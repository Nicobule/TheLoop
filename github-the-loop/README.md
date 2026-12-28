# The Loop

Installazione video di Nicolò Bulegato, in versione navigabile da telefono e computer.

Uno spazio nero fatto di punti, una nicchia illuminata, un monitor a tubo catodico e un cubo su cui sedersi. Quando il video finisce, chi guarda sviene e si risveglia all'inizio. Il giro continua finché non ci si alza.

**Attenzione:** l'opera contiene luci intermittenti e simula uno svenimento. Con l'opzione "riduci movimento" del dispositivo gli effetti sono attenuati.

## Comandi

| | Computer | Telefono |
|---|---|---|
| Camminare | WASD o frecce, Maiusc per andare più veloci | Cerchio in basso a sinistra |
| Guardarsi intorno | Trascinare | Trascinare |
| Sedersi | Clic sul cubo, oppure E | Toccare il cubo o "Siediti" |
| Alzarsi | Esc, oppure E | "Alzati" |
| Volume | Trascinare le manopole del monitor, rotella, + e - | Trascinare le manopole del monitor |

## Privacy

Nessun cookie, nessuna statistica, nessuna richiesta a servizi esterni. I dettagli sono in [privacy.html](privacy.html).

## Com'è fatto

Sito statico, senza compilazione: basta pubblicare questa cartella. Usa [three.js](https://threejs.org), incluso in `vendor/`.

| File | Contenuto |
|---|---|
| `js/main.js` | Movimento, seduta, svenimento, comandi |
| `js/ambiente.js` | Nicchia, cubi, luci |
| `js/nuvola-dati.js`, `js/nuvola.js` | Point cloud |
| `js/televisore.js` | Monitor, effetto CRT, manopole |
| `js/suono.js` | Audio |
| `media/` | Video e immagini |

Per provarlo in locale serve un piccolo server web: aprire `index.html` con un doppio clic non funziona.

## Diritti

Video, immagini, testi e codice dell'opera sono di Nicolò Bulegato, tutti i diritti riservati. three.js è distribuito con licenza MIT. Vedi [LICENSE](LICENSE).
