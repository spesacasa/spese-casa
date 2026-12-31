# Spese Casa 4.0

PWA per le spese familiari: GitHub Pages + Google Apps Script + Google Sheet, accesso con Google.

## Messa in funzione (in quest'ordine)

### 0. Copie di sicurezza
- Nel foglio Google: **File → Crea una copia**.
- In Apps Script: salva in un file a parte **il codice attuale**.
- Nella vecchia app, da ogni telefono: **Storico → Scarica CSV** (spese ed entrate).

### 1. Script (backend)
1. Dal foglio: **Estensioni → Apps Script**.
2. Sostituisci il codice con `apps-script/Code.gs`.
3. Seleziona la funzione `setup`, premi **Esegui** e autorizza.
4. Nella scheda **Utenti** (colonne Email, Nome, Ruolo) aggiungi gli altri.
   Ruoli: `admin` (tutto), `membro` (legge e scrive), `readonly` (vede solo le righe col proprio nome).
5. **Distribuisci → Gestisci deployment → modifica → Nuova versione**, così l'URL non cambia.
   Impostazioni: *Esegui come* **Me**, *Chi ha accesso* **Chiunque**.

`setup` controlla le intestazioni (riga 2) di `Spese` ed `Entrate`, aggiunge in coda
le colonne `ID`, `Creato`, `Autore` e crea la scheda `Utenti`. I trigger esistenti restano validi.

### 2. Sito
Carica nel repository `index.html`, `style.css`, `app.js`, `sw.js`, `manifest.json`.
Le icone `icon-192.png` e `icon-512.png` restano quelle attuali.

### 3. Telefoni
Apri l'app, chiudila e riaprila, poi accedi con Google. La sessione dura 30 giorni.

## Note
- Categorie, metodi, tipi di entrata e membri si modificano nella scheda **Impostazioni** (colonne A-E, dalla riga 4).
- Togliere una riga da **Utenti** revoca subito l'accesso.
- Budget ed email del report sono impostazioni del singolo telefono.
- A ogni rilascio aggiorna il nome della cache in `sw.js`.
