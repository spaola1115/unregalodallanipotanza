(function () {
  'use strict';
  const { esc, hashRisposta, caricaImmagine, ridimensiona, prossimoFrame } = CT;
  const app = document.getElementById('app');
  const prova = new URLSearchParams(location.search).has('prova');
  const CHIAVE = 'caccia-progresso-v1';
  const CHIAVE_ALBUM = 'caccia-album-v1';
  // Un ramo d'abete con le bacche: l'unico ornamento, uguale ovunque.
  const RAMETTO = (() => {
    const dueDec = n => n.toFixed(1);
    let aghi = '', rami = '';
    for (const lato of [-1, 1]) {
      rami += `M100 24Q${100 + lato * 45} 34 ${100 + lato * 88} 14`;
      for (let k = 1; k <= 17; k++) {
        const t = k / 17.5, u = 1 - t, l = 13 - 7 * t;
        const x = u * u * 100 + 2 * u * t * (100 + lato * 45) + t * t * (100 + lato * 88), y = u * u * 24 + 2 * u * t * 34 + t * t * 14;
        aghi += `M${dueDec(x)} ${dueDec(y)}l${dueDec(lato * l * .75)} ${dueDec(-l * .8)}M${dueDec(x)} ${dueDec(y)}l${dueDec(lato * l * .9)} ${dueDec(l * .45)}`;
      }
    }
    return `<svg class="rametto" viewBox="0 0 200 44" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path stroke-width="1.3" d="${rami}"/><path stroke-width=".9" d="${aghi}"/><g class="bacche" fill="currentColor"><circle cx="94.5" cy="25" r="4.3"/><circle cx="105.5" cy="25" r="4.3"/><circle cx="100" cy="17" r="4.3"/></g></svg>`;
  })();
  // Le tappe senza titolo si chiamano "Tappa 3": e' gia' scritto in alto, non serve ripeterlo.
  const nomeTappa = p => /^Tappa \d+$/.test(p.titolo || '') ? '' : p.titolo || '';
  const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.6"/></svg>';
  const SBAGLIATO = ['Non è questa… la memoria a volte inganna.', 'Ci siete quasi, pensateci ancora.', 'Mmh, non proprio. Riprovate!', 'Non è questa, ma non arrendetevi.'];
  const ETICHETTE = { riddle: 'Indovinello', puzzle: 'Enigma', task: 'Prova', photo: 'Un ricordo da ritrovare' };
  const FASI_RIPRESA = ['presenta', 'tappa', 'superata', 'griglia', 'segreto'];

  let gioco = null, st = null, intervallo = null, tentativiFoto = 0, album = {}, consulta = false;
  const cacheRif = {};

  const nuovoStato = () => ({ fase: 'intro', id: null, indizi: {}, parole: {}, puzzle: {}, inizio: null, fine: null });
  const movimentoRidotto = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const G = () => gioco.griglia && gioco.griglia.voci && gioco.griglia.voci.length ? gioco.griglia : null;
  const voceDi = id => G() && G().voci.find(v => v.id === id);
  const conSegreto = () => G() && G().segreto;

  let db = null, ultimoBattito = 0;
  const CHIAVE_COMANDO = 'caccia-comando-v1';

  function salva() {
    if (prova) return;
    try { localStorage.setItem(CHIAVE, JSON.stringify(st)); } catch (e) { /* si continua senza salvare */ }
    battito(true);
  }

  // Tiene aggiornata la Diretta e conserva online i progressi, per poter cambiare telefono.
  // Senza rete il gioco continua: Firebase invia gli aggiornamenti quando torna il segnale.
  function battito(subito) {
    if (prova || !db || !gioco || !st) return;
    if (!subito && Date.now() - ultimoBattito < 14000) return;
    ultimoBattito = Date.now();
    const dati = Object.assign({}, st, { trascorso: st.inizio ? (st.fine || Date.now()) - st.inizio : 0 });
    db.scrivi('diretta/stato', dati).catch(() => { /* si riprova al prossimo battito */ });
  }

  // Riprende da un altro telefono (o dopo aver cancellato i dati) se la partita e' recente.
  async function ripresa() {
    if (prova) return null;
    try {
      const r = await db.leggi('diretta/stato', { cache: true });
      const p = r && r.dati;
      if (!p || !p.indizi || !FASI_RIPRESA.includes(p.fase)) return null;
      if (r.t && Date.now() - r.t > 6 * 3600000) return null;
      delete p.trascorso;
      return p;
    } catch (e) { return null; }
  }

  // Sblocchi inviati dalla Diretta: ognuno vale una volta sola e solo per la tappa a cui era destinato.
  function ascoltaComandi() {
    if (prova) return;
    db.ascolta('diretta/comando', r => {
      const c = r && r.dati;
      if (!c || !c.n) return;
      let fatto = '';
      try { fatto = localStorage.getItem(CHIAVE_COMANDO) || ''; } catch (e) { /* nessuna memoria */ }
      if (fatto === c.n || (r.t && Date.now() - r.t > 15 * 60000)) return;
      const segna = () => { try { localStorage.setItem(CHIAVE_COMANDO, c.n); } catch (e) { /* nessuna memoria */ } };
      if (st.fase === 'tappa' && c.sblocca === st.id) { segna(); passa(); }
      else if (st.fase === 'griglia' && c.sblocca === st.id && c.parola) { segna(); completaParola(voceDi(st.id), Cruciverba.soloLettere(c.parola)); }
      else if (st.fase === 'segreto' && c.sblocca === 'segreto') { segna(); vaiFine(); }
    });
  }

  function inviaFoto(p, img, punteggio, soglia) {
    if (prova) return;
    try {
      const foto = ridimensiona(img, 700).toDataURL('image/jpeg', 0.65);
      db.scrivi('diretta/foto', { id: p.id, ok: punteggio >= soglia, punteggio, soglia, img: foto })
        .catch(() => { /* la foto in diretta e' facoltativa */ });
    } catch (e) { /* la foto in diretta e' facoltativa */ }
  }

  function leggi() {
    if (prova) return null;
    try { return JSON.parse(localStorage.getItem(CHIAVE)); } catch (e) { return null; }
  }

  // L'album finale: una piccola copia delle foto giuste, solo su questo telefono.
  function leggiAlbum() {
    if (prova) return {};
    try { return JSON.parse(localStorage.getItem(CHIAVE_ALBUM)) || {}; } catch (e) { return {}; }
  }
  function salvaAlbum() {
    if (prova) return;
    try { localStorage.setItem(CHIAVE_ALBUM, JSON.stringify(album)); } catch (e) { /* l'album e' facoltativo */ }
  }
  function aggiungiAlbum(p, img) {
    try {
      album[p.id] = ridimensiona(img, 420).toDataURL('image/jpeg', 0.7);
      salvaAlbum();
    } catch (e) { /* l'album e' facoltativo */ }
  }

  async function avvia() {
    let g, ps;
    try {
      db = await CT.db;
      g = await db.leggi('gioco/principale', { cache: true });
      ps = await db.leggiTutti('passiGioco', { cache: true });
    } catch (e) {
      return errore('Non riesco ad aprire la pagina. Controllate la connessione e riprovate.');
    }
    if (!g) return errore('Non è ancora il momento. Riprovate più tardi.');
    gioco = g.dati;
    const mappa = {};
    ps.forEach(x => { mappa[x.id] = x.dati; });
    gioco.passi = (gioco.ordine || []).map(id => mappa[id]).filter(Boolean);
    if (!gioco.passi.length) return errore('Non è ancora il momento. Riprovate più tardi.');
    adattaGriglia();
    album = leggiAlbum();
    st = leggi() || await ripresa() || nuovoStato();
    st.parole = st.parole || {};
    st.puzzle = st.puzzle || {};
    if (st.fase === 'presenta' && !G()) st.fase = 'tappa';
    if (['tappa', 'superata', 'griglia'].includes(st.fase) && indice() < 0) { st.id = gioco.passi[0].id; st.fase = 'tappa'; }
    if (st.fase === 'griglia' && !voceDi(st.id)) st.fase = 'superata';
    if (st.fase === 'segreto' && !conSegreto()) st.fase = 'fine';
    disegna();
    battito(true);
    setInterval(() => battito(false), 5000);
    ascoltaComandi();
  }

  // Su un telefono uno schema molto largo avrebbe caselle minuscole: lo si mostra ruotato,
  // con le righe al posto delle colonne. Parole e incroci restano identici.
  function adattaGriglia() {
    const g = G();
    if (!g) return;
    const spazio = Math.min(window.innerWidth || 375, 560) - 80;
    const cella = n => (spazio - 2 * (n - 1)) / n;
    if (g.w > g.h && cella(g.w) < 22 && cella(g.h) > cella(g.w)) {
      g.voci.forEach(v => { [v.r, v.c] = [v.c, v.r]; v.d = v.d === 'o' ? 'v' : 'o'; });
      if (g.segreto) g.segreto.celle = g.segreto.celle.map(([r, c]) => [c, r]);
      [g.w, g.h] = [g.h, g.w];
    }
  }

  function errore(testo) {
    app.innerHTML = `<div class="schermo avvio">${RAMETTO}<p>${esc(testo)}</p><button class="btn" id="ancora">Riprova</button></div>`;
    document.getElementById('ancora').onclick = () => location.reload();
  }

  const indice = () => gioco.passi.findIndex(p => p.id === st.id);
  const banner = () => prova ? '<div class="prova-banner">Modalità prova: i progressi non vengono salvati</div>'
    : db && db.modo === 'locale' ? '<div class="prova-banner">Prova locale: Firebase non è ancora configurato</div>' : '';

  function disegna() {
    clearInterval(intervallo);
    tentativiFoto = 0;
    // Prima della lettera niente deve far capire che e' una caccia al tesoro, nemmeno il nome della pagina.
    document.title = st.fase === 'intro' ? 'Buon Natale' : gioco.titolo || 'Caccia al tesoro';
    window.scrollTo(0, 0);
    if (consulta && st.fase === 'tappa') return vistaConsulta();
    consulta = false;
    if (st.fase === 'intro') return busta();
    if (st.fase === 'presenta') return presenta();
    if (st.fase === 'superata') return superata();
    if (st.fase === 'griglia') return schermoGriglia();
    if (st.fase === 'segreto') return schermoSegreto();
    if (st.fase === 'fine') return finale();
    tappa();
  }

  function cambiaFase(fase) {
    st.fase = fase;
    consulta = false;
    salva();
    disegna();
  }

  /* ---------- Busta e lettera ---------- */

  function busta() {
    const iniziale = String(gioco.firma || '').trim().split(/\s+/).pop().charAt(0).toUpperCase() || 'N';
    app.innerHTML = `${banner()}<div class="scena-busta" id="scena">
      ${gioco.dataLettera ? `<p class="occasione">${esc(gioco.dataLettera)}</p>` : ''}
      <p class="destinatari">${esc(gioco.destinatari || 'Per voi')}</p>
      <button class="busta" id="apri" aria-label="Apri la lettera">
        <span class="fondo"></span><span class="dentro"></span><span class="tasca"></span><span class="lembo"></span>
        <span class="sigillo"><b>${esc(iniziale)}</b></span>
      </button>
    </div>`;
    const b = document.getElementById('apri');
    b.onclick = () => {
      if (b.classList.contains('aperta')) return;
      b.classList.add('aperta');
      document.getElementById('scena').classList.add('apertura');
      setTimeout(lettera, movimentoRidotto() ? 0 : 1500);
    };
  }

  // Il testo compare riga dopo riga, senza far aspettare troppo chi legge.
  function righeLettera(testo, ritardo) {
    return String(testo || '').split('\n').map((r, i) => r.trim()
      ? `<p style="animation-delay:${Math.min(ritardo + i * 0.4, 5).toFixed(1)}s">${esc(r)}</p>`
      : '<p class="vuota"></p>').join('');
  }

  // Righe brevi e strofe separate: e' una poesia, e si impagina come tale.
  const classeTesto = t => { const r = String(t || '').split('\n'); return r.length > 4 && r.every(x => x.length < 90) ? 'testo versi' : 'testo'; };

  function lettera() {
    const testo = gioco.intro || 'Siete pronti?';
    const dopo = Math.min(0.4 + testo.split('\n').length * 0.4, 5.4).toFixed(1);
    app.innerHTML = `${banner()}<div class="schermo"><article class="lettera">
      ${RAMETTO}
      ${gioco.dataLettera ? `<p class="data">${esc(gioco.dataLettera)}</p>` : ''}
      <div class="${classeTesto(testo)}">${righeLettera(testo, 0.4)}</div>
      ${gioco.firma ? `<p class="firma" style="animation-delay:${dopo}s">${esc(gioco.firma)}</p>` : ''}
      <div class="chiusura" style="animation-delay:${dopo}s"><button class="btn largo" id="via">Iniziamo</button></div>
    </article></div>`;
    window.scrollTo(0, 0);
    document.getElementById('via').onclick = () => {
      st.inizio = Date.now();
      st.id = gioco.passi[0].id;
      cambiaFase(G() ? 'presenta' : 'tappa');
    };
  }

  /* ---------- Frasi del Senato ---------- */

  // Una frase per tappa, nell'ordine di gioco; quelle per gli errori si alternano.
  const FRASI_FOTO = ['Vista acuta, Senato.', 'Colto nel segno.', 'Nulla sfugge al Senato.', 'Occhio esperto non inganna.',
    'Il Senato ha buona mira.', 'Uno scatto da veri senatori.', 'Dritti al cuore dei ricordi.', 'L\'ultimo scatto, e che scatto.'];
  const FRASI_PAROLA = ['La saggezza del Senato si vede.', 'Il Senato non sbaglia un colpo.', 'Memoria di ferro, Senato!', 'Deliberato all\'unanimità!',
    'La nipotanza si inchina.', 'Così parlò il Senato.', 'L\'esperienza non si improvvisa.', 'Il Senato ha compiuto l\'opera.'];
  const FRASI_ERRORE = ['Mozione respinta: non è questa la parola.', 'Il Senato si riunisca di nuovo: la parola è un\'altra.',
    'La nipotanza solleva un\'obiezione. Riprovate.', 'Anche i più saggi, a volte, si sbagliano. Riprovate.', 'Respinta anche questa. Consultatevi, senza litigare.'];
  const frase = (elenco, i) => elenco[Math.max(0, i) % elenco.length];
  let erroriParola = 0;

  /* ---------- Cruciverba ---------- */

  // senzaLettere: durante la caccia le parole gia' scritte aiuterebbero troppo con gli incroci.
  function grigliaHtml(attiva, mostraSegreto, senzaLettere) {
    const g = G(), cls = {}, et = {};
    for (const v of g.voci) {
      et[v.id] = v.num;
      cls[v.id] = st.parole[v.id] ? 'risolta' : v.id === attiva ? 'attiva' : 'futura';
    }
    return Cruciverba.html(g, {
      lettere: senzaLettere ? {} : Cruciverba.lettere(g, st.parole), etichette: et, classiVoce: cls,
      segreto: mostraSegreto && g.segreto ? g.segreto.celle : null
    });
  }

  // Solo le caselle di una parola, nella sua direzione e con il suo numero.
  function parolaHtml(v) {
    const sola = { id: v.id, r: 0, c: 0, d: v.d, n: v.n }, w = st.parole[v.id];
    return Cruciverba.html({ w: v.d === 'o' ? v.n : 1, h: v.d === 'v' ? v.n : 1, voci: [sola] }, {
      lettere: w ? Cruciverba.lettere({ voci: [sola] }, st.parole) : {},
      etichette: { [v.id]: v.num }, classiVoce: { [v.id]: w ? 'risolta' : 'attiva' }
    });
  }

  // In versi come le lettere, se e' scritto in versi; altrimenti un paragrafo.
  const inVersi = t => t.split('\n').length > 1 && t.split('\n').every(x => x.length < 90);
  const testoTappa = (t, classe, ritardo) => inVersi(t)
    ? `<div class="testo versi ${classe}">${righeLettera(t, ritardo || 0)}</div>` : `<p class="corpo ${classe}">${esc(t)}</p>`;
  const testoCruci = t => testoTappa(t, '');
  const titoloCruci = () => G().titolo || 'Il vostro cruciverba';

  function presenta() {
    app.innerHTML = `${banner()}<div class="schermo"><section class="foglio cruci">
      <h1>${esc(titoloCruci())}</h1>
      ${testoCruci(G().testo || 'Ogni tappa vi porterà a una parola da scrivere qui. Quando sarà completo, le caselle colorate vi sveleranno l\'ultimo segreto.')}
      ${grigliaHtml(null, false)}
      <button class="btn largo" id="primo">Al primo indizio</button>
    </section></div>`;
    document.getElementById('primo').onclick = () => cambiaFase('tappa');
  }

  function vistaConsulta() {
    const i = indice();
    app.innerHTML = `${banner()}<div class="schermo">${testataTappa(i, false)}<section class="foglio cruci">
      <div class="tipo">${esc(titoloCruci())}</div>
      ${grigliaHtml(null, false, true)}
      <button class="btn largo" id="torna">Torna all'indizio</button>
    </section></div>`;
    document.getElementById('torna').onclick = () => { consulta = false; disegna(); };
  }

  function etichettaAvanti() {
    const ultima = indice() + 1 >= gioco.passi.length;
    if (!ultima) return 'Prossima tappa';
    return conSegreto() ? 'Verso la parola nascosta' : 'Leggete l\'ultima lettera';
  }

  function schermoGriglia() {
    const i = indice(), v = voceDi(st.id), fatta = !!st.parole[v.id];
    const completo = G().voci.every(x => st.parole[x.id]);
    app.innerHTML = `${banner()}<div class="schermo">${testataTappa(i, false)}<section class="foglio cruci" id="foglio">
      <div class="tipo">${esc(titoloCruci())}</div>
      <h1>${fatta ? esc(frase(FRASI_PAROLA, i)) : 'Scrivete la parola'}</h1>
      ${completo ? grigliaHtml(v.id, false) : parolaHtml(v)}
      <p class="voce-info">${v.def ? esc(v.def) + ' · ' : ''}${v.n} lettere</p>
      ${fatta
        ? `<button class="btn largo" id="avanti">${etichettaAvanti()}</button>`
        : `<form class="azione" id="form-parola" autocomplete="off">
            <input type="text" id="parola" class="parola-cruci" maxlength="${v.n + 6}" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-label="Parola da ${v.n} lettere">
            <button class="btn largo">Controlla</button>
          </form><p class="esito" id="esito" role="status"></p>`}
    </section>${aiuto()}</div>`;
    collegaAiuto();
    if (fatta) { document.getElementById('avanti').onclick = avanti; return; }
    const inp = document.getElementById('parola');
    const celle = app.querySelectorAll('.griglia .cella .l');
    const mostra = w => celle.forEach((el, k) => { el.textContent = w[k] || ''; });
    const controlla = completa => {
      const w = Cruciverba.soloLettere(inp.value);
      if (w.length === v.n && Cruciverba.impronta(gioco.sale, w) === v.hash) return completaParola(v, w);
      if (completa || w.length >= v.n) {
        const e = document.getElementById('esito');
        e.className = 'esito no';
        e.textContent = w.length < v.n ? `Il Senato conti meglio: servono ${v.n} lettere.` : frase(FRASI_ERRORE, erroriParola++);
        if (completa) scuoti();
      }
    };
    inp.oninput = () => {
      const w = Cruciverba.soloLettere(inp.value).slice(0, v.n);
      mostra(w);
      document.getElementById('esito').textContent = '';
      if (w.length === v.n) controlla(false);
    };
    document.getElementById('form-parola').onsubmit = ev => { ev.preventDefault(); controlla(true); };
  }

  function completaParola(v, w) {
    if (!v || Cruciverba.impronta(gioco.sale, w) !== v.hash) return;
    st.parole[v.id] = w;
    cambiaFase(st.fase);
  }

  function schermoSegreto() {
    app.innerHTML = `${banner()}<div class="schermo"><section class="foglio cruci" id="foglio">
      <div class="tipo">L'ultimo segreto</div>
      <h1>La parola nascosta</h1>
      <p class="corpo">Leggete in ordine le lettere delle caselle colorate: formano la parola che vi porterà al tesoro.</p>
      ${grigliaHtml(null, true)}
      <form class="azione" id="form-segreto" autocomplete="off">
        <label class="campo" style="margin:0"><span>La parola nascosta</span>
        <input type="text" id="segreto" autocapitalize="characters" autocorrect="off" spellcheck="false"></label>
        <button class="btn largo">Svela il tesoro</button>
      </form><p class="esito" id="esito" role="status"></p>
    </section>${aiuto()}</div>`;
    collegaAiuto();
    document.getElementById('form-segreto').onsubmit = ev => {
      ev.preventDefault();
      const w = Cruciverba.soloLettere(document.getElementById('segreto').value);
      if (!w) return;
      if (Cruciverba.impronta(gioco.sale, w) === G().segreto.hash) return vaiFine();
      const e = document.getElementById('esito');
      e.className = 'esito no';
      e.textContent = 'Non è questa. Seguite i numeri piccoli nelle caselle colorate.';
      scuoti();
    };
  }

  function vaiFine() {
    st.fine = st.fine || Date.now();
    cambiaFase('fine');
  }

  /* ---------- Tappe ---------- */

  function testataTappa(i, conBottone) {
    const tot = gioco.passi.length;
    let punti = '';
    for (let k = 0; k < tot; k++) punti += `<i class="${k < i ? 'fatto' : k === i ? 'qui' : ''}"></i>`;
    return `<div class="progresso"><span>Tappa ${i + 1} di ${tot}</span>
      ${conBottone && G() ? '<button class="mini-cruci" id="vedi-cruci">Cruciverba</button>' : ''}
      <div class="sentiero" aria-hidden="true">${punti}</div></div>`;
  }

  function moduloRisposta(etichetta, bottone) {
    return `<form class="azione" id="risposta" autocomplete="off">
      <label class="campo" style="margin:0"><span>${esc(etichetta)}</span>
      <input type="text" id="valore" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <button class="btn largo">${esc(bottone)}</button>
    </form><p class="esito" id="esito" role="status"></p>`;
  }

  function bloccoAzione(p) {
    if (p.tipo === 'riddle') return moduloRisposta('La vostra risposta', 'Controlla');
    if (p.tipo === 'puzzle') return moduloRisposta('La soluzione dell\'enigma', 'Controlla');
    if (p.tipo === 'photo') {
      return `<div id="zona-foto"></div>
        <label class="btn largo" id="scatta">${CAMERA}<span>Trovato! Scatto la foto</span>
        <input class="nascosto" id="foto" type="file" accept="image/*" capture="environment"></label>
        <p class="esito" id="esito" role="status"></p>`;
    }
    if (p.timer > 0) return `<div id="zona-prova"><button class="btn largo" id="tempo">Fai partire il tempo</button></div>`;
    return bloccoVerifica(p);
  }

  function bloccoVerifica(p) {
    if (p.verifica === 'code') return moduloRisposta('Il codice', 'Sblocca');
    return `<button class="btn largo" id="fatto">Prova superata!</button>`;
  }

  function tappa() {
    const i = indice(), p = gioco.passi[i], visti = st.indizi[p.id] || 0, ind = p.indizi || [];
    app.innerHTML = `${banner()}<div class="schermo">
      ${testataTappa(i, true)}
      <section class="foglio" id="foglio">
        <div class="tipo">${ETICHETTE[p.tipo]}</div>
        ${nomeTappa(p) ? `<h1>${esc(nomeTappa(p))}</h1>` : ''}
        ${p.apertura ? testoTappa(p.apertura, 'apertura') : ''}
        ${testoTappa(p.testo, 'indovinello', p.apertura ? Math.min(p.apertura.split('\n').length * 0.4, 2) : 0)}
        ${p.immagine ? `<img class="foto-stampata" src="${esc(p.immagine)}" alt="">` : ''}
        ${bloccoAzione(p)}
        ${ind.length ? `<div class="indizi">
          ${visti ? `<ol>${ind.slice(0, visti).map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
          ${visti < ind.length ? `<button class="btn secondario piccolo" id="indizio">Serve un aiutino (${ind.length - visti})</button>` : ''}
        </div>` : ''}
      </section>
      ${aiuto()}
    </div>`;
    collega(p);
  }

  // Solo con ?prova=1: chi prova da casa propria non ha davanti gli oggetti da fotografare.
  function saltaProva() {
    if (!prova || !(st.fase === 'tappa' || puzzleDaFare(gioco.passi[indice()]))) return '';
    return `<button type="button" class="btn salta" id="salta">Solo in prova: ${st.fase === 'tappa' ? 'fate finta di averlo trovato' : 'saltate il puzzle'}</button>`;
  }

  function aiuto() {
    const sblocco = ['tappa', 'griglia', 'segreto'].includes(st.fase) || (st.fase === 'superata' && puzzleDaFare(gioco.passi[indice()]));
    return `${saltaProva()}<details class="aiuto"><summary>${sblocco ? 'Bloccati? Chiamate la nipotanza' : 'Area organizzatore'}</summary>
      <form id="aiuto" autocomplete="off">
        <input type="password" id="cod-org" placeholder="Codice organizzatore" aria-label="Codice organizzatore">
        <div class="riga">
          ${sblocco ? '<button class="btn piccolo" name="az" value="sblocca">Sblocca</button>' : ''}
          <button class="btn secondario piccolo" name="az" value="reset">Ricomincia</button>
        </div>
        <p class="esito" id="esito-org" role="status"></p>
      </form></details>`;
  }

  function collegaAiuto() {
    const salta = document.getElementById('salta');
    if (salta) salta.onclick = () => st.fase === 'tappa' ? passa() : risolviPuzzle(gioco.passi[indice()]);
    const f = document.getElementById('aiuto');
    if (!f) return;
    f.onsubmit = ev => {
      ev.preventDefault();
      const az = ev.submitter ? ev.submitter.value : 'sblocca';
      const codice = document.getElementById('cod-org').value;
      if (hashRisposta(gioco.sale, codice) !== gioco.org) {
        document.getElementById('esito-org').textContent = 'Codice errato.';
        return;
      }
      if (az === 'reset') {
        if (!confirm('Ricominciare da capo? I progressi andranno persi.')) return;
        st = nuovoStato();
        album = {};
        salvaAlbum();
        cambiaFase('intro');
        return;
      }
      if (st.fase === 'tappa') passa();
      else if (st.fase === 'superata') risolviPuzzle(gioco.passi[indice()]);
      else if (st.fase === 'griglia') { const v = voceDi(st.id); completaParola(v, Cruciverba.decifra(v.cif, codice, v.id)); }
      else if (st.fase === 'segreto') vaiFine();
    };
  }

  function collega(p) {
    collegaAiuto();
    const vedi = document.getElementById('vedi-cruci');
    if (vedi) vedi.onclick = () => { consulta = true; disegna(); };
    const ind = document.getElementById('indizio');
    if (ind) ind.onclick = () => { st.indizi[p.id] = (st.indizi[p.id] || 0) + 1; salva(); const y = window.scrollY; disegna(); window.scrollTo(0, y); };
    collegaRisposta(p);
    const fatto = document.getElementById('fatto');
    if (fatto) fatto.onclick = passa;
    const tempo = document.getElementById('tempo');
    if (tempo) tempo.onclick = () => partiTempo(p);
    const foto = document.getElementById('foto');
    if (foto) foto.onchange = () => { if (foto.files[0]) controllaFoto(p, foto.files[0]); foto.value = ''; };
  }

  // Se la soluzione dell'enigma e' anche la parola del cruciverba, la scrive gia'.
  function precompila(p, risposta) {
    const v = voceDi(p.id);
    if (!v || st.parole[v.id]) return;
    for (const cand of [risposta, CT.normalizza(risposta)]) {
      const w = Cruciverba.soloLettere(cand);
      if (w.length === v.n && Cruciverba.impronta(gioco.sale, w) === v.hash) { st.parole[v.id] = w; return; }
    }
  }

  function collegaRisposta(p) {
    const f = document.getElementById('risposta');
    if (!f) return;
    f.onsubmit = ev => {
      ev.preventDefault();
      const inp = document.getElementById('valore');
      if (!inp.value.trim()) return;
      if ((p.risposte || []).includes(hashRisposta(gioco.sale, inp.value))) {
        precompila(p, inp.value);
        return passa();
      }
      const e = document.getElementById('esito');
      e.className = 'esito no';
      e.textContent = SBAGLIATO[Math.floor(Math.random() * SBAGLIATO.length)];
      scuoti();
      inp.select();
    };
  }

  function scuoti() {
    const s = document.getElementById('foglio');
    if (!s) return;
    s.classList.remove('scuoti');
    void s.offsetWidth;
    s.classList.add('scuoti');
  }

  function partiTempo(p) {
    const zona = document.getElementById('zona-prova');
    const fineT = Date.now() + p.timer * 1000;
    zona.innerHTML = `<div class="conto" id="conto" role="timer"></div>${bloccoVerifica(p)}`;
    collegaRisposta(p);
    const fatto = document.getElementById('fatto');
    if (fatto) fatto.onclick = passa;
    const conto = document.getElementById('conto');
    const passo = () => {
      const r = Math.ceil((fineT - Date.now()) / 1000);
      if (r <= 0) {
        clearInterval(intervallo);
        zona.innerHTML = `<p class="esito no">Tempo scaduto!</p><button class="btn largo" id="tempo">Riprova</button>`;
        document.getElementById('tempo').onclick = () => partiTempo(p);
        return;
      }
      conto.textContent = Math.floor(r / 60) + ':' + String(r % 60).padStart(2, '0');
      conto.classList.toggle('poco', r <= 10);
    };
    clearInterval(intervallo);
    intervallo = setInterval(passo, 250);
    passo();
  }

  function riferimenti(p) {
    if (!cacheRif[p.id]) cacheRif[p.id] = p.rif.map(Matcher.decodifica);
    return cacheRif[p.id];
  }

  async function controllaFoto(p, file) {
    const zona = document.getElementById('zona-foto');
    const esito = document.getElementById('esito');
    const bott = document.getElementById('scatta');
    let img;
    try {
      img = await caricaImmagine(file);
    } catch (e) {
      esito.className = 'esito no';
      esito.textContent = 'Non riesco a leggere questa foto. Scattatene un\'altra.';
      return;
    }
    zona.innerHTML = `<figure class="ritratto analisi"><div class="stampa"><img src="${img.src}" alt="La vostra foto"></div><figcaption>Vediamo un po'…</figcaption></figure>`;
    const pol = zona.querySelector('.ritratto');
    bott.style.display = 'none';
    esito.className = 'esito';
    esito.textContent = '';
    await prossimoFrame();

    const q = Matcher.estrai(img);
    const soglia = Matcher.TOLLERANZA[p.tolleranza] || Matcher.TOLLERANZA.normale;
    let migliore = 0;
    for (const r of riferimenti(p)) {
      migliore = Math.max(migliore, Matcher.confronta(r, q).punteggio);
      if (migliore >= soglia) break;
      await prossimoFrame();
    }
    // Lo sblocco a distanza puo' arrivare mentre la foto e' in analisi.
    const ancoraQui = () => st.fase === 'tappa' && st.id === p.id;
    if (!ancoraQui()) return;
    inviaFoto(p, img, migliore, soglia);
    pol.classList.remove('analisi');
    if (migliore >= soglia) {
      aggiungiAlbum(p, img);
      pol.querySelector('figcaption').textContent = 'Trovato!';
      setTimeout(() => { if (ancoraQui()) passa(); }, 900);
      return;
    }
    tentativiFoto++;
    pol.querySelector('figcaption').textContent = 'Non è questo…';
    bott.style.display = '';
    bott.querySelector('span').textContent = 'Scatta un\'altra foto';
    esito.className = 'esito no';
    esito.textContent = tentativiFoto >= 3
      ? 'Ancora no. Se siete sicuri che sia quello giusto, chiamate la nipotanza.'
      : 'Non sembra quello giusto. Se lo è, avvicinatevi e tenete fermo il telefono.';
    scuoti();
  }

  function passa() {
    cambiaFase('superata');
  }

  function avanti() {
    const i = indice();
    if (i + 1 >= gioco.passi.length) {
      if (conSegreto()) return cambiaFase('segreto');
      return vaiFine();
    }
    st.id = gioco.passi[i + 1].id;
    cambiaFase('tappa');
  }

  const puzzleDaFare = p => !!(p && p.dopo && p.dopo.tipo === 'puzzle' && p.dopo.img && !st.puzzle[p.id]);

  const didascalia = p => nomeTappa(p) ? `<figcaption>${esc(nomeTappa(p))}</figcaption>` : '';

  function superata() {
    const i = indice(), p = gioco.passi[i], foto = album[p.id], v = voceDi(p.id), d = p.dopo;
    const bloccato = puzzleDaFare(p);
    const etichetta = v
      ? (st.parole[v.id] ? 'Guardate il cruciverba' : d ? 'Al cruciverba' : 'Scrivetela nel cruciverba')
      : etichettaAvanti();
    app.innerHTML = `${banner()}<div class="schermo">
      <section class="foglio superata">
        ${foto
          ? `<figure class="ritratto"><div class="stampa"><img src="${esc(foto)}" alt=""></div>${didascalia(p)}</figure>`
          : `${RAMETTO}<h1>${esc(frase(FRASI_FOTO, i))}</h1>`}
        ${p.successo || foto ? `<p class="dedica">${esc(p.successo || frase(FRASI_FOTO, i))}</p>` : ''}
        ${d ? secondoIndizio(p) : ''}
        <button class="btn largo" id="avanti" ${bloccato ? 'hidden' : ''}>${etichetta}</button>
      </section>
      ${bloccato ? aiuto() : ''}
    </div>`;
    document.getElementById('avanti').onclick = v ? () => cambiaFase('griglia') : avanti;
    if (d && d.tipo === 'suono') preparaSuono(d.audio);
    if (bloccato) avviaPuzzle(p);
    collegaAiuto();
  }

  // Il secondo indizio: un testo, un suono o un puzzle che porta alla parola del cruciverba.
  function secondoIndizio(p) {
    const d = p.dopo;
    let contenuto = '';
    if (d.tipo === 'suono') contenuto = '<audio id="suono" class="suono" controls preload="auto"></audio>';
    if (d.tipo === 'puzzle' && d.img) {
      contenuto = st.puzzle[p.id]
        ? `<img class="puzzle-finito" src="${esc(d.img)}" alt="Il puzzle completato" style="aspect-ratio:${Number(d.rapporto) || 1}">`
        : `<div class="puzzle" id="puzzle" style="--n:${pezziPuzzle(d)};aspect-ratio:${Number(d.rapporto) || 1}"></div>
           <p class="esito" id="esito-puzzle" role="status">Toccate due pezzi per scambiarli.</p>`;
    }
    return `<div class="secondo-indizio">
      <span class="etichetta-indizio">${d.tipo === 'puzzle' ? 'Componete il puzzle' : d.tipo === 'suono' ? 'Ascoltate bene' : 'E ora, la parola'}</span>
      ${d.testo ? testoTappa(d.testo, 'indovinello') : ''}
      ${contenuto}
    </div>`;
  }

  const pezziPuzzle = d => Math.min(5, Math.max(2, Number(d.pezzi) || 3));

  // Il suono arriva come testo: lo si trasforma in file, che tutti i telefoni riproducono.
  function preparaSuono(url) {
    const a = document.getElementById('suono');
    if (!a || !url) return;
    fetch(url).then(r => r.blob()).then(b => { a.src = URL.createObjectURL(b); }).catch(() => { a.src = url; });
  }

  function avviaPuzzle(p) {
    const d = p.dopo, n = pezziPuzzle(d), tot = n * n, box = document.getElementById('puzzle');
    box.style.setProperty('--img', `url("${d.img}")`);
    const ordine = [];
    for (let i = 0; i < tot; i++) ordine.push(i);
    do {
      for (let i = tot - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ordine[i], ordine[j]] = [ordine[j], ordine[i]]; }
    } while (ordine.every((x, i) => x === i));
    let scelto = -1;
    const disegnaPezzi = () => {
      box.innerHTML = ordine.map((pezzo, pos) => {
        const r = Math.floor(pezzo / n), c = pezzo % n;
        return `<button type="button" class="pezzo${pos === scelto ? ' scelto' : ''}" data-pos="${pos}" aria-label="Pezzo ${pos + 1}"
          style="background-position:${(c / (n - 1)) * 100}% ${(r / (n - 1)) * 100}%"></button>`;
      }).join('');
    };
    disegnaPezzi();
    box.onclick = ev => {
      const b = ev.target.closest('.pezzo');
      if (!b) return;
      const pos = Number(b.dataset.pos);
      if (scelto < 0) { scelto = pos; return disegnaPezzi(); }
      if (scelto !== pos) [ordine[scelto], ordine[pos]] = [ordine[pos], ordine[scelto]];
      scelto = -1;
      disegnaPezzi();
      if (ordine.every((x, i) => x === i)) {
        box.classList.add('risolto');
        document.getElementById('esito-puzzle').textContent = 'Ecco fatto!';
        setTimeout(() => risolviPuzzle(p), 900);
      }
    };
  }

  function risolviPuzzle(p) {
    st.puzzle[p.id] = true;
    salva();
    disegna();
  }

  function durata(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return m + (m === 1 ? ' minuto' : ' minuti');
    const h = Math.floor(m / 60), r = m % 60;
    return h + (h === 1 ? ' ora' : ' ore') + (r ? ' e ' + r + (r === 1 ? ' minuto' : ' minuti') : '');
  }

  function finale() {
    let neve = '';
    for (let i = 0; i < 22; i++) {
      const d = 2 + Math.random() * 3;
      neve += `<i style="left:${(Math.random() * 100).toFixed(1)}%;width:${d.toFixed(1)}px;height:${d.toFixed(1)}px;opacity:${(.3 + Math.random() * .5).toFixed(2)};animation-duration:${(7 + Math.random() * 9).toFixed(1)}s;animation-delay:-${(Math.random() * 12).toFixed(1)}s"></i>`;
    }
    const foto = gioco.passi.filter(p => album[p.id]);
    app.innerHTML = `${banner()}<div class="neve" aria-hidden="true">${neve}</div><div class="schermo">
      <article class="lettera finale">
        ${RAMETTO}
        <h1>Buon Natale</h1>
        ${st.inizio && st.fine ? `<p class="tempo">Ce l'avete fatta in ${durata(st.fine - st.inizio)}</p>` : ''}
        <div class="${classeTesto(gioco.finale)}">${righeLettera(gioco.finale || 'Avete trovato il tesoro!', 0.3)}</div>
        ${gioco.immagineFinale ? `<img class="foto-stampata" src="${esc(gioco.immagineFinale)}" alt="">` : ''}
        ${gioco.firma ? `<p class="firma">${esc(gioco.firma)}</p>` : ''}
      </article>
      ${G() ? `<section class="foglio cruci ricordo">${grigliaHtml(null, true)}
        <ol class="parole-finali">${G().voci.slice().sort((a, b) => a.num - b.num).map(v => `<li><b>${v.num}</b> ${esc(st.parole[v.id] || '')}</li>`).join('')}</ol></section>` : ''}
      ${foto.length ? `<section class="album"><h2>I ricordi che avete ritrovato</h2><div class="griglia-album">
        ${foto.map(p => `<figure class="ritratto"><div class="stampa"><img src="${esc(album[p.id])}" alt=""></div>${didascalia(p)}</figure>`).join('')}
      </div></section>` : ''}
      ${aiuto()}
    </div>`;
    collegaAiuto();
  }

  if ('serviceWorker' in navigator && window.isSecureContext && !prova) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* si gioca comunque, serve solo la rete */ });
  }
  avvia();
})();
