// lib/coperturaTariffe.js — controllo "copertura tariffe" (13/12/2026,
// richiesta di Marco dopo il caso del 4 gennaio 2027: la Matrimoniale non
// aveva prezzo camera per il periodo "Inverno - Bassa Stagione", quindi la
// mezza pensione spariva dal sito senza alcun messaggio).
//
// Per ogni tipo camera attivo e ogni trattamento in uso elenca le notti dei
// prossimi 12 mesi in cui il motore del sito NON riesce a dare un prezzo
// (nessun prezzo camera nel listino, nessun supplemento, nessun prezzo di
// planning). Usa lo stesso motore del booking pubblico
// (calcolaTariffaPerTrattamentiConPlanning, canale NULL): quello che
// risulta scoperto qui è esattamente quello che un cliente non può
// prenotare.
//
// Convenzioni:
// - 2 adulti, nessun bambino (1 adulto per i tipi da 1 posto): il buco è
//   quasi sempre nel prezzo camera o nel supplemento, non nella
//   composizione degli ospiti.
// - "chiuso" = vendita chiusa a mano (stop-sell) sul trattamento, oppure
//   sul B&B (che esclude l'intero tipo): è una scelta, non un buco, e viene
//   mostrata a parte.
// - mezza pensione e pensione completa si controllano solo se esiste
//   almeno un supplemento configurato per quel trattamento (altrimenti
//   ogni tipo risulterebbe "scoperto" per un trattamento che non si vende).
//
// Il calcolo fa molte query (una per notte e trattamento): risultato in
// cache per qualche minuto, ricalcolo su richiesta.

const pool = require('../config/db');
const { calcolaTariffaPerTrattamentiConPlanning } = require('../controllers/planningTariffeController');
const { raggruppaDate, aggiungiUnGiorno } = require('../utils/raggruppaDate');

const ORIZZONTE_GIORNI = 365;
const TTL_CACHE_MS = 10 * 60 * 1000;
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

let cache = null;      // { calcolatoAt, dati }
let inCorso = null;    // Promise del ricalcolo in esecuzione (evita duplicati)

function oggiIso() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
}

function aggiungiGiorni(iso, n) {
  let d = iso;
  for (let i = 0; i < n; i++) d = aggiungiUnGiorno(d);
  return d;
}

function formattaData(iso) {
  const [, m, g] = iso.split('-').map(Number);
  return `${g} ${MESI[m - 1]}`;
}

function formattaIntervallo({ dal, al }) {
  return dal === al ? formattaData(dal) : `${formattaData(dal)} – ${formattaData(al)}`;
}

async function trattamentiDaControllare() {
  const res = await pool.query(`SELECT DISTINCT trattamento FROM supplementi_trattamento`);
  const inUso = new Set(res.rows.map(r => r.trattamento));
  return ['bb', ...['mezza_pensione', 'pensione_completa'].filter(t => inUso.has(t))];
}

