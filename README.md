# guitar-ghiro 🎸

Web app per imparare ad **accordare la chitarra passo passo**, con guida interattiva, figure esplicative e rilevamento della nota tramite microfono.

Nessuna dipendenza esterna: server Node.js (moduli built-in) + frontend statico in vanilla JS con Web Audio API.

## Avvio

```bash
npm start          # http://localhost:3000
npm test           # test di rilevamento note e flussi browser simulati
```

Configurabile via env: `PORT` (default 3000).

## Funzionalità

- **Guida passo passo** per l'accordatura standard (E A D G B E), una corda alla volta.
- **Figure SVG esplicative** che mostrano la paletta, i meccanici e quale corda/meccanico usare in ogni passo.
- **Note di riferimento**: ascolta la frequenza corretta di ogni corda (sintetizzatore integrato).
- **Rilevamento pitch dal microfono**: l'app ascolta la tua chitarra e ti dice se la corda è calante, crescente o accordata (con indicatore in cents).
- **Tracciamento progresso**: vedi quali corde hai già accordato.
- **Tabella di riferimento rapido** con tutte le note, frequenze e posizioni dei meccanici.

## Come si usa

1. Avvia il server: `npm start`
2. Apri `http://localhost:3000` nel browser
3. Segui i 6 passi (una corda alla volta):
   - Guarda la figura per trovare il meccanico giusto
   - Ascolta la nota di riferimento (pulsante ▶)
   - Pizzica la corda e regola il meccanico
   - Opzionale: attiva il microfono 🎤 per un feedback in tempo reale

## Uso da smartphone

L'app è **responsive**. Per usarla dal telefono sulla stessa Wi-Fi:

1. Avvia il server sul PC: `npm start`
2. Dal telefono apri `http://<IP-del-PC>:3000`

> **Nota**: il rilevamento pitch tramite microfono richiede un **contesto sicuro** (HTTPS o `localhost`). In HTTP su rete locale il microfono potrebbe non funzionare; le note di riferimento e la guida passo passo funzionano comunque.
>
> Sul telefono consenti l’accesso al microfono quando il browser lo richiede e alza il **volume multimediale** per ascoltare le note di riferimento. Se il microfono non si attiva, l’app mostra il motivo nella sezione della nota di riferimento. Avvicina la chitarra al microfono e suona una corda alla volta: la nota rilevata e la frequenza vengono mostrate in tempo reale.

## Struttura

```
server.js          server HTTP statico (moduli built-in)
public/
  index.html       interfaccia con figure SVG
  style.css        stile responsive
  app.js           logica: Web Audio API, microfono, navigazione step
  pitch.js         rilevamento della frequenza con algoritmo YIN
tests/             test del rilevatore e flussi browser simulati
```

## Accordatura standard di riferimento

| Corda | Nota | Frequenza | Meccanico |
|-------|------|-----------|-----------|
| 6 | E2 (Mi grave) | 82.41 Hz | Sinistro basso |
| 5 | A2 (La) | 110.00 Hz | Sinistro centro |
| 4 | D3 (Re) | 146.83 Hz | Sinistro alto |
| 3 | G3 (Sol) | 196.00 Hz | Destro alto |
| 2 | B3 (Si) | 246.94 Hz | Destro centro |
| 1 | E4 (Mi acuto) | 329.63 Hz | Destro basso |
