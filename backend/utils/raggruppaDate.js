// utils/raggruppaDate.js — raggruppa date ISO (YYYY-MM-DD) in intervalli
// contigui. Pura, senza accesso al DB: usata dal controllo "copertura
// tariffe" (backend/lib/coperturaTariffe.js) e testata a parte.
//
// raggruppaDate(['2026-12-29','2026-12-30','2027-01-01'])
//   -> [{ dal: '2026-12-29', al: '2026-12-30' }, { dal: '2027-01-01', al: '2027-01-01' }]
//
// `al` è l'ULTIMA notte coperta dall'intervallo (inclusa), non la data di
// partenza: un buco "29 dic – 1 gen" significa notti del 29, 30, 31 dic e
// 1 gen.

function aggiungiUnGiorno(iso) {
  const [a, m, g] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, g + 1));
  return d.toISOString().slice(0, 10);
}

function raggruppaDate(date) {
  const ordinate = [...new Set((date || []).map(d => String(d).slice(0, 10)))].sort();
  const intervalli = [];
  for (const d of ordinate) {
    const ultimo = intervalli[intervalli.length - 1];
    if (ultimo && aggiungiUnGiorno(ultimo.al) === d) {
      ultimo.al = d;
    } else {
      intervalli.push({ dal: d, al: d });
    }
  }
  return intervalli;
}

module.exports = { raggruppaDate, aggiungiUnGiorno };
