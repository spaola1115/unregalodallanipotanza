// Cruciverba: generazione dello schema (pannello) e disegno della griglia (giocatori).
// Le parole non arrivano in chiaro ai giocatori: solo l'impronta per controllarle
// e una copia cifrata con il codice organizzatore, per sbloccarle in caso di bisogno.
(function (g) {
  'use strict';
  const LARGHEZZA = 12, ALTEZZA = 15, TENTATIVI = 400;

  const soloLettere = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z]/g, '');

  function casuale(seme) {
    let s = (seme >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const chiave = (r, c) => r + ',' + c;

  function tentativo(ordine, rnd) {
    const celle = new Map(), pos = [];
    let minR = 0, maxR = 0, minC = 0, maxC = 0, staccate = 0;
    const libera = (r, c) => !celle.has(chiave(r, c));

    function metti(v, r, c, d) {
      const dr = d === 'v' ? 1 : 0, dc = d === 'o' ? 1 : 0;
      for (let i = 0; i < v.parola.length; i++) {
        const rr = r + dr * i, cc = c + dc * i, k = chiave(rr, cc);
        let x = celle.get(k);
        if (!x) { x = { ch: v.parola[i], o: false, v: false }; celle.set(k, x); }
        x[d] = true;
        minR = Math.min(minR, rr); maxR = Math.max(maxR, rr);
        minC = Math.min(minC, cc); maxC = Math.max(maxC, cc);
      }
      pos.push({ id: v.id, r, c, d, n: v.parola.length });
    }

    // Quante lettere incrocia; -1 se la parola tocca altre parole dove non deve.
    function valuta(w, r, c, d) {
      const dr = d === 'v' ? 1 : 0, dc = d === 'o' ? 1 : 0;
      if (!libera(r - dr, c - dc) || !libera(r + dr * w.length, c + dc * w.length)) return -1;
      let x = 0;
      for (let i = 0; i < w.length; i++) {
        const rr = r + dr * i, cc = c + dc * i, cella = celle.get(chiave(rr, cc));
        if (cella) {
          if (cella.ch !== w[i] || cella[d]) return -1;
          x++;
        } else if (!libera(rr + dc, cc + dr) || !libera(rr - dc, cc - dr)) return -1;
      }
      return x;
    }

    ordine.forEach((v, idx) => {
      if (idx === 0) { metti(v, 0, 0, rnd() < 0.5 ? 'o' : 'v'); return; }
      let migliore = null;
      for (const [k, cella] of celle) {
        const [r0, c0] = k.split(',').map(Number);
        for (const d of ['o', 'v']) {
          if (cella[d]) continue;
          for (let i = 0; i < v.parola.length; i++) {
            if (v.parola[i] !== cella.ch) continue;
            const r = r0 - (d === 'v' ? i : 0), c = c0 - (d === 'o' ? i : 0);
            const x = valuta(v.parola, r, c, d);
            if (x < 1) continue;
            const w = Math.max(maxC, c + (d === 'o' ? v.parola.length - 1 : 0)) - Math.min(minC, c) + 1;
            const h = Math.max(maxR, r + (d === 'v' ? v.parola.length - 1 : 0)) - Math.min(minR, r) + 1;
            const punti = x * 20 - w * h * 0.3 - Math.max(0, w - LARGHEZZA) * 40 - Math.max(0, h - ALTEZZA) * 10 + rnd() * 3;
            if (!migliore || punti > migliore.punti) migliore = { r, c, d, punti };
          }
        }
      }
      if (migliore) metti(v, migliore.r, migliore.c, migliore.d);
      else { staccate++; metti(v, maxR + 2, minC, 'o'); }
    });

    let incroci = 0;
    for (const x of celle.values()) if (x.o && x.v) incroci++;
    return { pos, staccate, incroci, minR, minC, w: maxC - minC + 1, h: maxR - minR + 1 };
  }

  // voci: [{ id, parola }] gia' in lettere maiuscole.
  function genera(voci, seme) {
    const valide = voci.filter(v => v.parola.length >= 2);
    if (!valide.length) return null;
    const rnd = casuale(seme || 1);
    let meglio = null, punteggio = -Infinity;
    for (let t = 0; t < TENTATIVI; t++) {
      const ordine = valide.slice().sort((a, b) => b.parola.length - a.parola.length);
      if (t > 0) {
        for (let i = ordine.length - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          [ordine[i], ordine[j]] = [ordine[j], ordine[i]];
        }
      }
      const r = tentativo(ordine, rnd);
      const p = -r.staccate * 1000 + r.incroci * 30 - r.w * r.h - Math.max(0, r.w - LARGHEZZA) * 200 - Math.max(0, r.h - ALTEZZA) * 20;
      if (p > punteggio) { punteggio = p; meglio = r; }
    }
    return {
      w: meglio.w, h: meglio.h, staccate: meglio.staccate,
      voci: meglio.pos.map(v => ({ id: v.id, r: v.r - meglio.minR, c: v.c - meglio.minC, d: v.d, n: v.n }))
    };
  }

  // Schema disegnato a mano: una riga di testo per ogni riga della griglia, una lettera per casella
  // e un punto (o uno spazio) per le caselle vuote. Le parole sono le sequenze di almeno due lettere.
  function daTesto(testo) {
    const righe = String(testo || '').replace(/\r/g, '').split('\n').map(r => r.replace(/\s+$/, ''));
    while (righe.length && !righe[0].trim()) righe.shift();
    while (righe.length && !righe[righe.length - 1].trim()) righe.pop();
    if (!righe.length) return null;
    const h = righe.length, w = Math.max(...righe.map(r => r.length));
    const g = righe.map(r => {
      const riga = [];
      for (let c = 0; c < w; c++) { const l = soloLettere(r[c] || ''); riga.push(l.length === 1 ? l : ''); }
      return riga;
    });
    const parole = [], inParola = new Set();
    const segui = (r, c, dr, dc, d) => {
      if (!g[r][c] || (g[r - dr] && g[r - dr][c - dc])) return;
      let s = '', rr = r, cc = c;
      while (g[rr] && g[rr][cc]) { s += g[rr][cc]; inParola.add(chiave(rr, cc)); rr += dr; cc += dc; }
      if (s.length >= 2) parole.push({ parola: s, r, c, d });
      else inParola.delete(chiave(r, c));
    };
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { segui(r, c, 0, 1, 'o'); segui(r, c, 1, 0, 'v'); }
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        if (g[r][c] && !parole.some(p => celleVoce({ r: p.r, c: p.c, d: p.d, n: p.parola.length }).some(([a, b]) => a === r && b === c))) {
          return { errore: `La lettera ${g[r][c]} alla riga ${r + 1}, colonna ${c + 1} non fa parte di nessuna parola.` };
        }
      }
    }
    if (!parole.length) return { errore: 'Nello schema non ci sono parole di almeno due lettere.' };
    return { w, h, parole };
  }

  function celleVoce(v) {
    const out = [];
    for (let i = 0; i < v.n; i++) out.push(v.d === 'o' ? [v.r, v.c + i] : [v.r + i, v.c]);
    return out;
  }

  // Lettere di tutte le parole conosciute: { "r,c": "A" }.
  function lettere(schema, parole) {
    const m = {};
    for (const v of schema.voci) {
      const w = parole[v.id];
      if (!w) continue;
      celleVoce(v).forEach(([r, c], i) => { if (w[i]) m[chiave(r, c)] = w[i]; });
    }
    return m;
  }

  // Sceglie le caselle colorate che, lette in ordine, formano la parola nascosta.
  function scegliSegreto(schema, parole, segreto, seme) {
    const lett = lettere(schema, parole), usate = new Set(), usoVoce = {}, celle = [], mancanti = [];
    const vociDi = {};
    for (const v of schema.voci) celleVoce(v).forEach(([r, c]) => { (vociDi[chiave(r, c)] = vociDi[chiave(r, c)] || []).push(v.id); });
    const rnd = casuale((seme || 1) * 7 + 3);
    for (const ch of segreto) {
      const cand = Object.keys(lett).filter(k => lett[k] === ch && !usate.has(k));
      if (!cand.length) { mancanti.push(ch); continue; }
      const peso = k => Math.max(...vociDi[k].map(id => usoVoce[id] || 0)) + rnd() * 0.9;
      cand.sort((a, b) => peso(a) - peso(b));
      const k = cand[0];
      usate.add(k);
      vociDi[k].forEach(id => { usoVoce[id] = (usoVoce[id] || 0) + 1; });
      celle.push(k.split(',').map(Number));
    }
    return { celle, mancanti };
  }

  // Disegno. opz: lettere, etichette {id: testo}, classiVoce {id: "classe"}, segreto [[r,c]...]
  // Il numero di ogni parola sta nella casella vuota che la precede, con una freccetta nella sua direzione.
  // Se quella casella non e' libera, il numero torna dentro la prima casella della parola.
  const FRECCIA = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5h6.5M5.4 2.4 8 5 5.4 7.6"/></svg>';
  function html(schema, opz) {
    opz = opz || {};
    const lett = opz.lettere || {}, celle = {}, inizio = {}, fuori = {}, segr = {};
    for (const v of schema.voci) {
      celleVoce(v).forEach(([r, c]) => {
        const k = chiave(r, c);
        (celle[k] = celle[k] || []).push(v.id);
      });
    }
    let minR = 0, minC = 0;
    for (const v of schema.voci) {
      const et = (opz.etichette || {})[v.id];
      if (et == null) continue;
      const r = v.d === 'v' ? v.r - 1 : v.r, c = v.d === 'o' ? v.c - 1 : v.c, k = chiave(r, c);
      if (!celle[k] && !fuori[k]) {
        fuori[k] = { et: String(et), d: v.d };
        minR = Math.min(minR, r); minC = Math.min(minC, c);
      } else {
        const k0 = chiave(v.r, v.c);
        inizio[k0] = inizio[k0] ? inizio[k0] + '·' + et : String(et);
      }
    }
    (opz.segreto || []).forEach(([r, c], i) => { segr[chiave(r, c)] = i + 1; });
    let s = `<div class="griglia" style="--w:${schema.w - minC}" role="img" aria-label="Cruciverba">`;
    for (let r = minR; r < schema.h; r++) {
      for (let c = minC; c < schema.w; c++) {
        const k = chiave(r, c), ids = celle[k];
        if (!ids) {
          s += fuori[k] ? `<span class="etichetta ${fuori[k].d}"><b>${fuori[k].et}</b>${FRECCIA}</span>` : '<span class="vuoto"></span>';
          continue;
        }
        const classi = ['cella'].concat(ids.map(id => (opz.classiVoce || {})[id] || '')).concat(segr[k] ? ['segreta'] : []);
        s += `<span class="${classi.join(' ').trim()}" data-k="${k}" data-voci="${ids.join(' ')}">` +
          (inizio[k] ? `<b class="num">${inizio[k]}</b>` : '') +
          `<span class="l">${lett[k] || ''}</span>` +
          (segr[k] ? `<i class="ord">${segr[k]}</i>` : '') + '</span>';
      }
    }
    return s + '</div>';
  }

  // Impronta e cifratura (il codice organizzatore fa da chiave).
  const impronta = (sale, parola) => CT.sha256(sale + '|cw|' + soloLettere(parola));
  function flusso(codice, id, n) {
    const h = CT.sha256(CT.normalizza(codice) + '|' + id), k = [];
    for (let i = 0; i < n; i++) k.push(parseInt(h.substr((i * 2) % 64, 2), 16) % 26);
    return k;
  }
  const sposta = (w, k, segno) => w.split('').map((ch, i) => String.fromCharCode(65 + (ch.charCodeAt(0) - 65 + segno * k[i] + 26) % 26)).join('');
  const cifra = (parola, codice, id) => { const w = soloLettere(parola); return sposta(w, flusso(codice, id, w.length), 1); };
  const decifra = (cif, codice, id) => sposta(cif, flusso(codice, id, cif.length), -1);

  g.Cruciverba = { soloLettere, genera, daTesto, celleVoce, lettere, scegliSegreto, html, impronta, cifra, decifra, chiave };
})(window);
