# DomLoom 0.7.2 locale con il polyfill 1.1.2

Verifica del 19 dicembre 2026. La base di confronto è la copia locale 0.7.2 con le modifiche già presenti prima dell'integrazione. Sul registry npm il tag next indicava 1.1.2, latest indicava 1.1.1. Il requisito è ora ^1.1.2. Il lockfile usa la 1.1.2 con integrità verificata rispetto al registry. Nessuna pubblicazione.

## Input su Chrome 159.0.8154.108

Con il solo aggiornamento della dipendenza, una delle due esecuzioni per percorso di test/opening.browser.mjs ha perso la settima selezione. Le tracce distinguono tre casi.

- Un mapper già pubblicato può ignorare la riapertura di una lista flottante. Il compositor verifica l'apertura alla cattura del gesto e conserva la decisione fino al rilascio. Il nuovo test in test/compositor.test.mjs fallisce sulla base con NO_TARGET.
- Quando la lista si chiude e si riapre con più risultati, sul polyfill la scala verticale temporanea di 1,43551 ha portato il centro dell'opzione a y 739,49. Alla pressione il contenitore ha ricevuto il click. Ora la lista può scorrere all'altezza precedente durante la riapertura, poi recupera l'altezza naturale e viene riallineata al campo. La misura del nuovo elenco va fatta dopo showPopover, quando ha un box.
- Una prima pressione può arrivare direttamente sul canvas con la sorgente ancora scalata. Solo per la lista flottante attiva della combobox, se la pressione primaria non è già stata gestita, DomLoom cerca l'opzione nel rettangolo di layout visibile e conserva la presa. Escape prima del rilascio annulla la scelta.

Con il solo intervento sul mapper, cinque serie native riuscite. Sul polyfill due errori di selezione, due timeout di avvio e una serie riuscita. Una prima soluzione basata sul prossimo frame della sorgente ha superato cinque serie, ma con la verifica estesa una serie su cinque ha ancora perso la selezione e una è andata in timeout. Dopo il passaggio alla durata dell'apertura e la correzione della prima pressione, 35 caricamenti diagnostici con otto selezioni ciascuno sul polyfill hanno superato la prova. Questa serie aggiuntiva esclude i details. Una prova con 35 opzioni e 20 pressioni di ArrowDown ha verificato scroll ed Enter su entrambi i percorsi.

## Safari su iPad fisico

BoilieLab è stato compilato in una copia temporanea con dati di prova. Il menu WebGPU sul percorso polyfill misurava 1570 × 140 con viewport 1194 × 748, DPR 2 e limite 30 fps. Gli identificativi sono quelli dei moduli caricati da Safari.

| Bundle | Intervento |
| --- | --- |
| index-Ca-TmUPa.js | 1.1.1 con DomLoom invariato |
| index-C4y2mZaw.js | 1.1.2 con DomLoom invariato |
| index-BdwA38eI.js | 1.1.2 con attesa sperimentale di 32 ms per la copia |
| index-BXIuhkv3.js | 1.1.2 con una revisione intermedia della combobox, per il test delle unità |

Tre cicli del catalogo per versione, 48 ↔ 390 px CSS e 96 ↔ 780 pixel bitmap. Con soglia di correlazione del testo 0,20 il video della 1.1.1 mostra quattro frame anomali su 827, a 1,775, 5,052, 6,662 e 8,287 s. Sulla 1.1.2 zero su 820, minimo 0,354. Nel dialog della 1.1.2 il titolo conserva un'altezza di 30 px in tutti gli 816 frame normalizzati a 1194 × 834, su tre cicli. La prova misura il titolo.

Con due comandi touch distinti, 8/8 pressioni ordinarie e 6/6 rapide hanno generato un click singolo sul pulsante interno. Il pointerdown più precoce è arrivato 9 ms dopo il toggle. Il listener di prova ha bloccato l'aggiornamento. In tre prove di chiusura forzata 35 ms dopo il down, con pressione di 240 ms, il rilascio è arrivato al pulsante e il click al paragrafo non interattivo. Nessuna attivazione di un altro controllo osservata. Non si può estendere la conclusione a qualunque layout.

Con due righe da 100 g di mais, scroll, tap al centro, secondo tap e freccia, la selezione di mg ha generato un change per riga e nessuna chiamata a showPicker. Nel filmato di sistema campionato non è comparso il doppio menu. Il difetto segnalato resta non riprodotto. Nessuna modifica a selects.js.

## Navigazione

Le serie iniziali a 0,9 s sono state eseguite nell'ordine 1.1.1, 1.1.2, 32 ms e 1.1.2. Per ogni tap si considera il massimo intervallo tra getCurrentTexture del menu nei primi 900 ms. Un intervallo di fase deve essere interamente prima dell'inserimento o interamente dopo il primo _step. Valori medi in ms sui cambi successivi al primo, esclusi i tap sulla sezione corrente.

| Variante | n | Prima | Dopo | Intera | Primo movimento curl | HTML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.1.1 | 5 | 46,6 | 40,2 | 48,8 | 404,4 | 1645,6 |
| 1.1.2 | 10 | 50,0 | 44,3 | 51,6 | 378,1 | 1621,2 |
| 32 ms | 5 | 50,4 | 47,8 | 53,4 | 359,0 | 1601,4 |

