# Quaderno — guida

Quaderno è un'app per note, taccuini, attività e promemoria.
- **Sui PC Windows** è un programma, `Quaderno.exe`: si apre con un doppio clic, nella sua finestra.
- **Sul telefono** si apre da un indirizzo web e si aggiunge alla schermata Home.

**Le note vengono salvate nel tuo OneDrive**, nella cartella **App › Quaderno**, e sono le stesse su tutti i dispositivi. Non passano da altri server.

Finché i passi qui sotto non sono fatti, Quaderno funziona solo con **"Usa solo su questo dispositivo"**: le note restano su quel PC.

## Le cartelle

```
QUADERNO\
  Quaderno-app\   l'app vera e propria (sono i suoi file che vanno su GitHub)
  exe\            il necessario per costruire Quaderno.exe (build.ps1, Quaderno.cs, prove)
  dist\           Quaderno.exe, pronto da usare
  docs\           progetto e piano di lavoro
```

---

## Preparazione (una volta sola)

Servono tre passi:
1. mettere l'app online per il telefono, con GitHub Pages (gratis);
2. registrare l'app presso Microsoft, per poter accedere a OneDrive (gratis);
3. scrivere il codice ricevuto da Microsoft in `config.js` e ricostruire l'exe.

### 1. Metti online la versione per il telefono (GitHub Pages)

1. Crea un account gratuito su <https://github.com/signup> (se non ce l'hai già). Il nome utente che scegli finisce nell'indirizzo del sito.
2. In alto a destra: **+** › **New repository**.
   - **Repository name**: `quaderno`
   - Visibilità: **Public**. Con l'account gratuito le pagine web funzionano solo così. Pubblico è solo il programma: le tue note non sono qui.
   - Clicca **Create repository**.
3. Nella pagina del repository clicca il link **uploading an existing file**.
4. Apri la cartella `Quaderno-app` in Esplora file, seleziona **tutto il suo contenuto** (Ctrl+A: i file e la cartella `icons`) e trascinalo nella pagina di GitHub. Non trascinare la cartella `Quaderno-app` stessa.
5. Aspetta che compaiano tutti i file, poi in fondo clicca **Commit changes**.
6. Vai su **Settings** › **Pages** (menu a sinistra). In **Branch** scegli `main` e la cartella `/ (root)`, poi **Save**.
7. Dopo 1–2 minuti il sito è online a `https://TUONOME.github.io/quaderno/`, dove `TUONOME` è il tuo nome utente GitHub.
8. **Annota l'indirizzo**, con la barra finale: serve al passo 2.
   Maiuscole e minuscole contano: se il repository si chiama `Quaderno`, l'indirizzo è `…github.io/Quaderno/`, e con `quaderno` minuscolo si ottiene "404". Vale anche sul telefono, dove la tastiera spesso cambia la prima lettera.

Online va solo il programma. Le note non sono lì.

### 2. Registra l'app presso Microsoft

1. Vai su <https://entra.microsoft.com> e accedi con **lo stesso account Microsoft del tuo OneDrive**.
   - Microsoft potrebbe chiederti di creare prima un account Azure gratuito. Durante la verifica può chiedere una carta di credito, ma per questo uso non si paga nulla.
2. Menu a sinistra: **Applicazioni** › **Registrazioni app** › **Nuova registrazione**.
3. Compila:
   - **Nome**: `Quaderno`. È anche il nome della cartella che comparirà in OneDrive (App › Quaderno).
   - **Tipi di account supportati**: *Account in qualsiasi directory organizzativa e account Microsoft personali*.
   - **URI di reindirizzamento**: scegli la piattaforma **Applicazione a pagina singola (SPA)** e scrivi `http://localhost:47213/`. Questo indirizzo serve a `Quaderno.exe`.
4. Clicca **Registra**.
5. Nella pagina che si apre copia l'**ID applicazione (client)**: è un codice come `1a2b3c4d-....`.
6. Vai su **Autenticazione** › nella sezione *Applicazione a pagina singola* clicca **Aggiungi URI**. Incolla l'indirizzo di GitHub del passo 1 (es. `https://TUONOME.github.io/quaderno/`), poi **Salva**.
   Alla fine devono esserci **due** indirizzi: `http://localhost:47213/` e quello di GitHub.
7. Vai su **Autorizzazioni API** › **Aggiungi un'autorizzazione** › **Microsoft Graph** › **Autorizzazioni delegate**. Cerca e spunta **Files.ReadWrite.AppFolder** e **Calendars.Read**, poi **Aggiungi autorizzazioni**.
   - Con **Files.ReadWrite.AppFolder** Quaderno vede **solo la sua cartella**, non il resto del tuo OneDrive.
   - Con **Calendars.Read** Quaderno può **leggere** il calendario di Outlook, per mostrarlo nel Calendario e nella Home. Non può modificarlo.

### 3. Inserisci il codice e aggiorna exe e GitHub

1. Apri `Quaderno-app\config.js` e incolla il codice tra le virgolette:
   ```js
   clientId: "1a2b3c4d-....",
   ```
2. Ricostruisci l'exe:
   1. **Chiudi Quaderno**, se è aperto: un exe in uso non si può sostituire.
   2. Apri la cartella `QUADERNO` in Esplora file. Clicca nella barra dell'indirizzo in alto, scrivi `powershell` e premi **Invio**: si apre una finestra blu o nera.
   3. Scrivi questo comando e premi **Invio**:
      ```powershell
      powershell -ExecutionPolicy Bypass -File exe\build.ps1
      ```
   4. Quando compare *"Creato …\dist\Quaderno.exe"*, il nuovo exe contiene il codice. Puoi chiudere la finestra.
3. Aggiorna GitHub. Nel repository `quaderno` clicca **Add file › Upload files**, trascina il file `config.js` e clicca **Commit changes**. Dopo un minuto il sito usa il nuovo codice.
4. Apri Quaderno e clicca **Accedi con Microsoft**. La prima volta Microsoft chiede il consenso e mostra "editore non verificato": è normale per un'app personale, puoi accettare.

> Ogni volta che cambi qualcosa in `Quaderno-app`, ripeti i punti 2 e 3, caricando su GitHub i file cambiati: l'exe contiene una copia dei file, e GitHub pure.

---

## Usarla

### Sui PC Windows

