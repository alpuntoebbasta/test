# Allenamento

Web app per iPhone per segnare allenamenti e peso nel Google Sheet "Ricettario Fitness" senza aprire il foglio.

- **Allenamento:** mostra la sessione del giorno presa dalla scheda Diario. Per ogni esercizio ci sono il carico consigliato e le ripetizioni della volta scorsa. Si regola con + e −, poi si tocca Salva.
- **Peso:** segna la pesata nella settimana giusta della scheda Peso. Il lunedì si aggiungono anche i valori della bilancia.
- **Corpo libero:** l'interruttore in alto mostra gli esercizi sostitutivi e li segna nel Diario con la nota "corpo libero".
- **Senza rete:** i salvataggi restano sul telefono e partono appena torna la connessione.

## File

| File | A cosa serve |
| --- | --- |
| `index.html`, `app.js`, `style.css` | L'app |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installazione sulla schermata Home e uso offline |
| `apps-script/Code.gs`, `apps-script/appsscript.json` | Lo script da incollare nel Google Sheet: legge e scrive Diario e Peso |

## Installazione (una volta sola)

### 1. Lo script nel Google Sheet

1. Apri il Ricettario Fitness e vai su **Estensioni > Apps Script**.
2. Cancella il contenuto di `Codice.gs` e incolla tutto `apps-script/Code.gs`.
3. Vai su **Impostazioni progetto** (l'icona a ingranaggio):
   - in **Fuso orario** scegli `(GMT+01:00) Roma`;
   - in fondo, alla voce **Proprietà script**, aggiungi una proprietà con nome `TOKEN` e come valore una chiave segreta lunga, ad esempio quattro parole a caso con qualche numero. Annotala: ti serve al punto 3.
4. In alto a destra fai **Esegui il deployment > Nuovo deployment**. Scegli come tipo **App web**, poi:
   - Esegui come: **Me**;
   - Chi ha accesso: **Chiunque**.
5. Autorizza l'accesso quando Google lo chiede. Se compare "Google non ha verificato l'app", tocca **Avanzate > Vai a … (non sicuro)**: lo script è tuo.
6. Copia l'**URL dell'app web**, quello che finisce con `/exec`.

Senza la chiave segreta lo script non risponde, quindi conoscere l'URL non basta per leggere o scrivere i tuoi dati.

### 2. L'app su GitHub Pages

1. Carica tutti i file di questa cartella nel repository GitHub, con `index.html` nella cartella principale.
2. Nel repository vai su **Settings > Pages**, in **Branch** scegli `main` e la cartella `/ (root)`, poi salva.
3. Dopo un minuto l'app è online all'indirizzo `https://TUONOME.github.io/NOME-REPOSITORY/`.

### 3. Sull'iPhone

1. Apri l'indirizzo di GitHub Pages con **Safari**.
2. Tocca **Condividi > Aggiungi alla schermata Home**. Comparirà l'icona "Allenamento".
3. Apri l'app dalla Home e, in **Impostazioni**, incolla l'URL dello script e la chiave segreta. Poi tocca **Salva e prova**.

## Aggiornare l'app

- **Modifiche all'app** (`app.js`, `style.css`, `index.html`): carica i file nuovi su GitHub e cambia `VERSION` in `sw.js` (per esempio `allenamento-v2`), così l'iPhone scarica la versione nuova.
- **Modifiche a `Code.gs`:** incollale in Apps Script, poi **Esegui il deployment > Gestisci deployment**, tocca la matita e scegli **Versione: Nuova versione**. L'URL resta lo stesso.

## Note

- L'app si basa sulle colonne attuali delle schede Diario (A-M) e Peso (A-J). Se aggiungi o sposti colonne, va aggiornato `Code.gs`.
- Prima di salvare, lo script controlla che nella riga ci sia ancora lo stesso esercizio. Se nel frattempo il Diario è cambiato, l'app ti chiede di ricaricare invece di scrivere nel posto sbagliato.