A 2,3 s la pausa massima media sull'intera finestra è 50,6 ms con 1.1.2 e 48,0 ms con 32 ms, cinque cambi per parte. Su Catalogo → Ricettario le copie di library-controls e catalog-disclosure risultavano disponibili senza codifica prima dell'inserimento. Su Editor → Catalogo rimane una codifica in entrambe le versioni. Il riuso in _copy dipende da canvas, versione della sorgente, contatore delle modifiche, densità e dimensioni. La traccia esterna registra tempi, identità e metadati delle copie restituite. Non attribuisce ogni invalidazione a una mutazione DOM precisa.

Due filmati senza sonde GPU, sei tap per variante, mostrano in entrambi i casi intervalli fino a 92 ms fra variazioni nell'area del tap nei primi 350 ms. Soglia dello 0,6% di pixel con variazione di luminanza superiore a 12 su 230 × 66 pixel. Anche il resto del menu può contribuire alla misura. Le chiamate GPU non misurano la presentazione. Il campione non dimostra un miglioramento costante. Restano i 500 ms originali, la scansione, la copia separata e il limite fps. Nessuna patch sperimentale del polyfill.

La prova delle unità ripetuta sul bundle finale index-DUQrPGWg.js ha dato lo stesso esito. Due cambi da g a mg, nessuna chiamata a showPicker, nessun doppio menu osservato nel campionamento del video finalUnit.mp4.

## Verifiche aggiuntive e limiti

Su Safari iPad la fixture opening servita dai sorgenti finali ha registrato otto selezioni di Salmon extract su otto, con otto eventi change. Lo script ha inviato eventi input per filtrare e tap reali tramite WebDriver. È una verifica del tocco dopo il filtro, senza tastiera virtuale.

Nelle cinque serie Chrome successive alla correzione della lista, le selezioni sono arrivate in entrambi i percorsi. In una serie sul polyfill il primo pulsante dei details non ha ricevuto il click. Una traccia separata riproduce un errore di misura del driver. Il centro della sorgente temporaneamente scalata era y 282,74, con un pulsante alto 98,81 px, contro un centro di layout intorno a y 136,5. Il click è arrivato al div nella posizione richiesta. In 100 aperture isolate non abbiamo riprodotto il problema. Ora il test converte il box del pulsante da coordinate della sorgente a pixel CSS del canvas, senza aspettare il ridisegno. Verifica un solo click sul pulsante atteso. La pressione sulla combobox usa ancora il box originale di Playwright.

Le due serie con sonde sulle copie seguono gli ordini 1.1.2 → 32 ms a 0,9 s e 32 ms → 1.1.2 a 2,3 s. A 0,9 s, per ciascuna variante, un passaggio Catalogo → Ricettario su due ha richiesto due codifiche prima dell'inserimento. Nessuna su due a 2,3 s. Su 72 tap complessivi, inclusi i primi cambi e i tap sulla sezione corrente, nessuna destinazione errata. Le prove a 0,9 s con e senza sonde sulle copie sono distinte nel CSV.

Le misure locali sono in /tmp/loom112/evidence. Il CSV distingue nav, short e long. I filmati in /tmp/loom112/ipad sono original.mp4, release.mp4, dlg112.mp4, film8-base.mp4, film8-fast.mp4 e unitsFull.mp4. Le copie di lavoro e i video sono temporanei. Non usare le registrazioni parziali units.mp4 e confirm.mp4.

## Stato delle suite

100 test unitari, verifica TypeScript, 24 controlli select, 14 dialog e 50 pagina riusciti. La suite pagina finale ha superato i 15 controlli nativi ed è scaduta nell'attesa di WebGPU all'avvio del percorso polyfill. Eseguiti separatamente, i 20 controlli pagina sul polyfill e i 15 controlli di conservazione della pagina sono passati.

Dopo la conversione delle coordinate nei details, cinque ricaricamenti completi della fixture per percorso hanno superato tutte le asserzioni, comprese 40 selezioni e 40 pressioni sui details per percorso. Con cinque avvii del comando che esegue entrambi i percorsi, cinque serie native riuscite e due su cinque sul polyfill. Tre attese di 30 s scadute. Il log iniziale non distingue l'attesa di WebGPU da quella del toggle. Il test ora riporta la fase, il renderer e gli eventuali eventi loom-fallback in caso di errore. Nessun aumento dei timeout e nessun retry nel test.

Infine, cinque processi consecutivi con `node test/opening.browser.mjs --polyfill` eseguiti da soli hanno superato 5/5 serie complete, 40 selezioni e 40 pressioni sui details. Questo risultato non spiega i timeout delle esecuzioni combinate. I log accept, reload5 e isolated5 conservano le tre serie distinte.

## Controllo finale della release

Nella sessione seriale del 19 dicembre sono passati npm test (100), test:types, build, test:opening su entrambi i percorsi e test:startup (18 su 18, hardware e software). Non abbiamo riprodotto i timeout precedenti in questa sessione. La causa non è stata isolata. L'archivio npm installato in un progetto pulito risolve la 1.1.2 e contiene gli stessi sorgenti, tipi, README e skill del checkout.
