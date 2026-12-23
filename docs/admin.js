(function () {
  'use strict';
  const { esc, uid, hashRisposta, caricaImmagine, ridimensiona, prossimoFrame } = CT;
  const app = document.getElementById('app');
  const TIPI = {
    photo: { nome: 'Foto', testo: 'Indizio mostrato nell\'app' },
    puzzle: { nome: 'Enigma', testo: 'Indizio mostrato nell\'app' },
    riddle: { nome: 'Indovinello', testo: 'Testo dell\'indovinello' },
    task: { nome: 'Prova', testo: 'Cosa devono fare' }
  };
  const AIUTO_TESTO = {
    photo: 'Deve portare al luogo o all\'oggetto da fotografare.'
  };
  const parolaDi = p => Cruciverba.soloLettere(p.parola);
  const MAX_RIF = 4;

  let db = null, utente = null, doc = null, timerSalva = null, inSalvataggio = false, daSalvare = false;
  const aperte = new Set();
  // Ultima versione scritta di ogni tappa: si riscrive solo quello che cambia.
  const scrittiAdmin = {}, scrittiGioco = {};

  function nuovoDoc() {
    return {
      titolo: 'Caccia al tesoro di Natale', destinatari: '', dataLettera: 'Natale 2026', firma: '', intro: '', finale: '', immagineFinale: null,
      codice: String(Math.floor(1000 + Math.random() * 9000)), sale: uid(), passi: [],
      segreto: '', titoloCruciverba: '', testoCruciverba: '', schemaTesto: '', griglia: null
    };
  }
  function nuovoPasso(tipo) {
    return {
      id: uid(), tipo, titolo: '', apertura: '', testo: '', immagine: null, risposte: '', indizi: '', successo: '',
      tolleranza: 'normale', rif: [], verifica: 'button', timer: 0,
      parola: '', definizione: '',
      dopoTipo: '', dopoTesto: '', audio: null, puzzleImg: null, puzzleRapporto: 1, puzzlePezzi: 3
    };
  }

  // Secondo indizio: arriva dopo la foto riconosciuta (o la risposta giusta) e porta alla parola del cruciverba.
  const DOPO = {
    '': 'Nessuno: si passa subito al cruciverba',
    testo: 'Un indizio scritto',
    suono: 'Un suono da ascoltare',
    puzzle: 'Un puzzle da comporre'
  };
  const DOPO_BREVE = { testo: 'indizio scritto', suono: 'suono', puzzle: 'puzzle' };

  function bloccoDopo(p) {
    const attr = `data-passo="${p.id}"`, t = p.dopoTipo || '';
    let s = `<label class="campo"><span>Secondo indizio, dopo la foto o la risposta</span>
      <select data-campo="dopoTipo" data-ridisegna ${attr}>${Object.keys(DOPO).map(k => `<option value="${k}" ${t === k ? 'selected' : ''}>${DOPO[k]}</option>`).join('')}</select>
      <small>Aiuta i giocatori a trovare la parola da scrivere nel cruciverba.</small></label>`;
    if (!t) return s;
    s += campoArea(t === 'testo' ? 'Testo del secondo indizio' : `Testo sopra il ${t === 'suono' ? 'suono' : 'puzzle'} (facoltativo)`,
      p.dopoTesto, `data-campo="dopoTesto" data-sommario ${attr}`);
    if (t === 'suono') {
      s += `<div class="campo"><span>Suono</span>
        ${p.audio ? `<audio controls src="${esc(p.audio)}" style="width:100%;margin-bottom:.5rem"></audio>` : ''}
        <div class="bottoni"><label class="btn secondario piccolo">${p.audio ? 'Cambia suono' : 'Carica il suono'}<input class="nascosto" type="file" accept="audio/*" data-audio ${attr}></label>
        ${p.audio ? `<button type="button" class="btn secondario piccolo elimina" data-az="togli-img" data-chiave="audio" ${attr}>Rimuovi</button>` : ''}</div>
        <small>MP3 o M4A, al massimo 600 KB (circa 30 secondi).</small></div>`;
    }
    if (t === 'puzzle') {
      s += `<div class="campo"><span>Immagine del puzzle</span>${immagineCampo('puzzleImg', p.puzzleImg, p.id)}
        <small>Meglio un disegno a linee, quadrato.</small></div>
        <label class="campo"><span>Pezzi</span><select data-campo="puzzlePezzi" ${attr}>
          ${[2, 3, 4].map(n => `<option value="${n}" ${Number(p.puzzlePezzi || 3) === n ? 'selected' : ''}>${n} × ${n} (${n * n} pezzi)</option>`).join('')}
        </select></label>`;
    }
    return s;
  }

  // Collega le parole dello schema disegnato alle tappe che hanno la stessa parola.
  function collegaSchema(m) {
    const usate = new Set(), tutte = [], mancanti = [];
    m.parole.forEach((e, i) => {
      const p = doc.passi.find(x => !usate.has(x.id) && parolaDi(x) === e.parola);
      if (p) usate.add(p.id); else mancanti.push(e.parola);
      tutte.push({ id: p ? p.id : 'senza-tappa-' + i, r: e.r, c: e.c, d: e.d, n: e.parola.length, parola: e.parola, collegata: !!p });
    });
    const fuori = doc.passi.filter(p => parolaDi(p).length >= 2 && !usate.has(p.id)).map(parolaDi);
    return { tutte, mancanti, fuori };
  }

  // Lo schema si rifà solo quando cambiano le parole, l'ordine, lo schema disegnato o la parola nascosta.
  function aggiornaSchema(forza) {
    const voci = doc.passi.map(p => ({ id: p.id, parola: parolaDi(p) })).filter(v => v.parola.length >= 2);
    const segreto = Cruciverba.soloLettere(doc.segreto);
    const prima = doc.griglia || {};
    const seme = (prima.seme || 1) + (forza ? 1 : 0);
    const disegno = String(doc.schemaTesto || '').trim();
    if (disegno) {
      const firmaD = JSON.stringify(['disegnato', disegno, voci.map(v => v.id + ':' + v.parola), segreto, seme]);
      if (!forza && prima.firma === firmaD) return;
      const m = Cruciverba.daTesto(disegno);
      if (!m || m.errore) { doc.griglia = { seme, firma: firmaD, errore: m ? m.errore : 'Lo schema è vuoto.' }; return; }
      const col = collegaSchema(m), parole = {};
      col.tutte.forEach(v => { parole[v.id] = v.parola; });
      const schema = {
        w: m.w, h: m.h, staccate: 0, disegnato: true,
        voci: col.tutte.filter(v => v.collegata).map(({ id, r, c, d, n }) => ({ id, r, c, d, n }))
      };
      // Le caselle della parola nascosta si scelgono su tutto il disegno, anche prima di collegare le tappe.
      schema.segreto = segreto ? Cruciverba.scegliSegreto({ w: m.w, h: m.h, voci: col.tutte }, parole, segreto, seme) : null;
      doc.griglia = Object.assign(schema, { seme, firma: firmaD });
      return;
    }
    const firma = JSON.stringify([voci.map(v => v.id + ':' + v.parola), segreto, seme]);
    if (!forza && prima.firma === firma) return;
    const schema = Cruciverba.genera(voci, seme);
    if (!schema) { doc.griglia = { seme, firma }; return; }
    const parole = {};
    voci.forEach(v => { parole[v.id] = v.parola; });
    schema.segreto = segreto ? Cruciverba.scegliSegreto(schema, parole, segreto, seme) : null;
    doc.griglia = Object.assign(schema, { seme, firma });
  }

  function grigliaGioco(giocate) {
    const g = doc.griglia, s = doc.sale;
    if (!g || !g.voci) return null;
    const numeri = {};
    giocate.forEach((p, i) => { numeri[p.id] = i + 1; });
    const voci = g.voci.filter(v => numeri[v.id]).map(v => {
      const p = doc.passi.find(x => x.id === v.id), w = parolaDi(p);
      return {
        id: v.id, r: v.r, c: v.c, d: v.d, n: v.n, num: numeri[v.id], def: p.definizione || '',
        hash: Cruciverba.impronta(s, w), cif: Cruciverba.cifra(w, doc.codice, v.id)
      };
    });
    if (!voci.length) return null;
    const segr = Cruciverba.soloLettere(doc.segreto);
    return {
      w: g.w, h: g.h, titolo: doc.titoloCruciverba || '', testo: doc.testoCruciverba || '', voci,
      segreto: segr && g.segreto && !g.segreto.mancanti.length ? { celle: g.segreto.celle, hash: Cruciverba.impronta(s, segr) } : null
    };
  }

  function anteprima() {
    const disegno = String(doc.schemaTesto || '').trim();
    if (disegno) return anteprimaDisegno(disegno);
    const g = doc.griglia;
    if (!g || !g.voci) return '<p class="nota">Scrivi la "Parola nel cruciverba" nelle tappe: lo schema si crea da solo.</p>';
    const parole = {}, et = {}, avvisi = [];
    doc.passi.forEach((p, i) => { parole[p.id] = parolaDi(p); et[p.id] = i + 1; });
    if (g.staccate) avvisi.push(`${g.staccate === 1 ? 'Una parola non si incrocia' : g.staccate + ' parole non si incrociano'} con le altre: prova un'altra disposizione o cambia qualche parola.`);
    if (g.segreto && g.segreto.mancanti.length) avvisi.push(`Per la parola nascosta mancano nel cruciverba le lettere: ${g.segreto.mancanti.join(', ')}.`);
    if (doc.passi.some(p => parolaDi(p).length >= 2 && problemi(p).length)) avvisi.push('Le tappe incomplete non compaiono ai giocatori, e neanche la loro parola nel cruciverba.');
    return Cruciverba.html(g, { lettere: Cruciverba.lettere(g, parole), etichette: et, segreto: g.segreto ? g.segreto.celle : null }) +
      avvisi.map(a => `<p class="avviso no">${esc(a)}</p>`).join('') +
      (g.segreto && !g.segreto.mancanti.length ? '<p class="nota">Le caselle gialle, nell\'ordine dei numeri piccoli, formano la parola nascosta.</p>' : '');
  }

  function anteprimaDisegno(disegno) {
    const m = Cruciverba.daTesto(disegno);
    if (!m || m.errore) return `<p class="avviso no">${esc(m ? m.errore : 'Lo schema è vuoto.')}</p>`;
    const col = collegaSchema(m), parole = {}, et = {}, avvisi = [], g = doc.griglia || {};
    col.tutte.forEach(v => {
      parole[v.id] = v.parola;
      const i = doc.passi.findIndex(p => p.id === v.id);
      et[v.id] = i >= 0 ? i + 1 : '?';
    });
    if (col.mancanti.length) avvisi.push(`Nessuna tappa ha ancora come parola: ${col.mancanti.join(', ')}. Nell'anteprima hanno il "?" e i giocatori non le vedranno finché non le colleghi a una tappa.`);
    if (col.fuori.length) avvisi.push(`Queste parole delle tappe non sono nello schema disegnato: ${col.fuori.join(', ')}.`);
    if (g.segreto && g.segreto.mancanti.length) avvisi.push(`Per la parola nascosta mancano nel cruciverba le lettere: ${g.segreto.mancanti.join(', ')}.`);
    if (doc.passi.some(p => parolaDi(p).length >= 2 && problemi(p).length)) avvisi.push('Le tappe incomplete non compaiono ai giocatori, e neanche la loro parola nel cruciverba.');
    return `<p class="nota">Schema disegnato da te: ${m.parole.length} parole, ${m.w} colonne per ${m.h} righe.</p>` +
      Cruciverba.html({ w: m.w, h: m.h, voci: col.tutte }, { lettere: Cruciverba.lettere({ voci: col.tutte }, parole), etichette: et, segreto: g.segreto ? g.segreto.celle : null }) +
      avvisi.map(a => `<p class="avviso no">${esc(a)}</p>`).join('') +
      (g.segreto && !g.segreto.mancanti.length ? '<p class="nota">Le caselle gialle, nell\'ordine dei numeri piccoli, formano la parola nascosta.</p>' : '');
  }

  const righe = t => String(t || '').split('\n').map(s => s.trim()).filter(Boolean);

  function problemi(p) {
    const m = [];
    if (!p.testo.trim()) m.push('manca il testo');
    if ((p.tipo === 'riddle' || p.tipo === 'puzzle') && !righe(p.risposte).length) m.push('manca la risposta');
    if (p.tipo === 'task' && p.verifica === 'code' && !righe(p.risposte).length) m.push('manca il codice');
    if (p.tipo === 'photo' && !p.rif.length) m.push('manca la foto corretta');
    if (p.dopoTipo === 'testo' && !String(p.dopoTesto || '').trim()) m.push('manca il secondo indizio');
    if (p.dopoTipo === 'suono' && !p.audio) m.push('manca il suono');
    if (p.dopoTipo === 'puzzle' && !p.puzzleImg) m.push('manca l\'immagine del puzzle');
    if (String(p.parola || '').trim() && parolaDi(p).length < 2) m.push('parola del cruciverba troppo corta');
    return m;
  }

  function creaGioco() {
    const s = doc.sale;
    const giocate = doc.passi.filter(p => !problemi(p).length);
    return {
      griglia: grigliaGioco(giocate),
      titolo: doc.titolo, destinatari: doc.destinatari, dataLettera: doc.dataLettera, firma: doc.firma,
      intro: doc.intro, finale: doc.finale, immagineFinale: doc.immagineFinale, sale: s,
      org: hashRisposta(s, doc.codice),
      passi: giocate.map((p, i) => ({
        id: p.id, tipo: p.tipo, titolo: p.titolo.trim() || `Tappa ${i + 1}`, apertura: p.apertura || '', testo: p.testo, immagine: p.immagine,
        indizi: righe(p.indizi), successo: p.successo,
        risposte: righe(p.risposte).map(r => hashRisposta(s, r)),
        verifica: p.verifica, timer: p.tipo === 'task' ? Math.max(0, Number(p.timer) || 0) : 0,
        tolleranza: p.tolleranza,
        rif: p.tipo === 'photo' ? p.rif.map(r => r.desc) : [],
        dopo: p.dopoTipo ? {
          tipo: p.dopoTipo, testo: p.dopoTesto || '',
          audio: p.dopoTipo === 'suono' ? p.audio : null,
          img: p.dopoTipo === 'puzzle' ? p.puzzleImg : null,
          rapporto: p.puzzleRapporto || 1, pezzi: Number(p.puzzlePezzi) || 3
        } : null
      }))
    };
  }

  function stato(testo, err) {
    const s = document.getElementById('stato');
    if (s) { s.textContent = testo; s.className = 'stato' + (err ? ' errore' : ''); }
  }

  function modificato() {
    stato('Modifiche…');
    clearTimeout(timerSalva);
    timerSalva = setTimeout(salva, 700);
  }

  async function salva() {
    if (inSalvataggio) { daSalvare = true; return; }
    inSalvataggio = true;
    stato('Salvataggio…');
    aggiornaSchema(false);
    const ant = document.getElementById('anteprima-cruci');
    if (ant) ant.innerHTML = anteprima();
    // Senza rete Firebase tiene le modifiche e le invia appena torna il segnale.
    const lento = setTimeout(() => stato('In attesa di connessione…'), 10000);
    try {
      await scriviTutto();
      stato('Salvato');
    } catch (e) {
      const motivo = e && e.code === 'permission-denied' ? 'account non autorizzato'
        : e && (e.code === 'invalid-argument' || /QuotaExceeded|quota/i.test(String(e.name || e.message))) ? 'tappa troppo pesante, togli un\'immagine'
        : 'controlla la connessione';
      stato('NON salvato: ' + motivo, true);
    }
    clearTimeout(lento);
    inSalvataggio = false;
    if (daSalvare) { daSalvare = false; salva(); }
  }

  // Dati dell'organizzatore (privati) e versione per i giocatori (senza soluzioni in chiaro).
  async function scriviTutto() {
    const lavori = [];
    const scriviRaccolta = (raccolta, passi, scritti) => {
      const presenti = new Set(passi.map(p => p.id));
      for (const p of passi) {
        const j = JSON.stringify(p);
        if (scritti[p.id] !== j) lavori.push(db.scrivi(raccolta + '/' + p.id, p).then(() => { scritti[p.id] = j; }));
      }
      for (const id of Object.keys(scritti)) {
        if (!presenti.has(id)) lavori.push(db.elimina(raccolta + '/' + id).then(() => { delete scritti[id]; }));
      }
    };
    const testa = Object.assign({}, doc, { ordine: doc.passi.map(p => p.id) });
    delete testa.passi;
    lavori.push(db.scrivi('config/admin', testa));
    scriviRaccolta('passiAdmin', doc.passi, scrittiAdmin);

    const g = creaGioco();
    const testaG = Object.assign({}, g, { ordine: g.passi.map(p => p.id) });
    delete testaG.passi;
    scriviRaccolta('passiGioco', g.passi, scrittiGioco);
    lavori.push(db.scrivi('gioco/principale', testaG));
    await Promise.all(lavori);
  }

  function schermoAccesso(errore) {
    app.innerHTML = `<div class="accesso"><div class="riquadro">
      <h2>Area organizzatore</h2>
      <p class="nota" style="margin-bottom:1rem">Entra con l'account Google autorizzato nelle regole di Firebase.</p>
      ${errore ? `<p class="avviso no">${esc(errore)}</p>` : ''}
      <button class="btn largo" id="google">Accedi con Google</button>
    </div></div>`;
    document.getElementById('google').onclick = async () => {
      try { await db.accedi(); } catch (e) { schermoAccesso('Accesso non riuscito (' + (e.code || e.message) + ').'); }
    };
  }

  function nonAutorizzato() {
    app.innerHTML = `<div class="accesso"><div class="riquadro">
      <h2>Account non autorizzato</h2>
      <p>Hai fatto l'accesso come <b>${esc(utente && utente.email)}</b>, ma questo indirizzo non è nelle regole di Firestore.</p>
      <p class="nota">Aggiungilo nella Console Firebase, in Firestore > Regole, oppure entra con un altro account.</p>
      <button class="btn largo" id="esci" style="margin-top:1rem">Esci e cambia account</button>
    </div></div>`;
    document.getElementById('esci').onclick = () => db.esci();
  }

  async function avvio() {
    try { db = await CT.db; } catch (e) {
      app.innerHTML = '<div class="accesso"><div class="riquadro"><h2>Errore</h2><p>Non riesco a caricare l\'app. Controlla la connessione e ricarica la pagina.</p></div></div>';
      return;
    }
    db.utente(u => {
      const prima = utente && utente.email;
      utente = u;
      if (!u) { doc = null; return schermoAccesso(); }
      if (!doc || prima !== u.email) carica();
    });
  }

  async function carica() {
    let c, pa, pg;
    try {
      c = await db.leggi('config/admin');
      pa = await db.leggiTutti('passiAdmin');
      pg = await db.leggiTutti('passiGioco');
    } catch (e) {
      if (e && e.code === 'permission-denied') return nonAutorizzato();
      return schermoAccesso('Non riesco a leggere i dati (' + (e.code || e.message) + ').');
    }
    doc = c ? c.dati : nuovoDoc();
    const mappa = {};
    pa.forEach(x => { mappa[x.id] = x.dati; scrittiAdmin[x.id] = JSON.stringify(x.dati); });
    pg.forEach(x => { scrittiGioco[x.id] = JSON.stringify(x.dati); });
    const ordine = doc.ordine || [];
    doc.passi = ordine.map(id => mappa[id]).filter(Boolean).concat(pa.filter(x => !ordine.includes(x.id)).map(x => x.dati));
    delete doc.ordine;
    disegna();
  }

  function esporta() {
    const blob = new Blob([JSON.stringify(doc)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'caccia-al-tesoro-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function importa(file) {
    let d;
    try { d = JSON.parse(await file.text()); } catch (e) { return alert('Questo file non è una copia della caccia.'); }
    if (!d || !Array.isArray(d.passi)) return alert('Questo file non è una copia della caccia.');
    if (d.soloTappe) return aggiungiTappe(d);
    if (!confirm('Sostituire la caccia attuale con quella del file?')) return;
    doc = Object.assign(nuovoDoc(), d);
    doc.passi = d.passi.map(p => Object.assign(nuovoPasso(p.tipo || 'photo'), p));
    doc.griglia = null;
    ridisegna();
    modificato();
  }

  const CAMPI_FILE = {
    titolo: 'titolo', apertura: 'introduzione', testo: 'indizio nell\'app',
    dopoTipo: 'tipo di secondo indizio', dopoTesto: 'secondo indizio', audio: 'suono', puzzleImg: 'immagine del puzzle', puzzlePezzi: 'pezzi del puzzle',
    successo: 'ricordo dopo la tappa', indizi: 'aiutini', definizione: 'definizione nel cruciverba', risposte: 'risposte'
  };
  const CAMPI_CACCIA = {
    titolo: 'titolo', destinatari: 'scritta sulla busta', dataLettera: 'data della lettera', intro: 'lettera iniziale',
    firma: 'firma', finale: 'lettera finale', titoloCruciverba: 'titolo del cruciverba', testoCruciverba: 'testo sopra il cruciverba', segreto: 'parola nascosta'
  };

  // File con sole tappe (e magari lo schema del cruciverba): si aggiungono, il resto resta com'è.
  // Una tappa con la stessa parola gia' presente viene solo completata nei campi vuoti, senza duplicarla
  // e senza toccare quello che hai gia' scritto. "rimuovi" elenca le parole delle tappe da eliminare.
  function aggiungiTappe(d) {
    // "rinomina": { "VECCHIA": "NUOVA" } cambia la parola di una tappa senza spostarla ne' perderne le foto.
    const rinomina = {};
    Object.keys(d.rinomina || {}).forEach(k => { const a = Cruciverba.soloLettere(k), b = Cruciverba.soloLettere(d.rinomina[k]); if (a && b) rinomina[a] = b; });
    const parolaNuova = x => rinomina[parolaDi(x)] || parolaDi(x);
    const togli = (d.rimuovi || []).map(w => Cruciverba.soloLettere(w)).filter(Boolean);
    const corrisponde = x => [x.parola, x.titolo].concat(righe(x.risposte)).some(v => togli.includes(Cruciverba.soloLettere(v)));
    const daTogliere = doc.passi.filter(corrisponde);
    // Due tappe con la stessa parola (dopo la rinomina): resta quella con piu' foto di riferimento.
    const doppie = [];
    const nelFile = d.passi.map(p => Cruciverba.soloLettere(p.parola)).filter(Boolean);
    nelFile.forEach(w => {
      const uguali = doc.passi.filter(x => !daTogliere.includes(x) && parolaNuova(x) === w);
      if (uguali.length < 2) return;
      const tieni = uguali.reduce((a, b) => ((b.rif || []).length > (a.rif || []).length ? b : a));
      doppie.push(...uguali.filter(x => x !== tieni));
    });
    const restanti = doc.passi.filter(x => !daTogliere.includes(x) && !doppie.includes(x));
    const nuove = [], completamenti = [];
    for (const p of d.passi) {
      const w = Cruciverba.soloLettere(p.parola);
      const esistente = w && restanti.find(x => parolaNuova(x) === w);
      if (esistente) completamenti.push([esistente, p]);
      else nuove.push(Object.assign(nuovoPasso(p.tipo || 'photo'), p, { id: uid() }));
    }
    const msg = [];
    const rinominate = restanti.filter(x => rinomina[parolaDi(x)]);
    if (rinominate.length) msg.push(`Cambio la parola: ${rinominate.map(x => parolaDi(x) + ' diventa ' + rinomina[parolaDi(x)]).join(', ')}.`);
    if (daTogliere.length) msg.push(`Elimino ${daTogliere.length === 1 ? 'la tappa' : 'le tappe'}: ${daTogliere.map(x => x.titolo || parolaDi(x) || 'senza titolo').join(', ')}.`);
    if (doppie.length) msg.push(`Elimino le copie doppie: ${doppie.map(x => parolaDi(x)).join(', ')}.`);
    if (nuove.length) msg.push(`Aggiungo ${nuove.length} tappe.`);
    if (completamenti.length) {
      msg.push(`Alle tappe già presenti (${completamenti.map(c => parolaNuova(c[0])).join(', ')}) aggiungo ciò che manca` +
        (Array.isArray(d.sovrascrivi) && d.sovrascrivi.length ? '.' : ', senza cambiare quello che hai scritto.'));
    }
    // "ordine": parole nell'ordine di gioco; le tappe non elencate restano in fondo.
    const ordine = (Array.isArray(d.ordine) ? d.ordine : []).map(w => Cruciverba.soloLettere(w));
    const posto = x => { const i = ordine.indexOf(parolaNuova(x)); return i < 0 ? ordine.length : i; };
    const unite = restanti.concat(nuove);
    const finali = ordine.length ? unite.slice().sort((a, b) => posto(a) - posto(b)) : unite;
    if (finali.some((x, i) => x !== unite[i])) msg.push(`Rimetto le tappe in ordine: ${finali.map(x => parolaNuova(x) || x.titolo || 'senza titolo').join(', ')}.`);
    // "sovrascrivi": campi delle tappe che il file sostituisce anche se sono gia' scritti.
    const sovrascrivi = Array.isArray(d.sovrascrivi) ? d.sovrascrivi : [];
    if (completamenti.length && sovrascrivi.length) msg.push(`Nelle tappe già presenti sostituisco: ${sovrascrivi.map(k => CAMPI_FILE[k] || k).join(', ')}.`);
    // "caccia": testi generali (lettere, firma...) da impostare.
    const generali = d.caccia && typeof d.caccia === 'object' ? Object.keys(d.caccia).filter(k => CAMPI_CACCIA[k]) : [];
    if (generali.length) msg.push(`Imposto: ${generali.map(k => CAMPI_CACCIA[k]).join(', ')}.`);
    if (d.schemaTesto) msg.push('Imposto lo schema disegnato del cruciverba.');
    msg.push('Il resto della caccia resta com\'è. Procedo?');
    if (!confirm(msg.join('\n'))) return;
    rinominate.forEach(x => { x.parola = rinomina[parolaDi(x)]; });
    const vuoto = v => v == null || v === '' || (Array.isArray(v) && !v.length);
    for (const [es, p] of completamenti) {
      for (const k of Object.keys(p)) {
        if (k !== 'id' && k !== 'rif' && (vuoto(es[k]) || sovrascrivi.includes(k))) es[k] = p[k];
      }
      if (vuoto(es.rif)) es.rif = p.rif || [];
    }
    generali.forEach(k => { doc[k] = d.caccia[k]; });
    doc.passi = finali;
    if (d.schemaTesto) doc.schemaTesto = d.schemaTesto;
    ridisegna();
    modificato();
  }

  function immagineCampo(chiave, valore, passoId) {
    const attr = `data-img="${chiave}" ${passoId ? `data-passo="${passoId}"` : ''}`;
    return `${valore ? `<img class="miniatura" src="${esc(valore)}" alt="">` : ''}
      <div class="bottoni">
        <label class="btn secondario piccolo">${valore ? 'Cambia immagine' : 'Aggiungi immagine'}<input class="nascosto" type="file" accept="image/*" ${attr}></label>
        ${valore ? `<button type="button" class="btn secondario piccolo elimina" data-az="togli-img" data-chiave="${chiave}" ${passoId ? `data-passo="${passoId}"` : ''}>Rimuovi</button>` : ''}
      </div>`;
  }

  function campoTesto(etichetta, valore, attr, aiuto) {
    return `<label class="campo"><span>${esc(etichetta)}</span><input type="text" autocomplete="off" value="${esc(valore)}" ${attr}>${aiuto ? `<small>${esc(aiuto)}</small>` : ''}</label>`;
  }
  function campoArea(etichetta, valore, attr, aiuto) {
    return `<label class="campo"><span>${esc(etichetta)}</span><textarea ${attr}>${esc(valore)}</textarea>${aiuto ? `<small>${esc(aiuto)}</small>` : ''}</label>`;
  }

  function corpoFoto(p) {
    const attr = `data-passo="${p.id}"`;
    return `<div class="campo"><span>Foto corretta dell'oggetto</span>
      <div class="foto-rif">${p.rif.map(r => {
        const q = Matcher.qualita(r);
        return `<figure><img src="${esc(r.anteprima)}" alt="">
          <button type="button" aria-label="Elimina foto" data-az="togli-rif" data-rif="${r.id}" ${attr}>✕</button>
          <figcaption class="${q.livello}">${esc(q.testo)}</figcaption></figure>`;
      }).join('')}</div>
      ${p.rif.length < MAX_RIF ? `<div class="bottoni">
        <label class="btn piccolo">Scatta<input class="nascosto" type="file" accept="image/*" capture="environment" data-rif-nuova ${attr}></label>
        <label class="btn secondario piccolo">Scegli dalla galleria<input class="nascosto" type="file" accept="image/*" data-rif-nuova ${attr}></label>
      </div>` : ''}
      <small>Scatta da vicino, con l'oggetto ben visibile. Puoi aggiungere fino a ${MAX_RIF} foto da angoli diversi: ne basta una riconosciuta.</small>
      <div id="msg-rif-${p.id}"></div>
    </div>
    <label class="campo"><span>Quanto deve essere simile</span>
      <select data-campo="tolleranza" ${attr}>
        <option value="facile" ${p.tolleranza === 'facile' ? 'selected' : ''}>Facile: accetta anche inquadrature diverse</option>
        <option value="normale" ${p.tolleranza === 'normale' ? 'selected' : ''}>Normale</option>
        <option value="severa" ${p.tolleranza === 'severa' ? 'selected' : ''}>Severa: deve essere quasi identica</option>
      </select></label>
    ${p.rif.length ? `<div class="campo"><span>Prova il riconoscimento</span>
      <div class="bottoni"><label class="btn secondario piccolo">Prova una foto<input class="nascosto" type="file" accept="image/*" capture="environment" data-prova ${attr}></label></div>
      <small>Fotografa l'oggetto come farebbero i giocatori, poi anche un oggetto sbagliato.</small>
      <div id="msg-prova-${p.id}"></div></div>` : ''}`;
  }

  function corpoVerifica(p) {
    const attr = `data-passo="${p.id}"`;
    if (p.tipo === 'riddle' || p.tipo === 'puzzle') {
      return campoArea('Risposte accettate', p.risposte, `data-campo="risposte" data-sommario ${attr}`, 'Una per riga. Maiuscole, accenti, punteggiatura e articolo iniziale non contano.');
    }
    if (p.tipo === 'photo') return corpoFoto(p);
    return `<label class="campo"><span>Come si supera</span>
      <select data-campo="verifica" data-ridisegna ${attr}>
        <option value="button" ${p.verifica === 'button' ? 'selected' : ''}>Premono "Prova superata!"</option>
        <option value="code" ${p.verifica === 'code' ? 'selected' : ''}>Devono inserire un codice</option>
      </select></label>
      ${p.verifica === 'code' ? campoArea('Codici accettati', p.risposte, `data-campo="risposte" data-sommario ${attr}`, 'Uno per riga. Puoi nasconderlo su un biglietto o darlo a voce a prova finita.') : ''}
      <label class="campo"><span>Tempo limite in secondi</span><input type="number" min="0" inputmode="numeric" value="${Number(p.timer) || 0}" data-campo="timer" ${attr}><small>0 = nessun limite.</small></label>`;
  }

  function sommario(p) {
    const m = problemi(p);
    const dettagli = [TIPI[p.tipo].nome];
    if (p.dopoTipo) dettagli.push('poi ' + DOPO_BREVE[p.dopoTipo]);
    if (parolaDi(p)) dettagli.push(parolaDi(p));
    return m.length
      ? `<small class="manca">${esc(dettagli.join(' · '))} · ${esc(m.join(', '))}: non verrà giocata</small>`
      : `<small>${esc(dettagli.join(' · '))}</small>`;
  }

  function schedaTappa(p, i) {
    const attr = `data-passo="${p.id}"`, tot = doc.passi.length;
    return `<details class="tappa" ${aperte.has(p.id) ? 'open' : ''} ${attr}>
      <summary>
        <span class="num">${i + 1}</span>
        <span class="nome"><b data-nome="${p.id}">${esc(p.titolo || 'Senza titolo')}</b><span data-somm="${p.id}">${sommario(p)}</span></span>
        <span class="frecce">
          <button type="button" aria-label="Sposta su" data-az="su" ${attr} ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" aria-label="Sposta giù" data-az="giu" ${attr} ${i === tot - 1 ? 'disabled' : ''}>↓</button>
        </span>
      </summary>
      <div class="dentro">
        <label class="campo"><span>Tipo di tappa</span><select data-campo="tipo" data-ridisegna ${attr}>
          ${Object.keys(TIPI).map(t => `<option value="${t}" ${p.tipo === t ? 'selected' : ''}>${TIPI[t].nome}</option>`).join('')}
        </select></label>
        ${campoTesto('Titolo', p.titolo, `data-campo="titolo" ${attr}`)}
        ${campoArea('Introduzione (facoltativa)', p.apertura, `data-campo="apertura" ${attr}`, 'In carattere normale, prima dell\'indovinello. L\'indovinello e il secondo indizio compaiono in corsivo.')}
        ${campoArea(TIPI[p.tipo].testo, p.testo, `data-campo="testo" data-sommario ${attr}`, AIUTO_TESTO[p.tipo])}
        <div class="campo"><span>Immagine da mostrare (facoltativa)</span>${immagineCampo('immagine', p.immagine, p.id)}</div>
        ${corpoVerifica(p)}
        ${bloccoDopo(p)}
        ${campoTesto('Parola nel cruciverba', p.parola, `data-campo="parola" data-sommario ${attr}`, 'La scriveranno nella griglia dopo aver superato la tappa. Spazi e accenti non contano. Vuota = nessuna parola.')}
        ${campoTesto('Definizione nel cruciverba', p.definizione, `data-campo="definizione" ${attr}`, 'Facoltativa: compare accanto al numero della tappa quando la superano.')}
        ${campoArea('Indizi', p.indizi, `data-campo="indizi" ${attr}`, 'Uno per riga: i giocatori li sbloccano uno alla volta.')}
        ${campoArea('Ricordo o dedica dopo aver superato la tappa', p.successo, `data-campo="successo" ${attr}`, 'Facoltativo. Compare sotto la loro foto.')}
        <button type="button" class="btn secondario piccolo elimina" data-az="elimina" ${attr}>Elimina tappa</button>
      </div>
    </details>`;
  }

  function disegna() {
    app.innerHTML = `
    <header class="testata"><div><h1>Organizzatore</h1><span class="stato" id="stato">Salvato</span>
      <a class="btn secondario piccolo chiaro" href="index.html?prova=1" target="_blank" rel="noopener">Prova</a>
      <a class="btn piccolo" href="diretta.html">Diretta</a></div></header>
    <div class="colonna">
      ${db.modo === 'locale' ? '<p class="avviso no">Prova locale: Firebase non è ancora configurato, i dati restano solo in questo browser.</p>' : ''}
      <section class="riquadro">
        <h2>Link</h2>
        <p class="nota">Giocatori</p>
        <div class="collegamento" id="link-giocatori">${esc(CT.base())}</div>
        ${navigator.clipboard ? '<button type="button" class="btn secondario piccolo copia" data-copia="link-giocatori">Copia</button>' : ''}
        <p class="nota">Organizzatore</p>
        <div class="collegamento" id="link-admin">${esc(CT.base())}admin.html</div>
        ${navigator.clipboard ? '<button type="button" class="btn secondario piccolo copia" data-copia="link-admin">Copia</button>' : ''}
        <p class="nota">Funzionano con qualsiasi connessione, anche il 4G. Il PC non serve.</p>
        <p class="nota">Accesso come ${esc(utente.email)} · <a href="#" data-az="esci">Esci</a></p>
      </section>
      <section class="riquadro">
        <h2>La caccia</h2>
        ${campoTesto('Titolo', doc.titolo, 'data-doc="titolo"', 'Compare solo dopo la lettera, come nome della pagina.')}
        ${campoTesto('Scritta sulla busta', doc.destinatari, 'data-doc="destinatari"', 'Per esempio: Per i nostri grandi')}
        ${campoTesto('Data in cima alla lettera', doc.dataLettera, 'data-doc="dataLettera"')}
        ${campoArea('Lettera iniziale', doc.intro, 'data-doc="intro" style="min-height:11em"', 'Compare riga dopo riga quando aprono la busta.')}
        ${campoTesto('Firma', doc.firma, 'data-doc="firma"', 'Per esempio: I vostri nipoti')}
        ${campoArea('Lettera finale', doc.finale, 'data-doc="finale" style="min-height:8em"', 'Compare quando trovano il tesoro, insieme all\'album delle foto scattate.')}
        <div class="campo"><span>Immagine finale (facoltativa)</span>${immagineCampo('immagineFinale', doc.immagineFinale)}</div>
        ${campoTesto('Codice organizzatore', doc.codice, 'data-doc="codice"', 'Tienilo per te: sblocca una tappa se il gioco si inceppa e permette di ricominciare.')}
      </section>
      <section class="riquadro">
        <h2>Cruciverba</h2>
        ${campoTesto('Titolo del cruciverba', doc.titoloCruciverba, 'data-doc="titoloCruciverba"', 'Se lo lasci vuoto: Il vostro cruciverba')}
        ${campoArea('Testo sopra il cruciverba vuoto', doc.testoCruciverba, 'data-doc="testoCruciverba"', 'Compare subito dopo la lettera iniziale. Se lo lasci vuoto c\'è un testo già pronto.')}
        ${campoTesto('Parola nascosta', doc.segreto, 'data-doc="segreto"', 'Le sue lettere si colorano nel cruciverba, in ordine. Alla fine la scrivono per aprire la lettera finale.')}
        <div id="anteprima-cruci">${anteprima()}</div>
        <button type="button" class="btn secondario piccolo" data-az="rigenera">Prova un'altra disposizione</button>
        ${campoArea('Schema disegnato da te (facoltativo)', doc.schemaTesto, 'data-doc="schemaTesto" class="schema-testo" wrap="off" spellcheck="false" autocapitalize="characters"', 'Se lo compili, il cruciverba è esattamente questo: una riga di testo per ogni riga della griglia, una lettera per casella e un punto per ogni casella vuota. Ogni parola si collega alla tappa con la stessa "Parola nel cruciverba". Lascialo vuoto per farlo comporre in automatico.')}
      </section>
      <div class="sezione"><h2>Tappe</h2><span class="nota">${doc.passi.length ? `${creaGioco().passi.length} pronte su ${doc.passi.length}` : ''}</span></div>
      <div id="tappe">${doc.passi.map(schedaTappa).join('')}</div>
      <section class="riquadro" style="margin-top:12px">
        <h2 style="font-size:1rem;margin-bottom:0">Aggiungi una tappa</h2>
        <div class="aggiungi">${Object.keys(TIPI).map(t => `<button type="button" class="btn secondario piccolo" data-az="aggiungi" data-tipo="${t}">${TIPI[t].nome}</button>`).join('')}</div>
      </section>
      <section class="riquadro">
        <h2>Copia di sicurezza</h2>
        <div class="bottoni">
          <button type="button" class="btn secondario piccolo" data-az="esporta">Scarica una copia</button>
          <label class="btn secondario piccolo">Carica una copia<input class="nascosto" type="file" accept="application/json,.json" data-importa></label>
        </div>
        <p class="nota">Il file contiene tutta la caccia, soluzioni comprese: tienilo per te.</p>
      </section>
    </div>`;
  }

  const trova = id => doc.passi.find(p => p.id === id);

  function ridisegna() {
    const y = window.scrollY;
    disegna();
    window.scrollTo(0, y);
  }

  app.addEventListener('input', ev => {
    const t = ev.target;
    if (t.dataset.doc) { doc[t.dataset.doc] = t.value; return modificato(); }
    if (t.dataset.campo && t.dataset.passo && t.tagName !== 'SELECT') {
      const p = trova(t.dataset.passo);
      p[t.dataset.campo] = t.value;
      if (t.dataset.campo === 'titolo') {
        const n = app.querySelector(`[data-nome="${p.id}"]`);
        if (n) n.textContent = p.titolo || 'Senza titolo';
      }
      if (t.dataset.sommario !== undefined) {
        const s = app.querySelector(`[data-somm="${p.id}"]`);
        if (s) s.innerHTML = sommario(p);
      }
      modificato();
    }
  });

  app.addEventListener('toggle', ev => {
    const d = ev.target;
    if (d.classList && d.classList.contains('tappa')) {
      if (d.open) aperte.add(d.dataset.passo); else aperte.delete(d.dataset.passo);
    }
  }, true);

  app.addEventListener('change', async ev => {
    const t = ev.target;
    if (t.tagName === 'SELECT' && t.dataset.campo) {
      trova(t.dataset.passo)[t.dataset.campo] = t.value;
      modificato();
      if (t.dataset.ridisegna !== undefined) ridisegna();
      return;
    }
    if (t.type !== 'file' || !t.files[0]) return;
    const file = t.files[0];
    t.value = '';
    if (t.dataset.importa !== undefined) return importa(file);
    if (t.dataset.img) return impostaImmagine(t, file);
    if (t.dataset.audio !== undefined) return impostaAudio(t.dataset.passo, file);
    if (t.dataset.rifNuova !== undefined) return aggiungiRif(t.dataset.passo, file);
    if (t.dataset.prova !== undefined) return provaFoto(t.dataset.passo, file);
  });

  async function impostaImmagine(t, file) {
    try {
      const img = await caricaImmagine(file);
      if (t.dataset.img === 'puzzleImg') {
        // JPEG: anche un disegno a colori resta sotto il limite di Firebase.
        const c = ridimensiona(img, 800), p = trova(t.dataset.passo);
        p.puzzleImg = c.toDataURL('image/jpeg', 0.86);
        p.puzzleRapporto = +(c.width / c.height).toFixed(3);
      } else {
        // Firebase accetta al massimo circa 1 MB per tappa: immagini contenute.
        const url = ridimensiona(img, 900).toDataURL('image/jpeg', 0.72);
        if (t.dataset.passo) trova(t.dataset.passo)[t.dataset.img] = url; else doc[t.dataset.img] = url;
      }
      ridisegna();
      modificato();
    } catch (e) { alert('Non riesco a leggere questa immagine.'); }
  }

  function impostaAudio(id, file) {
    if (file.size > 600 * 1024) {
      return alert(`Questo suono pesa ${Math.round(file.size / 1024)} KB: il massimo è 600 KB. Accorcialo o salvalo in MP3.`);
    }
    const r = new FileReader();
    r.onload = () => { trova(id).audio = r.result; ridisegna(); modificato(); };
    r.onerror = () => alert('Non riesco a leggere questo suono.');
    r.readAsDataURL(file);
  }

  async function aggiungiRif(id, file) {
    const box = document.getElementById('msg-rif-' + id);
    box.innerHTML = '<p class="avviso">Analizzo la foto…</p>';
    await prossimoFrame();
    try {
      const img = await caricaImmagine(file);
      const f = Matcher.estrai(img);
      trova(id).rif.push({
        id: uid(), n: f.n, forti: f.forti, desc: Matcher.codifica(f),
        anteprima: ridimensiona(img, 280).toDataURL('image/jpeg', 0.7)
      });
      ridisegna();
      modificato();
    } catch (e) {
      box.innerHTML = '<p class="avviso no">Non riesco a leggere questa foto.</p>';
    }
  }

  async function provaFoto(id, file) {
    const box = document.getElementById('msg-prova-' + id);
    box.innerHTML = '<p class="avviso">Confronto…</p>';
    await prossimoFrame();
    try {
      const p = trova(id);
      const q = Matcher.estrai(await caricaImmagine(file));
      let m = 0;
      for (const r of p.rif) {
        m = Math.max(m, Matcher.confronta(Matcher.decodifica(r.desc), q).punteggio);
        await prossimoFrame();
      }
      const s = Matcher.TOLLERANZA[p.tolleranza];
      box.innerHTML = m >= s
        ? `<p class="avviso si">Riconosciuta: i giocatori passerebbero (punteggio ${m}, ne servono ${s}).</p>`
        : `<p class="avviso no">Non riconosciuta: i giocatori verrebbero fermati (punteggio ${m}, ne servono ${s}).</p>`;
    } catch (e) {
      box.innerHTML = '<p class="avviso no">Non riesco a leggere questa foto.</p>';
    }
  }

  app.addEventListener('click', async ev => {
    const c = ev.target.closest('[data-copia]');
    if (!c) return;
    try {
      await navigator.clipboard.writeText(document.getElementById(c.dataset.copia).textContent);
      c.textContent = 'Copiato';
      setTimeout(() => { c.textContent = 'Copia'; }, 1500);
    } catch (e) { c.textContent = 'Non riuscito'; }
  });

  app.addEventListener('click', ev => {
    const b = ev.target.closest('[data-az]');
    if (!b) return;
    ev.preventDefault();
    const az = b.dataset.az, id = b.dataset.passo, i = doc.passi.findIndex(p => p.id === id);
    if (az === 'aggiungi') {
      const p = nuovoPasso(b.dataset.tipo);
      doc.passi.push(p);
      aperte.add(p.id);
    } else if (az === 'su' || az === 'giu') {
      const j = az === 'su' ? i - 1 : i + 1;
      const t = doc.passi[i]; doc.passi[i] = doc.passi[j]; doc.passi[j] = t;
    } else if (az === 'elimina') {
      if (!confirm('Eliminare questa tappa?')) return;
      doc.passi.splice(i, 1);
    } else if (az === 'togli-rif') {
      const p = trova(id);
      p.rif = p.rif.filter(r => r.id !== b.dataset.rif);
    } else if (az === 'rigenera') {
      aggiornaSchema(true);
      const ant = document.getElementById('anteprima-cruci');
      if (ant) ant.innerHTML = anteprima();
      modificato();
      return;
    } else if (az === 'esporta') {
      esporta();
      return;
    } else if (az === 'esci') {
      db.esci();
      return;
    } else if (az === 'togli-img') {
      if (id) trova(id)[b.dataset.chiave] = null; else doc[b.dataset.chiave] = null;
    } else return;
    ridisegna();
    modificato();
  });

  window.addEventListener('beforeunload', ev => {
    if (timerSalva && document.getElementById('stato') && document.getElementById('stato').textContent !== 'Salvato') {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  avvio();
})();