async function calcolaCopertura({ giorni = ORIZZONTE_GIORNI } = {}) {
  const dal = oggiIso();
  const finoA = aggiungiGiorni(dal, giorni);   // esclusiva: ultima notte = finoA - 1

  const [tipiRes, trattamenti, chiusiRes] = await Promise.all([
    pool.query(`SELECT id, nome, capienza_max FROM tipi_camera WHERE attivo = true ORDER BY nome`),
    trattamentiDaControllare(),
    pool.query(
      `SELECT tipo_camera_id, trattamento, data::text AS data
       FROM planning_tariffe_giorni
       WHERE canale IS NULL AND stop_sell = true AND data >= $1 AND data < $2`,
      [dal, finoA]
    ),
  ]);

  const chiuse = new Map(); // `${tipo}|${trattamento}` -> Set(date)
  for (const r of chiusiRes.rows) {
    const k = `${r.tipo_camera_id}|${r.trattamento}`;
    if (!chiuse.has(k)) chiuse.set(k, new Set());
    chiuse.get(k).add(r.data.slice(0, 10));
  }

  const tipi = await Promise.all(tipiRes.rows.map(async (tipo) => {
    const adulti = tipo.capienza_max === 1 ? 1 : 2;
    try {
      const risultati = await calcolaTariffaPerTrattamentiConPlanning(
        tipo.id, dal, finoA, trattamenti, { adulti, bambiniEta: [] }
      );
      const chiuseBb = chiuse.get(`${tipo.id}|bb`) || new Set();
      const perTrattamento = {};
      for (const t of trattamenti) {
        const chiuseT = new Set([...(chiuse.get(`${tipo.id}|${t}`) || []), ...chiuseBb]);
        const scoperte = (risultati[t].notti_scoperte || []).map(d => String(d).slice(0, 10));
        perTrattamento[t] = {
          senza_prezzo: raggruppaDate(scoperte.filter(d => !chiuseT.has(d))),
          chiuso: raggruppaDate([...chiuseT]),
        };
      }
      return { tipo_camera_id: tipo.id, nome: tipo.nome, trattamenti: perTrattamento };
    } catch (err) {
      return { tipo_camera_id: tipo.id, nome: tipo.nome, trattamenti: {}, errore: err.message };
    }
  }));

  let totaleBuchi = 0;
  for (const t of tipi) {
    for (const v of Object.values(t.trattamenti)) if (v.senza_prezzo.length > 0) totaleBuchi++;
  }

  return {
    calcolato_il: new Date().toISOString(),
    dal,
    fino_a: aggiungiGiorni(finoA, -1),
    orizzonte_giorni: giorni,
    trattamenti_controllati: trattamenti,
    totale_buchi: totaleBuchi,
    tipi,
  };
}

// Risultato dalla cache o ricalcolo. Più richieste insieme condividono lo
// stesso calcolo in corso.
async function ottieniCopertura({ forza = false } = {}) {
  if (!forza && cache && Date.now() - cache.calcolatoAt < TTL_CACHE_MS) return cache.dati;
  if (!inCorso) {
    inCorso = calcolaCopertura()
      .then((dati) => { cache = { calcolatoAt: Date.now(), dati }; return dati; })
      .finally(() => { inCorso = null; });
  }
  return inCorso;
}

// Per la dashboard: mai attendere il calcolo (è lento). Restituisce quello
// che c'è in cache e, se manca o è scaduto, ne avvia uno in background (non
// nei test: lascerebbe query aperte dopo la chiusura del pool).
function copertaDaCache() {
  const scaduta = !cache || Date.now() - cache.calcolatoAt >= TTL_CACHE_MS;
  return { dati: cache ? cache.dati : null, scaduta };
}

function aggiornaInBackground() {
  if (process.env.NODE_ENV === 'test' || inCorso) return;
  ottieniCopertura({ forza: true }).catch((err) => {
    console.error('copertura tariffe: ricalcolo in background fallito:', err.message);
  });
}

const ETICHETTA_TRATTAMENTO = {
  bb: 'B&B',
  mezza_pensione: 'mezza pensione',
  pensione_completa: 'pensione completa',
};

// Voce per la lista "Altri alert" della home, null se non ci sono buchi.
function alertDaDati(dati) {
  if (!dati || dati.totale_buchi === 0) return null;
  let esempio = null;
  for (const tipo of dati.tipi) {
    for (const [t, v] of Object.entries(tipo.trattamenti)) {
      if (v.senza_prezzo.length > 0) { esempio = { tipo, t, intervallo: v.senza_prezzo[0] }; break; }
    }
    if (esempio) break;
  }
  const quanti = dati.totale_buchi;
  const testoEsempio = esempio
    ? ` — es. ${esempio.tipo.nome}, ${ETICHETTA_TRATTAMENTO[esempio.t] || esempio.t}: ${formattaIntervallo(esempio.intervallo)}`
    : '';
  return {
    type: 'amber',
    text: `Tariffe: ${quanti} ${quanti === 1 ? 'combinazione camera/trattamento senza prezzo' : 'combinazioni camera/trattamento senza prezzo'} nei prossimi 12 mesi${testoEsempio}`,
    category: 'Tariffe',
    link: '/tariffe',
  };
}

module.exports = {
  calcolaCopertura, ottieniCopertura, copertaDaCache, aggiornaInBackground,
  alertDaDati, formattaIntervallo, ORIZZONTE_GIORNI, TTL_CACHE_MS,
};