- Fai doppio clic su `dist\Quaderno.exe`. Si apre la finestra di Quaderno; chiudendola, Quaderno si chiude.
- **Su altri PC**: la cartella `QUADERNO` è già dentro OneDrive, quindi su ogni PC dove accedi a OneDrive trovi `QUADERNO\dist\Quaderno.exe`. Non serve installare nulla. Per comodità puoi creare un collegamento sul desktop (clic destro sull'exe › *Mostra altre opzioni › Invia a › Desktop*).
  Se invece copi l'exe in un'altra cartella, ricordati di ricopiarlo ogni volta che lo ricostruisci: la copia non si aggiorna da sola.
- **La prima volta su un PC** Windows può mostrare *"Windows ha protetto il PC"*, perché l'exe non è firmato. Clicca **Ulteriori informazioni › Esegui comunque**.
- Serve Microsoft Edge, che è già presente in ogni Windows 10 e 11. Quaderno usa un profilo di Edge tutto suo, separato dal tuo browser.
- Se compare *"la porta 47213 è già usata da un altro programma"*: un altro programma occupa l'indirizzo di Quaderno. Chiudilo, o riavvia il PC.

### Sul telefono

Apri l'indirizzo di GitHub (`https://TUONOME.github.io/quaderno/`), accedi con Microsoft, poi:
- **Android (Chrome)**: menu ⋮ › *Installa app* oppure *Aggiungi a schermata Home*.
- **iPhone/iPad (Safari)**: pulsante *Condividi* › *Aggiungi alla schermata Home*.

### Su un computer non tuo

Quando hai finito usa **menu del tuo nome › Esci**: la copia delle note su quel computer viene cancellata.

### Cambiare profilo

Per passare a un altro account Microsoft usa **menu del tuo nome › Cambia profilo…**:

- Quaderno salva su OneDrive le ultime modifiche, poi apre la pagina di Microsoft: scegli un account dall'elenco oppure **Usa un altro account**.
- Appena entri nel nuovo profilo, quello di prima viene scollegato: da quel dispositivo spariscono la copia delle sue note, i post-it, il blocco con PIN e gli accessi a calendario, To Do e Google. Le sue note restano nel suo OneDrive.
- Se torni indietro senza accedere, resti nel profilo di prima.
- Si usa un profilo alla volta. Sulla pagina di Microsoft l'account di prima può restare nell'elenco: su un computer non tuo usa **Esci**.

## Portare le note

- **Da Evernote**:
  1. Nell'app desktop di Evernote: clic destro sul taccuino › *Esporta* › formato **ENEX**.
  2. In Quaderno: **menu del tuo nome › Avanzate › Importa da Evernote** e scegli i file .enex.

  Ogni file diventa un taccuino. Vengono importati anche immagini, allegati, liste di controllo, tag e promemoria.
- **Dalla versione di Quaderno su Claude**:
  1. Apri Quaderno su Claude e usa *menu del tuo nome › Avanzate › Backup completo con immagini (.json)*. Con molte immagini ci vuole qualche minuto: lascia la pagina aperta finché compare "Backup salvato".
  2. Salva il file, per esempio in OneDrive.
  3. Qui usa *menu del tuo nome › Avanzate › Backup e ripristino › Ripristina da un file di backup…* e scegli quel file.

  Passano testo, taccuini, attività, promemoria, **immagini e allegati**: le immagini finiscono nella cartella `files` di OneDrive.
  Un backup fatto prima di novembre 2026 (voce *Backup completo (.json)*) non contiene le immagini: al loro posto compare *[Immagine … non inclusa nel backup]*. In quel caso rifai il backup con la nuova voce.

## Backup

Il backup è un unico file (.json) con tutte le note, compreso il cestino, insieme a taccuini, attività, promemoria e impostazioni. Dentro ci sono anche **tutte le immagini e tutti i file allegati**.

Si trova in **menu del tuo nome › Avanzate › Backup e ripristino**, con tre posti dove salvarlo:

- **Su OneDrive**: **Salva il backup su OneDrive** lo mette nella cartella **App › Quaderno › Backup** del tuo OneDrive.
  - **Ripristina da OneDrive…** elenca i backup di quella cartella.
  - Funziona quando le note sono collegate a OneDrive.
- **Su questo dispositivo**: **Scarica il backup sul dispositivo** lo salva nella cartella Download del PC o del telefono.
  - **Ripristina da un file di backup…** lo ricarica.
- **Su Google Drive**: **Salva il backup su Google Drive** lo mette nella cartella **Quaderno backup** del tuo Google Drive.
  - **Ripristina da Google Drive…** lo riporta indietro.
  - Serve l'ID client di Google: vedi la sezione "Google" più sotto.

### Backup automatico

Con le note collegate a OneDrive, Quaderno salva da solo un backup completo **ogni settimana** nella stessa cartella **Backup**, mentre lo usi. In **Backup e ripristino › Backup automatico…** scegli ogni giorno, ogni settimana, ogni mese o mai, e vedi quando è stato fatto l'ultimo.

- Restano gli **ultimi 4** backup automatici (`Quaderno backup automatico …`); i più vecchi si cancellano da soli. Quelli fatti a mano non vengono mai toccati.
- La scelta vale per tutti i dispositivi. Lo fa il PC; il telefono solo se nessun PC l'ha fatto per il doppio del tempo, e mai con la rete cellulare o il risparmio dati (dove il browser lo segnala).
- Si riporta con **Ripristina da OneDrive…**, come gli altri.

Da sapere:
- Ogni backup su OneDrive e su Google Drive è un file nuovo, con data e ora nel nome.
- Nel ripristino Quaderno mostra l'elenco dei backup, dal più recente, e chiede conferma prima di cambiare qualcosa. Tornano le note e i loro file; quelli che sono già in OneDrive non vengono ricaricati.
- Con molti allegati il file può diventare grande e la preparazione richiede qualche minuto: lascia Quaderno aperto finché compare "Backup salvato".
- Se un'immagine non è ancora arrivata da un altro dispositivo, il messaggio finale lo dice ("… file non trovati").

## Cronologia della nota

Nella nota, menu **⋯ › Cronologia della nota…** mostra le versioni precedenti, con data e anteprima. **Ripristina questa versione** la riporta nella nota (il testo di adesso resta nella cronologia); **Apri come nuova nota** la mette in una nota a parte.

- Quaderno conserva il testo di prima quando riprendi a scrivere in una nota (al massimo una versione ogni 10 minuti), e **sempre** quando sparisce una parte grande del testo, un allegato o una password cifrata. Anche quando una nota cambia su due dispositivi, o un backup la sostituisce, la versione scartata resta qui.
- Per ogni nota restano fino a 30 versioni: le ultime 10, poi una al giorno.
- Vale per titolo e testo, con immagini e allegati; non per tag, taccuino e promemoria. Parte da quando usi questa versione di Quaderno: le modifiche fatte prima non ci sono.
- Le versioni stanno sul dispositivo e in OneDrive (cartella `Cronologia`), quindi si vedono da tutti i dispositivi. Non fanno parte del backup.
- Eliminando una nota per sempre si elimina anche la sua cronologia. Nel cestino invece resta.
- Una password cifrata tolta dalla nota resta, sempre cifrata, nelle versioni precedenti. Se cambi la parola chiave del Wallet, le password dentro le versioni più vecchie non si leggono più.

## Google: Calendar e Drive (facoltativo)

Con un account Google, Quaderno può:
- **mostrare Google Calendar** nel Calendario e nella Home, accanto a Outlook e in sola lettura: puoi scegliere quali calendari vedere, anche quelli importati, gli abbonamenti e quelli nascosti;
- **salvare e ripristinare il backup completo su Google Drive**.

Quaderno chiede a Google solo due permessi:
- **leggere i calendari**;
- **i file che Quaderno stesso crea in Drive**: non vede il resto del tuo Drive.

### Preparazione (una volta sola, circa 10 minuti)

Serve un "ID client" di Google, gratuito. Lo crei tu con il tuo account Google:

1. Apri <https://console.cloud.google.com/> e accedi con il tuo account Google.
2. In alto, accanto al logo, apri l'elenco dei progetti › **Nuovo progetto**. Come nome scrivi `Quaderno`, poi **Crea** e selezionalo.
3. Menu ☰ › **API e servizi** › **Libreria**. Cerca e **abilita** due servizi:
   - **Google Calendar API**;
   - **Google Drive API**.
4. Menu ☰ › **API e servizi** › **Schermata consenso OAuth**. Il nome può essere anche **Google Auth Platform** › **Inizia**.
   - Nome app: `Quaderno`; email di assistenza: la tua.
   - Pubblico / tipo di utenti: **Esterno**.
   - Email di contatto: la tua › accetta le condizioni › **Crea**.
5. Nella stessa sezione apri **Pubblico** (o **Utenti di prova**) › **Aggiungi utenti** e scrivi il tuo indirizzo Gmail.
   - Lascia l'app "In fase di test": così funziona solo per gli indirizzi che aggiungi tu.
6. Apri **Client** (o **Credenziali** › **Crea credenziali** › **ID client OAuth**). Tipo di applicazione: **Applicazione web**; nome: `Quaderno`.
   - In **Origini JavaScript autorizzate** aggiungi queste due righe:
     - `https://nicodemo2024.github.io`
     - `http://localhost:47213` (serve per Quaderno.exe)
   - Gli **URI di reindirizzamento** non servono. Premi **Crea**.
7. Copia l'**ID client**: finisce con `.apps.googleusercontent.com`.
8. Scrivilo nel file `Quaderno-app\config.js`, fra le virgolette di `googleClientId: ""`.
   - Non è un segreto: non serve e non va usato il "client secret".
9. Carica `config.js` su GitHub e ricostruisci Quaderno.exe (`exe\build.ps1`).

### Uso

- Collega Google da **menu del tuo nome › Google: Calendar e Drive… › Mostra Google Calendar**.
  - Si apre una piccola finestra di Google.
  - La prima volta Google avvisa che l'app "non è verificata": è la tua, quindi scegli **Continua**.
- **Scegli i calendari…** (nella pagina Calendario o nello stesso menu) elenca tutti i tuoi calendari Google, compresi quelli nascosti.
- Gli appuntamenti di Google hanno il colore del loro calendario. Un clic li apre in Google Calendar.
- **Accesso da rinnovare**: per sicurezza Google dà a Quaderno un accesso che dura circa un'ora.
  - Quando scade, nel Calendario compare **Aggiorna Google Calendar**: un clic, e di solito la finestra di Google si chiude da sola.
  - Nel frattempo vedi l'ultima copia.
- Se il browser blocca la finestra di Google, consenti le finestre pop-up per il sito di Quaderno.
- **Scollega Google** (stesso menu) toglie l'accesso da questo dispositivo.

## Dove sono i dati in OneDrive

In `OneDrive › App › Quaderno` (su alcuni account: `Apps › Quaderno`):

| Cartella | Contenuto |
|---|---|
| `items` | I dati dell'app: un file per ogni nota, taccuino, attività, evento. **Non modificarli a mano.** |
| `files` | Immagini e allegati delle note. |
| `Backup` | I backup completi, fatti a mano o in automatico. |
| `Cronologia` | Le versioni precedenti delle note. |
| `Leggibili` | Una pagina `.html` per ogni nota, divisa per taccuino: si apre con un doppio clic, anche senza Quaderno. Si può disattivare dal menu del tuo nome. |

Ogni dispositivo tiene anche una copia delle note, così Quaderno si apre subito e funziona senza internet. Sui PC questa copia sta in `%LOCALAPPDATA%\Quaderno`.
Le modifiche fatte offline vengono inviate a OneDrive appena torna la connessione. Se la stessa nota viene modificata su due dispositivi, vale la modifica più recente; l'altra resta nella cronologia della nota.

## Regalarla

Mandi `Quaderno.exe` e l'indirizzo di GitHub. Chi li usa accede con il **proprio** account Microsoft, e le sue note finiscono nel **suo** OneDrive: tu non vedi le sue, lui non vede le tue.
Gli account di lavoro o di scuola potrebbero richiedere il permesso del loro amministratore.

## Cosa non c'è rispetto alla versione su Claude

- **Assistente**: funziona solo dentro Claude.
- **Spazi condivisi**: servirebbe un server comune.

E al contrario, il **calendario di Outlook** c'è solo qui: la versione su Claude non accede al tuo account Microsoft.

## Note a mano (schizzi)

- Per una nota nuova scritta a mano usa uno di questi:
  - il pulsante **Schizzo** (penna gialla) sotto **Nuovo**;
  - **Nuovo › Nota a mano (schizzo)…**;
  - la penna nell'intestazione dell'elenco, sul telefono;
  - **Schizzo** nel riquadro "Nuova nota" della Home.
- Dentro una nota, la **penna gialla** nella barra degli strumenti aggiunge un foglio a mano nel punto dove sei.
- In alto c'è la **barra degli strumenti** (dal 27 dicembre 2026), disposta come la scheda Disegno di NoteCraft (github.com/AlienTechSoftware/notecraft); codice e icone sono di Quaderno. Se non ci sta tutta, scorre di lato: usa le frecce ai bordi, la rotella o il dito.
  - **Annulla e ripeti**: Annulla tratto e Ripeti tratto (Ctrl+Z e Ctrl+Y).
  - **Selezione**: **Seleziona** prende un tratto con un tocco, **Selezione lazo** quelli dentro il giro che disegni. Trascina per spostare, tira un angolo per ingrandire, Canc per eliminare. Con una selezione compaiono **Ruota** (anche rifletti), **Raggruppa**, **Separa** ed **Elimina**. **Testo** scrive con la tastiera.
  - **Strumenti di disegno**: la gomma e la fila delle penne. Tocca una penna per usarla, **toccala di nuovo** (o clic destro) per cambiarne tipo, spessore e colore, prendere un colore dal foglio, spostarla o toglierla. **Aggiungi** mette un'altra penna (a sfera, stilografica, calligrafica, matita, pennarello, evidenziatore), fino a 24, e ha anche il **puntatore laser** e il salvataggio delle penne per gli altri dispositivi. Toccando di nuovo la gomma scegli tratto intero, piccola, media o grande.
  - **Pressione**: si attiva la prima volta che usi un pennino. Più è alta, meno devi premere per un tratto largo.
  - **Modalità input**: **Mano panoramica** scorre il foglio; **Disegna con il tocco**, se spento, fa scrivere solo il pennino.
  - **Righello**: inizia il tratto vicino a un bordo lungo e la linea resta dritta. Si gira con il pallino blu o con i tasti [ e ] (con Maiusc di 15 gradi).
  - **Modifica**: Salva immagine (PNG), Inserisci spazio, Sfondo foglio (bianco, righe, quadretti, puntini), Allunga il foglio, Cancella tutto.
  - **Forme**: linea, freccia, rettangolo, rettangolo arrotondato, quadrato, ovale, cerchio, rombo, triangolo, stella. **Forme automatiche** raddrizza le forme disegnate a mano; Annulla rimette il tuo tratto. **Riempimento** colora dentro una forma chiusa: le piccole aperture vengono chiuse da sole, il colore resta sotto le linee.
  - **Rivedi il disegno** ridisegna i tratti nell'ordine in cui li hai fatti, da 0,5× a 4×. **Pagina intera** nasconde tutto tranne il foglio (Esc per uscire).
  - Tasti rapidi: Alt+1…9 scelgono le penne, Alt+0 il testo.
  - I pulsanti **grigi** non sono disponibili in Quaderno: Astuccio, Disegna qui, Raccogli tutto, Inchiostro in testo, Inchiostro in formula. Toccandoli, Quaderno dice perché.
- Il puntatore sul foglio è un **punto** largo come il tratto e dello stesso colore; per la gomma è un cerchio vuoto.
- **Disegna con il tocco** spento: il pennino scrive e il dito scorre il foglio, così il palmo appoggiato non lascia segni.
  - Si spegne da solo la prima volta che usi il pennino.
  - Se lo accendi, disegna anche il dito; per scorrere il foglio usa due dita.
- **Qualità del tratto** (dal 1° dicembre 2026): il tratto viene ammorbidito mentre scrivi e le curve restano tonde anche quando scrivi veloce. Ogni tratto è disegnato come un'unica forma, quindi i bordi sono puliti. Con mouse o dito, che non hanno la pressione, la penna si assottiglia un po' quando va veloce. Il foglio mostra in anticipo dove sta andando il pennino, per ridurre il ritardo.
- Il foglio si salva come immagine (PNG) a 2000 pixel di larghezza, più nitida di prima, che contiene anche il disegno. Per modificarlo basta un clic sullo schizzo nella nota.
- Sincronizzazione, backup e copie leggibili trattano lo schizzo come un'immagine qualsiasi.

## Note vocali

- Per una nota vocale nuova usa uno di questi:
  - il pulsante **Vocale** (microfono rosso) sotto **Nuovo**;
  - **Nuovo › Nota vocale…**;
  - il microfono nell'intestazione dell'elenco, sul telefono;
  - **Vocale** nella Home.
- Dentro una nota, il **microfono rosso** nella barra degli strumenti aggiunge la registrazione alla nota aperta.
- La prima volta il PC o il telefono chiede il permesso di usare il microfono.
- La registrazione (fino a 15 minuti) è un allegato come gli altri: sta sul dispositivo e in OneDrive (cartella `files`). Nella nota compare come "🎤 Nota vocale · durata": un clic la fa ascoltare. Nelle copie leggibili `.html` c'è il lettore audio.

## WALLET: le password cifrate

Tra i modelli pronti c'è **WALLET** (Nuovo › Nota da modello…, oppure menu del tuo nome › **Sicurezza › Wallet delle password…**). È una nota con una tabella come un gestore delle password: Sito, Nome utente, Password, Note. Una riga per sito; per una riga nuova premi Tab nell'ultima cella.

- **Aggiungere una password**: tocca una casella vuota della colonna Password e scegli **Aggiungi la password cifrata…**. In qualunque altro punto di una nota: **Inserisci (+) › Password cifrata** nella barra degli strumenti. Puoi scriverla tu o premere **Genera una password sicura**, che apre il generatore.
- **Vedere, copiare, cambiare, eliminare**: tocca la password (••••••••).
- **La parola chiave del Wallet**: la scegli la prima volta che aggiungi una password e la ripeti per vedere le password. Resta aperta per 10 minuti, poi la richiede. Si chiude anche quando Quaderno si blocca con il PIN, e quando ricarichi la pagina.
- **Non si può recuperare**: se dimentichi la parola chiave, le password salvate non si leggono più. Scegline una diversa dal PIN e dalla password di Microsoft.
- **Cifrate davvero**: nelle note, in OneDrive, nei backup, nelle esportazioni e nelle copie leggibili `.html` c'è solo la password cifrata (AES-256, con chiave ricavata dalla parola chiave). Nemmeno chi apre i file di OneDrive può leggerla.
- Nel menu **Sicurezza › Wallet delle password…**:
  - **Controllo password** trova le password riutilizzate su più siti e quelle deboli;
  - **Cambia la parola chiave…** cifra di nuovo tutte le password;
  - **Chiudi il Wallet adesso**.

## Generatore di password

Menu del tuo nome › **Sicurezza › Generatore di password…**, oppure **Genera una password sicura** quando aggiungi o cambi una password in una nota. Ha gli stessi due algoritmi e le stesse opzioni di KeePassDX:

- **Caratteri casuali**: lunghezza da 1 a 64; maiuscole, minuscole, numeri, meno, trattino basso, spazio, speciali, parentesi, ASCII esteso; caratteri da aggiungere o da non usare; almeno un carattere di ciascun tipo; esclusione dei caratteri che si confondono (`iI|lLoO01`).
- **Parole casuali**: da 1 a 20 parole inglesi dalla lista EFF di 7776 parole, con separatore e maiuscole a scelta.

La barra mostra la robustezza stimata in bit. Tutto avviene sul dispositivo: Quaderno ricorda le opzioni scelte, mai le password generate. L'elenco delle parole (`parole-eff.js`) è della Electronic Frontier Foundation, licenza CC BY 3.0 US.

## WIFI: le reti senza fili

Tra i modelli pronti c'è anche **WIFI** (Nuovo › Nota da modello…), con gli stessi campi della voce Wi-Fi di KeePassDX: nome della rete (SSID), password e tipo. Una riga per rete, più una colonna per le note.

- **Password**: tocca la casella vuota e scegli **Aggiungi la password cifrata…**. È protetta dalla parola chiave del Wallet, come nel modello WALLET.
- **Tipo**: tocca la casella e scegli WPA3, WPA2 (già impostato), WPA o WEP.

## CREDIT CARD, CRYPTO WALLET, SOCIAL e BANK

Altri quattro modelli pronti (Nuovo › Nota da modello…). I campi sono quelli di KeePassDX, tranne SOCIAL che è di Quaderno. Le caselle cifrate si riempiono toccandole; le altre si scrivono normalmente e **non** sono cifrate.

- **CREDIT CARD**: numero della carta, CVV e PIN (cifrati), titolare, scadenza, note.
- **CRYPTO WALLET** (portafoglio di criptovalute): token, chiave pubblica, chiave privata e seed (cifrati), note.
- **SOCIAL**: una riga per profilo, con nome utente, email o telefono, password (cifrata), note.
- **BANK**: accesso online (banca, sito, nome utente, password cifrata) e conto (intestatario, BIC, IBAN, note).

Il **Controllo password** del Wallet guarda solo le password: CVV, PIN, numeri di carta, chiavi e seed non vengono segnalati come deboli o riutilizzati.

## Promemoria

- I tasti **Nuovo**, **Schizzo**, **Vocale** e **Promemoria** stanno insieme in un riquadro in rilievo, in alto nel menu a sinistra. Il riquadro prende la tinta della tavolozza scelta in Personalizza › Colori dell'app; i tasti si abbassano quando li premi.
- Il tasto **Promemoria** (con i colori della tavolozza scelta in Personalizza › Colori dell'app), sotto **Schizzo** e **Vocale**, apre l'elenco delle note con un promemoria da fare; il numero accanto dice quanti sono. La voce Promemoria non è più nell'elenco del menu.
- Per mettere un promemoria a una nota: la **campanella** in alto nella nota.
- **Promemoria periodici**: nella finestra del promemoria, **Ripeti** può essere Una volta sola, Ogni giorno, Ogni settimana, Ogni mese, Ogni anno oppure **Libero** (per esempio ogni 3 giorni, ogni 2 settimane, ogni 6 mesi).
  - Quando un promemoria periodico arriva, si sposta da solo alla volta successiva; con **Fatto** passi subito alla volta successiva.
  - Ogni mese e ogni anno tengono lo stesso giorno: un promemoria del 31, nei mesi più corti, arriva l'ultimo giorno del mese.
  - Accanto alla data compare la ripetizione, per esempio "5 dic 09:00 ↻ ogni mese". Per fermarla scegli **Una volta sola**, oppure **Rimuovi**.
- **Suoneria**: quando un promemoria scade, con Quaderno aperto, suona una suoneria (due volte). Si sceglie in **menu del tuo nome › Personalizza › Suoneria dei promemoria…** tra dieci suoni classici: Campanella, Carillon, Marimba, Arpa, Gocce, Sveglia classica, Cinguettio, Xilofono, Din don, Digitale; oppure Nessun suono. Toccando un suono lo senti.
  - I suoni sono creati da Quaderno stesso, nello stile delle suonerie classiche dei telefoni: non sono copie di suonerie di altre marche, che sono protette.
  - Il browser lascia suonare una pagina solo dopo che l'hai toccata almeno una volta: se apri Quaderno e non lo tocchi mai, il promemoria compare ma non suona.
- **Silenziare**: l'altoparlante accanto al tasto **Promemoria** (o Personalizza › **Silenzia il suono…**) zittisce la suoneria per 1 ora, per 8 ore, fino a domani alle 8:00 oppure finché non la riattivi. Silenziando si ferma anche una suoneria che sta suonando.
  - Quando il suono è silenziato l'altoparlante diventa rosso e barrato; passandoci sopra dice fino a quando.
  - Gli avvisi dei promemoria compaiono lo stesso: si spegne solo il suono.
  - Vale solo per il dispositivo dove lo imposti (per esempio puoi silenziare il PC e lasciare il suono sul telefono).

## Lingua: italiano o inglese

Quaderno è in **italiano** e in **inglese**. Si sceglie da menu del tuo nome › Personalizza › **Lingua / Language** (Customise › Lingua / Language in inglese). Quaderno si ricarica nella lingua scelta.
- La scelta vale per il dispositivo dove la fai: puoi avere il PC in italiano e il telefono in inglese.
- La prima volta Quaderno segue la lingua del browser: italiano per i browser in italiano, inglese per gli altri.
- In inglese cambiano anche date, giorni della settimana, notizie (Google News in inglese) e modelli pronti nuovi. Le note già scritte non vengono tradotte.
- Nella ricerca le parole chiave restano quelle italiane: `tag:`, `taccuino:` (notebook), `titolo:` (title), `todo:`, `promemoria:`.
- Per chi modifica il codice: ogni testo dell'interfaccia passa da `_t("testo italiano")`; le traduzioni inglesi sono in `i18n-en.js` (testo italiano → testo inglese). Un testo nuovo senza traduzione appare in italiano anche nella versione inglese.

## Personalizza

Nel menu del tuo nome, **Personalizza** raccoglie:
- **Voci del menu…**: quali sezioni mostrare nel menu a sinistra;
- **Colori dell'app…**: la tavolozza di colori;
- **Colore e sfondo della Home…**: lo sfondo della Home;
- **Suoneria dei promemoria…**;
- **Torna al menu**.

## Microsoft To Do

Le **Attività** di Quaderno si possono sincronizzare con **Microsoft To Do**, nei due sensi.
- Si collega da **menu del tuo nome › Microsoft To Do…** oppure dalla pagina Attività (**Sincronizza le attività con To Do…**).
- To Do ha un **accesso suo**: si apre la pagina di Microsoft, accedi con l'account dove usi To Do (di solito lo stesso di OneDrive) e accetti il permesso per le attività. Poi torni in Quaderno e scegli le liste. Serve perché con gli account Microsoft personali l'accesso delle note non vale anche per To Do.
- L'accesso a To Do si fa **su ogni dispositivo** (PC, telefono, Mac), una volta sola; le liste scelte valgono per tutti.
- Se Microsoft rifiuta, Quaderno lo dice e mostra la risposta di Microsoft (menu To Do › **Dettagli dell'ultimo errore…**); riprovando, apre direttamente la pagina del permesso.
- **Quali liste**: scegli una o più liste di To Do (di partenza la lista principale) e in quale lista vanno le attività nuove create in Quaderno. "Email contrassegnate" non si sincronizza.
- **Cosa passa**: titolo, scadenza, fatta o da fare e le sottoattività, che in To Do si chiamano **passaggi**. La nota collegata resta solo in Quaderno.
- **Quando**: all'apertura, pochi secondi dopo ogni modifica a un'attività, ogni 5 minuti mentre Quaderno è aperto, e con **Sincronizza ora** (pagina Attività o menu To Do).
- **Chi vince**: se una stessa attività cambia da entrambe le parti prima di sincronizzare, vale la modifica più recente.
- **Eliminare**: un'attività eliminata in Quaderno viene eliminata anche in To Do, e viceversa.
- Le attività già fatte in Quaderno, che non erano in To Do, restano solo in Quaderno.
- **Togliere la sincronizzazione**: menu del tuo nome › Microsoft To Do… › **Togli la sincronizzazione con To Do…**, oppure **Togli la sincronizzazione** in cima alla pagina Attività.
  - Vale per tutti i dispositivi e funziona anche da un dispositivo dove To Do non è collegato.
  - In To Do non viene cancellato niente.
  - In Quaderno scegli: **Togli e tieni le attività** (restano, ma non si aggiornano più) oppure **Togli e cancella da Quaderno quelle di To Do** (spariscono da Quaderno le attività arrivate da To Do; quelle nate in Quaderno restano).
- Se la sincronizzazione è attiva ma su un dispositivo To Do non è collegato, quel dispositivo lo dice e propone **Collega qui** o **Togli la sincronizzazione**.

## Note di Outlook

Le note della sezione **Note** di Outlook (i foglietti gialli, gli stessi di Sticky Notes di Windows con lo stesso account) arrivano da sole in Quaderno.
- Si collegano da **menu del tuo nome › Note di Outlook…**: si apre la pagina di Microsoft, accedi e accetti. Basta un dispositivo: le note arrivano anche sugli altri con OneDrive.
- **Il permesso**: Microsoft non ne ha uno solo per le Note, quindi chiede di **leggere la posta** (Mail.Read, sola lettura). Quaderno legge solo la cartella Note.
- Vanno nel taccuino **Note di Outlook**, su foglio giallo. Puoi rinominarlo e spostare le note dove vuoi.
- **Quando**: all'apertura, ogni 5 minuti mentre Quaderno è aperto, e con **Aggiorna ora**.
- **Solo da Outlook a Quaderno**: in Outlook non cambia niente.
  - Una nota modificata in Outlook si aggiorna anche in Quaderno, finché non la modifichi in Quaderno: da quel momento resta la tua versione.
  - Una nota eliminata in Outlook resta in Quaderno. Una eliminata in Quaderno non torna.
- Passa il testo, non le immagini.
- **Scollegare**: stesso menu › **Scollega le Note di Outlook…**. Le note già arrivate restano. Per togliere anche il permesso: account.microsoft.com › Privacy › app e servizi.

## Menu flottante sulla selezione

Quando selezioni del testo in una nota, sopra la selezione compare un piccolo menu. Sul telefono compare sotto, per non coprire il menu Copia/Incolla del telefono. Serve quando la barra degli stili è lontana o nascosta, per esempio nelle note lunghe:

- **Copia** e **Taglia**. Dopo averli usati, fai clic nel punto in cui vuoi mettere il testo: compare il solo pulsante **Incolla**. Così sposti un pezzo di testo senza risalire alla barra.
- **Incolla** sostituisce il testo selezionato con quello copiato.
- **Grassetto, Corsivo, Sottolineato e Barrato.**
- **Colore del testo**: è la **A** con la barretta colorata, che mostra il colore del testo selezionato o l'ultimo usato. I colori sono dieci: rosso, arancione, giallo, verde, verde acqua, blu, viola, rosa, marrone e grigio.
- **Evidenzia** e **Rimuovi formattazione.**

Il menu si chiude con Esc o facendo clic altrove. Sullo schermo del PC la barra degli stili ora va a capo invece di nascondere gli ultimi strumenti. La **A** del colore si trova subito dopo B, I, U e S.

## Calendario

- **A sinistra** il mese piccolo (un tocco su un giorno lo apre) e l'elenco dei calendari: **Eventi**, **Attività** e **Promemoria** di Quaderno, poi quelli collegati di Outlook e Google, ognuno con il suo colore. Un tocco su un calendario lo **nasconde** (compare l'occhio barrato), un altro tocco lo rimostra.
- Sotto ogni account collegato: quando è stato aggiornato, **Aggiorna**, **Scegli i calendari…** e **Account…**. In fondo, **Collega calendario** per aggiungere Outlook o Google.
- **A destra** la vista, che scegli dal tasto in alto: **Giorno** e **Settimana** (le ore della giornata, con la linea rossa dell'ora attuale; un tocco su un'ora vuota crea un evento a quell'ora), **Mese** (con il numero della settimana) e **Programma** (l'elenco del mese, giorno per giorno).
- **Oggi** e le frecce spostano di un giorno, una settimana o un mese, secondo la vista.

## Pagina Taccuini

- In alto: **Nuovo taccuino**, il tasto per **ordinare** (titolo A-Z o Z-A, aggiornati o creati di recente) e **Trova taccuini…**, che filtra l'elenco mentre scrivi.
- L'elenco è una tabella con **Titolo** (un tocco sull'intestazione inverte l'ordine), **Creato** e **Aggiornato**; accanto al nome il numero di note.
- **Colore dell'icona**: tasto destro sul taccuino nel menu a sinistra (o **⋯** nella pagina Taccuini) › **Colore dell'icona…**. Il colore si vede su tutti i dispositivi; **Nessun colore** torna a quello normale.
- La **freccetta** di un taccuino mostra lì sotto le sue note più recenti; quella di una **pila** mostra i suoi taccuini. Il nome apre il taccuino, **⋯** le sue azioni.

## Barra degli strumenti delle note

Su una riga sola: **annulla** e **ripeti**, **penna** e **microfono**, **grassetto**, **corsivo**, **sottolineato**, **colore** ed **evidenziatore** sono sempre a vista. Il resto è in tre menu a tendina:

- **T ▾ Testo**: testo normale, titolo (H1), sottotitolo (H2), citazione, blocco di codice, barrato, rimuovi formattazione. La lettera mostra lo stile del punto dove sei.
- **Elenchi ▾**: puntato, numerato, lista di controllo, riduci e aumenta il rientro.
- **+ ▾ Inserisci**: tabella (sul telefono), sommario, link, collega un'altra nota, linea divisoria, password cifrata, immagine, allegato.

Sul PC il tasto **Tabella** è sempre a vista nella barra: scegli quante colonne e righe, poi la tabella compare dove sei. Se il cursore è già in una tabella, lo stesso tasto aggiunge o toglie righe e colonne.

Il tasto **Bordi delle celle**, accanto a Tabella (sul telefono in **+ ▾ Inserisci**), rimarca i bordi con una linea più spessa: quadrato attorno, crociato (le linee interne), sinistro, destro, sopra, sotto, sopra e sotto. Scegli se vale per la cella, la riga, la colonna o tutta la tabella, oppure seleziona prima più celle. La stessa voce una seconda volta toglie quel bordo; **Annulla i bordi rimarcati** li toglie tutti.

Un menu si colora quando, nel punto dove sei, è attivo uno dei suoi stili, e dentro il menu quello stile ha la spunta. Le scorciatoie da tastiera restano le stesse.

### Diagramma di flusso

Il tasto **Diagramma di flusso** (sul telefono in **+ ▾ Inserisci**) apre un foglio dove costruirlo:

- **Inizio o fine**, **Azione**, **Decisione**, **Dati** aggiungono una forma, già collegata a quella selezionata. Da una decisione partono le frecce «Sì» e «No».
- Tocca una forma o una freccia per scriverne il testo o eliminarla; trascina le forme per spostarle, le frecce le seguono.
- **Freccia** collega due forme: tocca quella di partenza, **Freccia**, poi quella di arrivo.
- **Schemi pronti**: sequenza, con una decisione, con una ripetizione. Sostituiscono il disegno (si torna indietro con **Annulla modifica**).

Nella nota, un tocco sul diagramma lo riapre per modificarlo. Il testo delle forme si trova con la ricerca; nell'esportazione Markdown diventa codice Mermaid.

### Sommario

**+ ▾ Inserisci › Sommario delle sezioni** aggiunge un riquadro con l'elenco dei titoli della nota (Titolo, Sottotitolo). Si aggiorna da solo mentre scrivi; un tocco su una voce porta a quel titolo.
Tocca la parola **Sommario** per scegliere:

- come elencare le sezioni: **numeri** (1, 1.1, 1.2…), **punti** o **interruttori** (i sottotitoli restano chiusi e si aprono con un tocco sulla freccetta);
- il **colore di sfondo** e il **colore del testo** del riquadro;
- **Elimina il sommario**.

Il testo delle note è un po' più grande e c'è più spazio tra paragrafi, titoli ed elenchi, così le note lunghe si leggono meglio.

Sul telefono la barra entra tutta in una riga: per fare spazio, **sottolineato** ed **evidenzia** stanno nel menu **T ▾**.

## Larghezza dell'elenco delle note

- Tra l'elenco delle note e la nota c'è una maniglia (⋮): trascinala a sinistra per stringere l'elenco e dare più spazio alla nota o alla vista multipla, a destra per allargarlo (da 200 a 640 pixel).
- Trascinandola tutta a sinistra l'elenco si chiude; trascinala di nuovo a destra per riaprirlo. Doppio clic sulla maniglia: misura normale.
- Funziona anche con la tastiera (frecce sinistra e destra) e vale per questo dispositivo, anche dopo aver chiuso Quaderno. Sul telefono non c'è.

## Vista multipla: più note insieme

- Apri una nota e premi il pulsante **Vista multipla** (due finestre sovrapposte) in alto nella nota. Poi tocca altre note nell'elenco: si aprono accanto, **fino a 5**.
- In alto vedi quante sono aperte (per esempio **3 di 5**). Alla sesta Quaderno avvisa che il limite è raggiunto e il contatore diventa rosso: chiudi una finestra con **×** per aprirne un'altra. Una nota nuova creata con 5 finestre aperte prende il posto di quella attiva.
- Disposizioni (barra in alto): **Affiancate** (una colonna per nota, la nota attiva un po' più larga; trascina il bordo tra due note per cambiarne la larghezza, doppio clic per tornare alla misura normale), **Cascata** (finestre sovrapposte: trascinale dalla barra del titolo e cambiane la misura da qualsiasi bordo o angolo), **Riduci tutte** / **Ripristina tutte**. Con **–** riduci una sola finestra: le note ridotte stanno nella striscia in basso, un clic le riapre.
- Si scrive nella finestra attiva (bordo colorato), con tutti gli strumenti. Un clic su un'altra finestra la rende attiva; le modifiche si salvano come sempre.
- **Esci dalla vista** torna alla nota singola. La vista multipla vale per questo dispositivo e si chiude ricaricando Quaderno. Sul telefono non c'è, perché lo schermo è troppo stretto.

## Attività collegate a una nota

- Nel menu **⋯** della nota: **Aggiungi attività collegata…** ne crea una nuova; **Importa attività esistente…** collega alla nota una o più attività che hai già.
- Si vedono solo le attività da fare. Un'attività ha una sola nota collegata: se ne aveva un'altra, passa a questa.
- Le attività collegate si vedono **per intero dentro la nota**, in un riquadro sotto il titolo: casella da spuntare, testo completo, scadenza e sottoattività (con **+** per aggiungerne). Restano anche nella pagina Attività, e una spunta vale in tutti e due i posti.
- La **×** toglie l'attività dalla nota, senza eliminarla.

## Sottoattività

- Nella pagina **Attività**, il **+** accanto a un'attività aggiunge una sottoattività. Le sottoattività compaiono sotto l'attività, ognuna con la sua casella.
- Un clic sul nome di una sottoattività la rinomina o la elimina.
- Accanto all'attività c'è il conto, per esempio **1/3** (fatte su totali). Nella Home si vede solo il conto.
- Quando spunti l'ultima sottoattività, l'attività diventa fatta. Se ne togli la spunta, l'attività torna da fare.
- Spuntare l'attività la segna fatta insieme a tutte le sue sottoattività.
- Anche aprendo l'attività (clic sul nome) si vedono e si spuntano le sottoattività, e c'è **Aggiungi sottoattività…**.

## Condividere una nota

Il pulsante **Condividi** in alto nella nota manda anche **immagini, schizzi e note vocali**, non solo il testo:
- **Condividi con…** apre il pannello di condivisione del PC o del telefono (WhatsApp, Outlook, Gmail, Telegram…) con il testo e i file della nota. Se il pannello chiede un altro tocco, compare "Pronto da condividere": tocca **Condividi**.
- **Invia per email**: con immagini o audio usa lo stesso pannello, così i file vanno come allegati. Dove il pannello non c'è, si apre l'email con il testo e la nota viene scaricata come pagina `.html` da allegare.
- **Copia testo e immagini**: incollando in un'email, in Word o in una chat arrivano anche le immagini. L'audio non si può copiare.
- **Scarica come pagina (.html)**: un unico file con testo, immagini e lettore audio, da allegare dove vuoi.

Il menu dell'app e i menu a comparsa usano dal 29 novembre 2026 un carattere un po' più grande.

## Info

In fondo al menu a sinistra, sopra lo stato del salvataggio, c'è **Info**. Mostra la versione, la data di rilascio e lo sviluppatore (Nicodemo Lozan).
La versione si legge da sola dal codice `?v=` di `app.js` in `index.html`: basta aggiornare quel codice a ogni rilascio. Per esempio `?v=20261129k` diventa la versione 2026.11.29k del 29 novembre 2026.

## Calendario di Outlook e meteo

- **Calendario di Outlook**: con l'accesso Microsoft, gli appuntamenti del tuo calendario Outlook compaiono nel Calendario e nella Home di Quaderno, in sola lettura: Quaderno non li modifica. Gli eventi che crei in Quaderno restano in Quaderno.
  - La prima volta, nel Calendario compare **Collega il calendario Outlook**: Microsoft chiede il permesso di leggere il calendario, una volta sola.
  - **Cambiare o scollegare l'account del calendario**: menu del tuo nome › **Calendario Outlook…** (oppure **Account…** in cima al Calendario). Puoi collegare il calendario di **qualsiasi account Microsoft**, anche diverso da quello delle note su OneDrive: un account alla volta, scelto su ogni dispositivo. Le note restano sempre sull'account di OneDrive.
    - **Collega un altro account…**: Microsoft ti fa scegliere l'account; da quel momento vedi i suoi appuntamenti.
    - **Usa l'account di OneDrive**: torna al calendario dello stesso account delle note.
    - **Scollega**: gli appuntamenti di Outlook spariscono da Quaderno su questo dispositivo (Outlook non viene toccato).
    - **Scegli i calendari…**: mostra tutti i calendari dell'account, compresi quelli importati, gli abbonamenti (es. festività) e quelli nascosti in Outlook.
      - Spunta quelli da vedere: ognuno ha il suo colore nel Calendario.
      - La scelta vale su tutti i dispositivi collegati allo stesso account.
      - Un calendario che Quaderno non riesce a leggere viene segnalato sotto il titolo, mentre gli altri si vedono lo stesso. Può succedere, per esempio, con un calendario condiviso da un'altra persona.
      - Lo stesso pulsante è anche nella pagina Calendario.
  - Funziona anche se usi Quaderno **solo su questo dispositivo**, senza OneDrive.
  - Circa una volta al giorno Microsoft chiede di rinnovare l'accesso: Quaderno lo fa da solo; se non ci riesce, nel Calendario compare **Collega il calendario**.
- **Meteo**: in alto a destra nella Home. La prima volta scegli la città; cliccandolo vedi le previsioni dei prossimi giorni o cambi città. I dati arrivano da Open-Meteo, un servizio gratuito che riceve solo la città scelta.

## La Home

- **Menu Sicurezza**: nel menu del tuo nome, la voce **Sicurezza** raccoglie il blocco con PIN e il Wallet delle password; **Torna al menu** riporta al menu principale.
- **Menu Avanzate**: nel menu del tuo nome, la voce **Avanzate** contiene:
  - **Backup e ripristino**: tutti i salvataggi e i ripristini, su OneDrive, sul dispositivo e su Google Drive;
  - importa da Evernote;
  - esporta tutte le note (.md);
  - con OneDrive, le copie leggibili (.html).
- **Fascia in alto**: una foto di un paesaggio naturale scelta a caso a ogni apertura, con la data e l'ora (24 ore, sempre aggiornata), il saluto (Buongiorno, Buon pomeriggio, Buonasera), il nome dell'account e il meteo. Il pulsante con l'immagine in basso a destra della fascia cambia foto. Le foto arrivano da picsum.photos (foto libere di Unsplash). Se non sono raggiungibili, per esempio offline, compare un paesaggio disegnato con i colori dell'ora del giorno.
- **Sfondo della Home** (menu del tuo nome › Personalizza › Colore e sfondo della Home): dodici sfondi, oltre a Nessuno.
  - **Sughero chiaro**: la trama di una bacheca di sughero, con granelli di toni diversi.
  - Delicati, che prendono il tono dai colori dell'app: Acquerello, Maiolica, Terrazzo, Tartan, Venature.
  - A forte contrasto, con due colori pieni uguali in chiaro e in scuro: Notte e oro, Bosco e lime, Petrolio e corallo, Bianco e nero, Viola e arancio, Blu e giallo. I riquadri della Home restano sul loro fondo, quindi il testo si legge sempre bene.
- **Note in Home come agende**: ogni anteprima è disegnata come una piccola agenda chiusa, vista in 3D, con copertina colorata, dorso cucito, elastico e il blocco delle pagine sui bordi. Il testo della nota sta sull'etichetta della copertina. Ogni nota tiene sempre lo stesso colore; due agende vicine non hanno mai lo stesso colore. Passandoci sopra con il mouse l'agenda si raddrizza; un clic apre la nota.
- **Togliere una nota dalla Home**: la **×** sull'angolo dell'agenda, sempre visibile. La nota resta in Note; **Aggiungi** la rimette, **Più recenti** torna all'elenco automatico.
- **Spostare i riquadri**: trascina la maniglia **⠿** accanto al titolo di Attività, Promemoria, Prossimi 14 giorni o Blocco appunti (oppure selezionala e usa le frecce). Possono stare anche sopra le note. L'ordine vale su tutti i dispositivi.
- **Note in evidenza**: in ogni nota, la **casetta** nella barra in alto (o ⋯ › **Metti in evidenza nella Home**) mette la nota in cima alla Home.
  - L'agenda ha un bordo colorato, un segnalibro a nastro e l'etichetta "In evidenza".
  - Ritoccando la casetta, o con la × sul riquadro, la nota torna normale. Resta comunque in Note.
  - La scelta vale su tutti i dispositivi.
- **Notizie**: in fondo alla Home scorrono i titoli di Google News Italia; passandoci sopra con il mouse si fermano, un clic apre la notizia. Google News non si può leggere direttamente da una pagina web, quindi i titoli passano dal servizio gratuito rss2json.com, che riceve solo l'indirizzo pubblico di Google News. Si aggiornano ogni 15 minuti; offline resta l'ultima copia.

## Blocco con PIN e apertura

- Quaderno si apre **sempre sulla Home**. Nel menu a sinistra la casetta della voce **Home** è un po' più grande e più marcata delle altre icone.
- **menu del tuo nome › Sicurezza › Imposta un PIN…** attiva il blocco.
  - Il PIN ha da 4 a 8 cifre e va scritto due volte.
  - Vale su tutti i tuoi dispositivi: PC, sito e telefono.
- Quando c'è il PIN, Quaderno si blocca:
  - all'apertura;
  - quando lo riduci a icona, passi a un'altra app o spegni lo schermo, nel momento scelto in **Blocco con PIN › Quando bloccare**: **Subito** (predefinito), dopo 1, 5 o 15 minuti;
  - quando un'altra finestra resta davanti a Quaderno per almeno 30 secondi;
  - quando resta aperto ma non usato per più di **10 minuti**, su PC, sito e telefono Android.
- Scegliere un file da allegare, o la finestra di Google, non fa scattare il blocco, se torni entro 2 minuti.
- Sulla schermata di blocco puoi usare il tastierino o la tastiera. Dopo 5 tentativi sbagliati bisogna aspettare 30 secondi, poi sempre di più.
- **PIN dimenticato?**
  - Con OneDrive ti porta all'accesso Microsoft: dopo la password scegli un nuovo PIN.
  - Usando Quaderno solo su questo dispositivo, l'unica strada è cancellare le note dal dispositivo e ripartire da un backup.
- **Blocco con PIN…** contiene anche **Blocca adesso**, **Cambia PIN…** e **Rimuovi PIN**; per cambiarlo o toglierlo serve il PIN attuale.
- Il PIN tiene lontani i curiosi da un PC o telefono lasciato sbloccato. Le note sul dispositivo non sono cifrate: la protezione vera restano l'account Microsoft con la verifica in due passaggi e il blocco schermo del dispositivo.
- Le notifiche dei promemoria continuano a mostrare il titolo della nota.

## Post-it sul desktop (Quaderno.exe)

- Il modo più veloce: il **tastino giallo a forma di post-it**, in alto accanto alla casetta della Home. Un clic mette la nota sul desktop, un altro la toglie. Quando è giallo pieno, la nota è già un post-it. Lo stesso tastino c'è anche nella versione web per PC (sul telefono no).
- In una nota, menu **⋯ › Metti sul desktop**: la nota compare sul desktop come un foglietto giallo, **davanti a tutte le finestre** (si può togliere dal menu del tasto destro). **Togli dal desktop**, oppure la **✕** sul post-it, lo toglie; la nota resta in Quaderno.
- Il post-it mostra titolo e testo: titoli, elenchi, caselle ☐/☑ e righe in grassetto. Immagini e allegati no. Se il testo è lungo, finisce con "…".
- **Colore**: fai clic con il tasto destro sul post-it e scegli giallo, rosa, verde, azzurro, arancione, lilla o bianco. Il colore resta anche dopo il riavvio. Dallo stesso menu puoi anche aprire la nota o togliere il post-it.
- **Sempre in primo piano**: nello stesso menu del tasto destro. Con la spunta il post-it sta davanti a tutte le finestre; senza, le altre finestre possono coprirlo. Vale per quel solo post-it e resta anche dopo il riavvio.
- Si sposta trascinando la fascia in alto e si ridimensiona dall'angolo in basso a destra, quello arrotolato come una piega di carta; ricorda dove l'hai messo.
- **Apri ↗**, o un doppio clic sul testo, apre la nota in Quaderno. Se Quaderno è bloccato, prima chiede il PIN.
- Il post-it **non usa il PIN**: chi guarda lo schermo legge quello che c'è scritto.
- Resta anche con Quaderno chiuso e dopo il riavvio del PC: finché c'è almeno un post-it, Windows lo avvia all'accesso (voce "Quaderno post-it" nelle app di avvio).
- Si aggiorna quando modifichi la nota, e anche quando arriva una modifica da un altro dispositivo mentre Quaderno è aperto su questo PC. Se cestini la nota, il post-it sparisce.
- I post-it girano da una copia del programma, `%LOCALAPPDATA%\Quaderno\Quaderno-postit.exe`, così il `Quaderno.exe` in OneDrive non resta bloccato e si può aggiornare. Quando apri un Quaderno.exe più nuovo, la copia si aggiorna da sola.
- Se esci da Quaderno o cancelli le note da questo dispositivo, anche i post-it spariscono.
- Il testo dei post-it resta solo su questo PC, nella cartella `%LOCALAPPDATA%\Quaderno\postit`.

## Post-it nella versione web (solo PC)

Nel browser del PC, il tastino giallo accanto alla Home oppure il menu **⋯ › Metti come post-it**. Quaderno capisce da solo se è su un PC o su un telefono:

- **Sul PC**: il post-it compare come foglietto colorato sopra le note. Lo sposti trascinando la barra in alto, lo ingrandisci dall'angolo arrotolato in basso a destra, e con **–** lo riduci al solo titolo. **Apri** apre la nota.
- **In primo piano** (Edge e Chrome sul PC): il pulsante con le finestrelle mette il post-it in una piccola finestra che resta davanti a tutte le altre, anche fuori dal browser. Una alla volta; la **✕** della finestrella lo rimette sopra le note. A differenza dell'exe, si chiude quando chiudi la scheda di Quaderno.
- **Sul telefono** (Android e iPhone) i post-it non ci sono: il tastino giallo e la voce del menu non compaiono. I post-it messi dal PC restano e ricompaiono quando torni sul PC.
- **Colore**: tasto destro sul post-it e scegli tra gli stessi colori dell'exe.
- **Sempre in primo piano**: tasto destro sul post-it. Con la spunta passa nella finestrella davanti a tutte le altre (Edge e Chrome, una alla volta), senza spunta torna sopra le note. Nel browser la scelta non resta dopo aver chiuso o ricaricato Quaderno.
- Elenco, posizione, misura e colore restano su questo dispositivo, come nell'exe. Il testo si aggiorna quando la nota cambia. Se la cestini, il post-it sparisce.

## Buono a sapersi

- **Notifiche dei promemoria**: sul PC arrivano mentre la finestra di Quaderno è aperta. Su iPhone solo con l'app aggiunta alla schermata Home. In ogni caso compaiono anche dentro l'app.
- **Accesso Microsoft**: ogni tanto viene rinnovato da solo con un breve passaggio sulla pagina Microsoft. Se lo stato in basso a sinistra dice "Accedi di nuovo per sincronizzare", cliccalo.
- **Copia locale**: Safari su iPhone può cancellarla se non apri l'app per settimane. Le note restano comunque in OneDrive e si ricaricano al primo accesso.

## File dell'app

In `Quaderno-app`:
- `index.html` — pagina principale
- `app.css` — aspetto
- `app.js` — funzioni dell'app
- `cloud.js` — accesso Microsoft e salvataggio in OneDrive
- `config.js` — impostazioni, cioè il codice Microsoft
- `sw.js` — funzionamento offline e notifiche
- `manifest.webmanifest` e `icons/` — installazione come app

In `exe`:
- `Quaderno.cs` — il programma per Windows: offre l'app su `http://localhost:47213/`, la apre in una finestra di Edge e mostra i post-it sul desktop
- `build.ps1` — costruisce `dist\Quaderno.exe` con dentro i file di `Quaderno-app`
- `test-server.ps1`, `test-launch.ps1`, `test-postit-server.ps1`, `test-postit-window.ps1` — prove automatiche dell'exe
